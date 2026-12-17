import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Db } from '../comun/db';
import { DocumentosCliente, FirmaCertificado } from '../comun/documentos.cliente';
import { ErrorNegocio } from '../comun/errores';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { correoConclusion, correoRechazo, correoTurno, correoVencimiento } from '../notificaciones/plantillas';
import { datos, huella, tokenDe, TramitesService } from '../tramites/tramites.service';

export interface DatosFirma { acepta: boolean; declaraNoRevocado: boolean; foto?: Buffer; certificado?: FirmaCertificado }

/** Acceso del firmante con su enlace de un solo uso, y avance automático del trámite. */
@Injectable()
export class FirmaService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger('Vencimientos');
  private reloj?: NodeJS.Timeout;
  constructor(private readonly db: Db, private readonly docs: DocumentosCliente,
    private readonly correos: NotificacionesService, private readonly tramites: TramitesService) {}
  onModuleInit() { this.reloj = setInterval(() => void this.revisarPlazos(), 5000); }
  onApplicationShutdown() { clearInterval(this.reloj); }

  /**
   * Comprueba el enlace con el trámite bloqueado: dos solicitudes simultáneas se atienden una tras otra,
   * y la segunda encuentra el enlace ya usado (RNF-15).
   */
  private async conEnlace<T>(token: unknown, fn: (c: PoolClient, e: any) => Promise<T>): Promise<T> {
    if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) throw new ErrorNegocio(404, 'ENLACE_INVALIDO', 'El enlace no es válido');
    const r = await this.db.transaccion(async (c): Promise<{ error: ErrorNegocio } | { valor: T }> => {
      const e = await this.db.una(`SELECT e.id AS enlace_id, e.usado_en, e.revocado, e.vence_en, e.vence_en <= now() AS vencido,
        f.id AS firmante_id, f.orden, f.nombre AS firmante, f.correo AS firmante_correo, t.*
        FROM enlace e JOIN firmante f ON f.id = e.firmante_id JOIN tramite t ON t.id = e.tramite_id
        WHERE e.token_hash = $1 FOR UPDATE OF t, e`, [huella(token)], c);
      if (!e) return { error: new ErrorNegocio(404, 'ENLACE_INVALIDO', 'El enlace no es válido') };
      const negar = async (codigo: string, mensaje: string, estado = 410) => {
        await this.tramites.anotar(c, e.id, e.firmante_correo, 'ACCESO_NEGADO', codigo);
        return { error: new ErrorNegocio(estado, codigo, mensaje, { titulo: e.titulo, solicitante: e.solicitante_nombre, venceEn: e.vence_en }) };
      };
      if (e.usado_en) return negar('ENLACE_USADO', 'Este enlace ya se utilizó');
      if (e.estado === 'CANCELADO') return negar('TRAMITE_CANCELADO', 'La persona que lo solicitó canceló este trámite');
      if (e.revocado) return negar('ENLACE_USADO', 'Este enlace fue reemplazado por uno nuevo');
      if (e.vencido) {
        if (e.estado === 'EN_CURSO') await this.vencer(c, e);
        return negar('ENLACE_VENCIDO', 'El enlace ya no está vigente');
      }
      if (e.estado !== 'EN_CURSO' || e.turno !== e.orden) return negar('FUERA_DE_TURNO', 'No es su turno de firmar', 409);
      return { valor: await fn(c, e) };
    });
    if ('error' in r) throw r.error;
    return r.valor;
  }

  private async vencer(c: PoolClient, t: any) {
    await c.query(`UPDATE tramite SET estado='VENCIDO', actualizado_en=now() WHERE id=$1`, [t.id]);
    await c.query(`UPDATE firmante SET estado='VENCIDO', actualizado_en=now() WHERE id=$1`, [t.firmante_id]);
    await this.tramites.anotar(c, t.id, 'Plataforma', 'VENCIMIENTO', `Firmante ${t.orden}: ${t.firmante}`);
    await this.correos.encolar(c, t.id, 'VENCIMIENTO', t.solicitante_correo, correoVencimiento(datos(t), t.firmante));
  }

  consultar(token: unknown) {
    return this.conEnlace(token, async (c, e) => {
      const firmantes = await this.db.filas('SELECT orden, nombre, estado, actualizado_en AS "actualizadoEn" FROM firmante WHERE tramite_id = $1 ORDER BY orden', [e.id], c);
      return { titulo: e.titulo, documentoNombre: e.documento_nombre, tipo: e.tipo, solicitante: e.solicitante_nombre, iniciadoEn: e.iniciado_en,
        firmante: e.firmante, orden: e.orden, venceEn: e.vence_en, firmantes };
    });
  }
  async documento(token: unknown) {
    const id = await this.conEnlace(token, async (c, e) => {
      await this.tramites.anotar(c, e.id, e.firmante_correo, 'REVISION', 'Abrió el documento');
      return e.id as string;
    });
    return this.docs.contenido(id);
  }
  async vistaPrevia(token: unknown, foto?: Buffer) {
    const tipo = await this.conEnlace(token, async (_, e) => e.tipo as string);
    if (tipo !== 'MANUSCRITA') throw new ErrorNegocio(409, 'TIPO_DISTINTO', 'Este trámite usa firma electrónica con certificado');
    if (!foto?.length) throw new ErrorNegocio(400, 'SIN_ARCHIVO', 'Suba la foto de su firma');
    return this.docs.limpiarFirma(foto);
  }

  async rechazar(token: unknown, motivoRecibido: unknown) {
    const motivo = String(motivoRecibido ?? '').trim();
    if (motivo.length < 3 || motivo.length > 500) throw new ErrorNegocio(400, 'DATOS_INVALIDOS', 'Escriba el motivo del rechazo, de hasta 500 caracteres');
    return this.conEnlace(token, async (c, e) => {
      await c.query('UPDATE enlace SET usado_en = now() WHERE id = $1', [e.enlace_id]);
      await c.query(`UPDATE firmante SET estado='RECHAZADO', motivo=$2, actualizado_en=now() WHERE id=$1`, [e.firmante_id, motivo]);
      await c.query(`UPDATE tramite SET estado='RECHAZADO', actualizado_en=now() WHERE id=$1`, [e.id]);
      await this.tramites.anotar(c, e.id, e.firmante_correo, 'RECHAZO', motivo);
      await this.correos.encolar(c, e.id, 'RECHAZO', e.solicitante_correo, correoRechazo(datos(e), e.firmante, motivo));
      return { estado: 'RECHAZADO', solicitante: e.solicitante_nombre };
    });
  }

  /** Calcula lo que debe firmar el navegador con el certificado del firmante. */
  async preparar(token: unknown, certificados: unknown) {
    return this.conEnlace(token, async (_, e) => {
      if (e.tipo !== 'P12') throw new ErrorNegocio(409, 'TIPO_DISTINTO', 'Este trámite usa firma manuscrita');
      return this.docs.prepararP12(e.id, e.orden, certificados);
    });
  }

  async firmar(token: unknown, d: DatosFirma) {
    let tramite: { id: string; correo: string } | undefined;
    try {
      return await this.conEnlace(token, async (c, e) => {
        tramite = { id: e.id, correo: e.firmante_correo };
        if (!d.acepta) throw new ErrorNegocio(400, 'FALTA_ACEPTAR', 'Confirme que revisó el documento y acepta firmarlo');
        let detalle: string;
        if (e.tipo === 'P12') {
          if (!d.declaraNoRevocado) throw new ErrorNegocio(400, 'FALTA_DECLARACION', 'Debe declarar que su certificado no ha sido revocado');
          if (!d.certificado) throw new ErrorNegocio(400, 'SIN_FIRMA', 'Firme con su certificado .p12');
          const r = await this.docs.firmarP12(e.id, e.orden, d.certificado);
          detalle = `Certificado de ${r.titular}, emitido por ${r.emisor}. Declaró que no está revocado; la plataforma no verificó la revocación`;
        } else {
          if (!d.foto?.length) throw new ErrorNegocio(400, 'SIN_ARCHIVO', 'Suba la foto de su firma');
          await this.docs.firmarManuscrita(e.id, e.orden, d.foto);
          detalle = 'Firma manuscrita digitalizada, sin garantía de autenticidad';
        }
        await c.query('UPDATE enlace SET usado_en = now() WHERE id = $1', [e.enlace_id]);
        await c.query(`UPDATE firmante SET estado='FIRMADO', actualizado_en=now() WHERE id=$1`, [e.firmante_id]);
        await this.tramites.anotar(c, e.id, e.firmante_correo, 'FIRMA', detalle);

        const siguiente = await this.db.una('SELECT nombre FROM firmante WHERE tramite_id = $1 AND orden = $2', [e.id, e.orden + 1], c);
        if (siguiente) {
          await this.tramites.activarTurno(c, e, e.orden + 1);
          return { estado: 'EN_CURSO', siguiente: siguiente.nombre as string, solicitante: e.solicitante_nombre };
        }
        const { huella: final } = await this.docs.concluir(e.id);
        await c.query(`UPDATE tramite SET estado='CONCLUIDO', huella_firmada=$2, concluido_en=now(), actualizado_en=now() WHERE id=$1`, [e.id, final]);
        await this.tramites.anotar(c, e.id, 'Plataforma', 'CONCLUSION', `Huella del documento firmado: ${final}`);
        await this.correos.encolar(c, e.id, 'CONCLUSION', e.solicitante_correo, correoConclusion(datos(e), e.orden));
        return { estado: 'CONCLUIDO', siguiente: null, solicitante: e.solicitante_nombre };
      });
    } catch (error) {
      // La transacción se deshizo y el enlace sigue vigente: puede reintentar. Solo se anota el motivo.
      const motivo = error instanceof ErrorNegocio ? (error.getResponse() as { mensaje: string }).mensaje : 'Error interno';
      if (tramite) await this.tramites.anotar(undefined, tramite.id, tramite.correo, 'FIRMA_FALLIDA', motivo);
      throw error;
    }
  }

  /** Marca los vencidos y envía un único recordatorio por enlace. */
  private async revisarPlazos() {
    try {
      const base = `SELECT e.id AS enlace_id, e.vence_en, f.id AS firmante_id, f.orden, f.nombre AS firmante, f.correo AS firmante_correo,
        (SELECT count(*)::int FROM firmante x WHERE x.tramite_id = t.id) AS total, t.*
        FROM enlace e JOIN firmante f ON f.id = e.firmante_id JOIN tramite t ON t.id = e.tramite_id
        WHERE e.usado_en IS NULL AND NOT e.revocado AND t.estado = 'EN_CURSO'`;
      await this.db.transaccion(async (c) => {
        for (const e of await this.db.filas(`${base} AND e.vence_en <= now() LIMIT 50 FOR UPDATE OF t, e SKIP LOCKED`, [], c)) await this.vencer(c, e);
      });
      await this.db.transaccion(async (c) => {
        const lista = await this.db.filas(`${base} AND e.vence_en > now() AND e.recordar_en <= now() AND NOT e.recordatorio_enviado LIMIT 50 FOR UPDATE OF t, e SKIP LOCKED`, [], c);
        for (const e of lista) {
          await c.query('UPDATE enlace SET recordatorio_enviado = true WHERE id = $1', [e.enlace_id]);
          await this.correos.encolar(c, e.id, 'RECORDATORIO', e.firmante_correo,
            correoTurno(datos(e), { nombre: e.firmante, orden: e.orden, total: e.total }, tokenDe(e.enlace_id), e.vence_en, true));
          await this.tramites.anotar(c, e.id, 'Plataforma', 'RECORDATORIO', `Firmante ${e.orden}: ${e.firmante}`);
        }
      });
    } catch (e) {
      this.log.error(`${(e as Error).name}: ${(e as Error).message}`);
    }
  }
}
