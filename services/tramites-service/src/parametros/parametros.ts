import { Body, Controller, Get, Injectable, Put, UseGuards } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Db } from '../comun/db';
import { ErrorNegocio } from '../comun/errores';
import { InternoGuard, Roles, SesionGuard } from '../comun/seguridad';

const DEMO = process.env.MODO_DEMO === 'true';

@Injectable()
export class ParametrosService {
  constructor(private readonly db: Db) {}
  async leer(c?: PoolClient) {
    const p = Object.fromEntries((await this.db.filas('SELECT clave, valor FROM parametro', [], c)).map((f) => [f.clave, f.valor]));
    return { vigenciaMinutos: p.vigencia_minutos as number, maxFirmantes: p.max_firmantes as number, maxMb: p.max_mb as number, modoDemo: DEMO };
  }
  /** Los enlaces ya emitidos conservan su vencimiento: este valor solo se usa al crear uno nuevo. */
  async guardar(b: any) {
    const minimo = DEMO ? 2 : 60;
    const entero = (v: unknown, min: number, max: number, campo: string) => {
      if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max)
        throw new ErrorNegocio(400, 'FUERA_DE_RANGO', `${campo} debe estar entre ${min} y ${max}`);
      return v;
    };
    const valores = {
      vigencia_minutos: entero(b?.vigenciaMinutos, minimo, 43200, 'La vigencia en minutos'),
      max_firmantes: entero(b?.maxFirmantes, 1, 5, 'El máximo de firmantes'),
      max_mb: entero(b?.maxMb, 1, 20, 'El tamaño máximo en MB'),
    };
    await this.db.transaccion(async (c) => {
      for (const [k, v] of Object.entries(valores)) await c.query('UPDATE parametro SET valor = $2 WHERE clave = $1', [k, v]);
    });
    return this.leer();
  }
}

@Controller('api/parametros')
@UseGuards(SesionGuard)
export class ParametrosController {
  constructor(private readonly s: ParametrosService) {}
  @Get() @Roles('USUARIO', 'ADMIN') leer() { return this.s.leer(); }
  @Put() @Roles('ADMIN') guardar(@Body() b: any) { return this.s.guardar(b); }
}

@Controller('interno/parametros')
@UseGuards(InternoGuard)
export class ParametrosInternoController {
  constructor(private readonly s: ParametrosService) {}
  @Get() leer() { return this.s.leer(); }
}
