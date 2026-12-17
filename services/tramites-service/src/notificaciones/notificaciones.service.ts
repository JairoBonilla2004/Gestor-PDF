import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import type { PoolClient } from 'pg';
import { Db } from '../comun/db';

const MAX_INTENTOS = 3;
export type TipoCorreo = 'TURNO' | 'RECORDATORIO' | 'RECHAZO' | 'VENCIMIENTO' | 'CONCLUSION';

/** Bandeja de salida con 3 intentos. El cuerpo, que lleva el enlace, se borra al enviar o al desistir. */
@Injectable()
export class NotificacionesService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger('Correo');
  private reloj?: NodeJS.Timeout;
  private ocupado = false;
  private readonly smtp = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT ?? 587), secure: process.env.SMTP_PORT === '465',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000,
  });
  constructor(private readonly db: Db) {}

  onModuleInit() { this.reloj = setInterval(() => void this.despachar(), 2000); }
  onApplicationShutdown() { clearInterval(this.reloj); }

  encolar(c: PoolClient, tramiteId: string, tipo: TipoCorreo, destino: string, m: { asunto: string; html: string }) {
    return c.query('INSERT INTO correo (tramite_id, tipo, destino, asunto, html) VALUES ($1,$2,$3,$4,$5)',
      [tramiteId, tipo, destino, m.asunto.replace(/[\r\n]+/g, ' ').slice(0, 250), m.html]);
  }

  private async despachar() {
    if (this.ocupado) return;
    this.ocupado = true;
    try {
      while (await this.enviarUno());
    } catch (e) {
      this.log.error(`Bandeja de salida: ${(e as Error).name}`);
    } finally {
      this.ocupado = false;
    }
  }
  private enviarUno() {
    return this.db.transaccion(async (c) => {
      const m = await this.db.una(`SELECT * FROM correo WHERE estado = 'PENDIENTE' AND proximo_intento <= now()
        ORDER BY creado_en LIMIT 1 FOR UPDATE SKIP LOCKED`, [], c);
      if (!m) return false;
      const intento = m.intentos + 1;
      let codigo: string | null = null;
      try {
        await this.smtp.sendMail({ from: process.env.SMTP_FROM, to: m.destino, subject: m.asunto, html: m.html });
      } catch (e) {
        // Solo el código: el mensaje del servidor podría repetir datos del correo
        codigo = String((e as { code?: string }).code ?? 'ERROR').slice(0, 100);
      }
      if (!codigo) {
        await c.query(`UPDATE correo SET estado = 'ENVIADO', intentos = $2, html = NULL, ultimo_error = NULL WHERE id = $1`, [m.id, intento]);
        return true;
      }
      const agotado = intento >= MAX_INTENTOS;
      this.log.warn(`Correo ${m.tipo} no enviado (intento ${intento} de ${MAX_INTENTOS}): ${codigo}`);
      await c.query('UPDATE correo SET estado = $2, intentos = $3, ultimo_error = $4, html = $5, proximo_intento = now() + make_interval(secs => $6) WHERE id = $1',
        [m.id, agotado ? 'FALLIDO' : 'PENDIENTE', intento, codigo, agotado ? null : m.html, intento * 5]);
      if (agotado) await c.query('INSERT INTO bitacora (tramite_id, actor, accion, detalle) VALUES ($1,$2,$3,$4)',
        [m.tramite_id, 'Plataforma', 'CORREO_FALLIDO', `${m.tipo}: no se entregó después de ${MAX_INTENTOS} intentos`]);
      return true;
    });
  }
}
