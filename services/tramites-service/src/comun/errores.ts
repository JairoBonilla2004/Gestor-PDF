import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Db } from './db';
import type { Sesion } from './seguridad';

/** Error esperado, con un mensaje que se puede mostrar al usuario. */
export class ErrorNegocio extends HttpException {
  constructor(estado: number, codigo: string, mensaje: string, extra: object = {}) {
    super({ codigo, mensaje, ...extra }, estado);
  }
}

@Catch()
export class FiltroErrores implements ExceptionFilter {
  private readonly log = new Logger('Errores');
  constructor(private readonly db: Db) {}
  catch(e: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (e instanceof ErrorNegocio) {
      const req = host.switchToHttp().getRequest<Request & { sesion?: Sesion }>();
      if (req.sesion && (e.getResponse() as { codigo: string }).codigo === 'ACCESO_DENEGADO')
        this.db.filas('INSERT INTO acceso_denegado (usuario, metodo, ruta) VALUES ($1,$2,$3)', [req.sesion.correo, req.method, req.path.slice(0, 200)])
          .catch((x: Error) => this.log.error(`Acceso denegado sin registrar: ${x.name}`));
      return res.status(e.getStatus()).json(e.getResponse());
    }
    if (e instanceof HttpException) {
      const estado = e.getStatus();
      const mensaje = estado === 413 ? 'El archivo supera el tamaño admitido' : estado === 404 ? 'No existe' : 'La petición no es válida';
      return res.status(estado).json({ codigo: estado === 413 ? 'ARCHIVO_GRANDE' : 'PETICION_INVALIDA', mensaje });
    }
    if (e?.type === 'entity.parse.failed') return res.status(400).json({ codigo: 'PETICION_INVALIDA', mensaje: 'La petición no es válida' });
    // Sin cuerpo ni cabeceras: podrían traer claves o enlaces
    this.log.error(`${e?.name ?? 'Error'}: ${String(e?.message ?? '').slice(0, 200)}`, e?.stack?.split('\n')[1]?.trim());
    res.status(500).json({ codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error. Intente de nuevo' });
  }
}
