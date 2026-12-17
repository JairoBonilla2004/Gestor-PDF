import { CanActivate, createParamDecorator, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { verify } from 'jsonwebtoken';
import { ErrorNegocio } from './errores';

export interface Sesion { id: string; nombre: string; correo: string; rol: 'USUARIO' | 'ADMIN' }
const publica = readFileSync(process.env.JWT_PUBLICA ?? '/run/secretos/jwt-publica.pem');

export const Roles = (...roles: Sesion['rol'][]) => SetMetadata('roles', roles);
export const Usuario = createParamDecorator((_: unknown, c: ExecutionContext): Sesion => c.switchToHttp().getRequest().sesion);

/** Revalida el JWT aunque Kong ya lo haya comprobado: los permisos no dependen solo del gateway. */
@Injectable()
export class SesionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(c: ExecutionContext): boolean {
    const req = c.switchToHttp().getRequest();
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    let datos: any;
    try {
      datos = verify(token ?? '', publica, { algorithms: ['RS256'], issuer: 'integrasign-auth' });
    } catch {
      throw new ErrorNegocio(401, 'SESION_EXPIRADA', 'Inicie sesión de nuevo');
    }
    const roles = this.reflector.getAllAndOverride<string[]>('roles', [c.getHandler(), c.getClass()]) ?? [];
    req.sesion = { id: datos.sub, nombre: datos.nombre, correo: datos.correo, rol: datos.rol } satisfies Sesion;
    if (!roles.includes(datos.rol)) throw new ErrorNegocio(403, 'ACCESO_DENEGADO', 'No tiene permiso para esta función');
    return true;
  }
}

const resumen = (v: string) => createHash('sha256').update(v).digest();

/** Rutas /interno: solo entre microservicios. Kong no las publica. */
@Injectable()
export class InternoGuard implements CanActivate {
  canActivate(c: ExecutionContext): boolean {
    const clave = process.env.CLAVE_INTERNA;
    const recibida = c.switchToHttp().getRequest().headers['x-clave-interna'];
    if (!clave || typeof recibida !== 'string' || !timingSafeEqual(resumen(recibida), resumen(clave)))
      throw new ErrorNegocio(403, 'ACCESO_DENEGADO', 'Ruta interna');
    return true;
  }
}
