import { Injectable } from '@nestjs/common';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { Db } from '../comun/db';
import { DocumentosCliente } from '../comun/documentos.cliente';
import { ErrorNegocio } from '../comun/errores';
import { Sesion } from '../comun/seguridad';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { correoTurno, DatosTramite } from '../notificaciones/plantillas';
import { ParametrosService } from '../parametros/parametros';

const CORREO = /^[^@\s<>,;"]+@[^@\s<>,;"]+\.[^@\s<>,;"]+$/;
const DOCE_HORAS = 720;
export const huella = (t: string) => createHash('sha256').update(t).digest('hex');
/** El enlace se deriva de un secreto: permite repetirlo en el recordatorio sin guardarlo. */
export const tokenDe = (enlaceId: string) => createHmac('sha256', process.env.ENLACE_SECRETO!).update(enlaceId).digest('base64url');
export const datos = (t: any): DatosTramite => ({ id: t.id, titulo: t.titulo, tipo: t.tipo, solicitante: t.solicitante_nombre });

const soloBorrador = (t: any) => {
  if (t.estado !== 'BORRADOR') throw new ErrorNegocio(409, 'TRAMITE_BLOQUEADO', 'El trámite ya se inició: el documento y las condiciones no se pueden cambiar');
};

@Injectable()
export class TramitesService {
  constructor(private readonly db: Db, private readonly docs: DocumentosCliente,
    private readonly correos: NotificacionesService, private readonly parametros: ParametrosService) {
    if (!process.env.ENLACE_SECRETO) throw new Error('Falta ENLACE_SECRETO');
  }

  anotar(c: PoolClient | undefined, tramiteId: string, actor: string, accion: string, detalle?: string) {
    return this.db.filas('INSERT INTO bitacora (tramite_id, actor, accion, detalle) VALUES ($1,$2,$3,$4)', [tramiteId, actor, accion, detalle ?? null], c);
  }

  private async validar(b: any) {
    const mal = (m: string) => new ErrorNegocio(400, 'DATOS_INVALIDOS', m);
    const { maxFirmantes } = await this.parametros.leer();
    const titulo = String(b?.titulo ?? '').trim();
    if (!titulo || titulo.length > 150) throw mal('Escriba un nombre para el trámite, de hasta 150 caracteres');
    if (b?.tipo !== 'P12' && b?.tipo !== 'MANUSCRITA') throw mal('Elija un único tipo de firma para el trámite');
    if (typeof b?.documentoId !== 'string' || !/^[0-9a-f-]{36}$/i.test(b.documentoId)) throw mal('Cargue el documento');
    if (!Array.isArray(b?.firmantes) || !b.firmantes.length) throw mal('Agregue al menos un firmante');
    if (b.firmantes.length > maxFirmantes) throw mal(`Se admiten hasta ${maxFirmantes} firmantes`);
    const vistos = new Set<string>();
    const firmantes = b.firmantes.map((f: any, i: number) => {
      const nombre = String(f?.nombre ?? '').trim(), correo = String(f?.correo ?? '').trim().toLowerCase();
      if (!nombre || nombre.length > 120) throw mal(`Escriba el nombre del firmante ${i + 1}`);
      if (!CORREO.test(correo) || correo.length > 160) throw mal(`El correo del firmante ${i + 1} no es válido`);
      if (vistos.has(correo)) throw mal(`El correo ${correo} está repetido`);
      vistos.add(correo);
      return { nombre, correo };
    });
    return { titulo, tipo: b.tipo as string, documentoId: b.documentoId as string, firmantes: firmantes as { nombre: string; correo: string }[] };
  }

  /** Crea el borrador o, si se indica uno, reemplaza sus condiciones. Iniciado el trámite ya no se puede (RN-04). */
  async guardar(u: Sesion, b: any, id?: string) {
    if (id) soloBorrador(await this.mio(id, u.id));
    const d = await this.validar(b);
    const doc = await this.docs.detalle(d.documentoId, u.id);
    if (doc.estado !== 'PREPARACION') throw new ErrorNegocio(409, 'DOCUMENTO_BLOQUEADO', 'El documento ya pertenece a otro trámite');
    if (doc.protegido) throw new ErrorNegocio(409, 'PDF_PROTEGIDO', 'Un documento con contraseña no se puede enviar a firmar. Use la versión sin proteger');
    const tramiteId = await this.db.transaccion(async (c) => {
      let tid = id;
      if (tid) {
        const t = await this.mio(tid, u.id, c);
        soloBorrador(t);
        await c.query('UPDATE tramite SET titulo=$2, tipo=$3, documento_id=$4, documento_nombre=$5, actualizado_en=now() WHERE id=$1', [tid, d.titulo, d.tipo, d.documentoId, doc.nombre]);
        await c.query('DELETE FROM firmante WHERE tramite_id = $1', [tid]);
      } else {
        tid = (await this.db.una(`INSERT INTO tramite (solicitante_id, solicitante_nombre, solicitante_correo, titulo, tipo, documento_id, documento_nombre)
          VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [u.id, u.nombre, u.correo, d.titulo, d.tipo, d.documentoId, doc.nombre], c))!.id as string;
        await this.anotar(c, tid, u.correo, 'CREACION', `${d.firmantes.length} firmantes, modalidad ${d.tipo}`);
      }
      for (const [i, f] of d.firmantes.entries())
        await c.query('INSERT INTO firmante (tramite_id, orden, nombre, correo) VALUES ($1,$2,$3,$4)', [tid, i + 1, f.nombre, f.correo]);
      return tid;
    });
    return this.detalle(tramiteId, u.id);
  }

  async iniciar(id: string, u: Sesion) {
    await this.db.transaccion(async (c) => {
      const t = await this.mio(id, u.id, c);
      if (t.estado !== 'BORRADOR') throw new ErrorNegocio(409, 'TRAMITE_BLOQUEADO', 'El trámite ya se había iniciado');
      const firmantes = await this.db.filas('SELECT orden, nombre FROM firmante WHERE tramite_id = $1 ORDER BY orden', [id], c);
      const { huellaOriginal } = await this.docs.bloquear(t.documento_id, { propietarioId: u.id, tramiteId: id, tipo: t.tipo, firmantes });
      await c.query(`UPDATE tramite SET estado='EN_CURSO', huella_original=$2, iniciado_en=now() WHERE id=$1`, [id, huellaOriginal]);
      await this.anotar(c, id, u.correo, 'INICIO', `Huella del original: ${huellaOriginal}`);
      await this.activarTurno(c, t, 1);
    });
    return this.detalle(id, u.id);
  }

  /** Habilita el turno, emite un enlace nuevo y deja listo su correo, todo en la misma transacción. */
  async activarTurno(c: PoolClient, t: any, orden: number) {
    const f = (await this.db.una('SELECT *, (SELECT count(*)::int FROM firmante WHERE tramite_id = $1) AS total FROM firmante WHERE tramite_id = $1 AND orden = $2', [t.id, orden], c))!;
    const { vigenciaMinutos: v } = await this.parametros.leer(c);
    // 12 horas antes del vencimiento; con vigencias menores, a la mitad del plazo
    const aviso = v > DOCE_HORAS ? v - DOCE_HORAS : v / 2;
    const id = randomUUID(), token = tokenDe(id);
    await c.query('UPDATE enlace SET revocado = true WHERE tramite_id = $1 AND usado_en IS NULL', [t.id]);
    const e = (await this.db.una(`INSERT INTO enlace (id, tramite_id, firmante_id, token_hash, vence_en, recordar_en)
      VALUES ($1,$2,$3,$4, now() + make_interval(secs => $5), now() + make_interval(secs => $6)) RETURNING vence_en`, [id, t.id, f.id, huella(token), v * 60, aviso * 60], c))!;
    await c.query(`UPDATE firmante SET estado='TURNO', motivo=NULL, actualizado_en=now() WHERE id=$1`, [f.id]);
    await c.query(`UPDATE tramite SET estado='EN_CURSO', turno=$2, actualizado_en=now() WHERE id=$1`, [t.id, orden]);
    await this.correos.encolar(c, t.id, 'TURNO', f.correo, correoTurno(datos(t), f, token, e.vence_en));
    await this.anotar(c, t.id, 'Plataforma', 'TURNO_HABILITADO', `Firmante ${orden}: ${f.nombre}`);
  }

  async reenviar(id: string, u: Sesion) {
    await this.db.transaccion(async (c) => {
      const t = await this.mio(id, u.id, c);
      if (!['VENCIDO', 'RECHAZADO', 'EN_CURSO'].includes(t.estado)) throw new ErrorNegocio(409, 'ESTADO_NO_PERMITIDO', 'Este trámite no admite reenviar la convocatoria');
      await this.anotar(c, id, u.correo, 'REENVIO', 'El enlace anterior dejó de funcionar');
      await this.activarTurno(c, t, t.turno);
    });
    return this.detalle(id, u.id);
  }
  async cancelar(id: string, u: Sesion) {
    await this.db.transaccion(async (c) => {
      const t = await this.mio(id, u.id, c);
      if (t.estado === 'CONCLUIDO') throw new ErrorNegocio(409, 'ESTADO_NO_PERMITIDO', 'Un trámite concluido no se puede cancelar');
      if (t.estado === 'CANCELADO') throw new ErrorNegocio(409, 'ESTADO_NO_PERMITIDO', 'El trámite ya estaba cancelado');
      await c.query('UPDATE enlace SET revocado = true WHERE tramite_id = $1 AND usado_en IS NULL', [id]);
      await c.query(`UPDATE correo SET estado='FALLIDO', html=NULL, ultimo_error='TRAMITE_CANCELADO' WHERE tramite_id=$1 AND estado='PENDIENTE'`, [id]);
      await c.query(`UPDATE tramite SET estado='CANCELADO', actualizado_en=now() WHERE id=$1`, [id]);
      await this.anotar(c, id, u.correo, 'CANCELACION');
    });
    return this.detalle(id, u.id);
  }

  private async mio(id: string, solicitante: string, c?: PoolClient) {
    const t = await this.db.una(`SELECT * FROM tramite WHERE id = $1 AND solicitante_id = $2${c ? ' FOR UPDATE' : ''}`, [id, solicitante], c);
    if (t) return t;
    if (await this.db.una('SELECT 1 FROM tramite WHERE id = $1', [id], c)) throw new ErrorNegocio(403, 'ACCESO_DENEGADO', 'No tiene acceso a este trámite');
    throw new ErrorNegocio(404, 'NO_EXISTE', 'El trámite no existe');
  }

  async listar(u: Sesion) {
    // Si la persona cambió su correo, los próximos avisos van a la dirección nueva
    await this.db.filas('UPDATE tramite SET solicitante_correo = $2 WHERE solicitante_id = $1 AND solicitante_correo <> $2', [u.id, u.correo]);
    return this.db.filas(`SELECT t.id, t.titulo, t.documento_nombre AS "documentoNombre", t.tipo, t.estado, t.turno, t.actualizado_en AS "actualizadoEn",
      (SELECT json_agg(json_build_object('nombre', f.nombre, 'estado', f.estado) ORDER BY f.orden) FROM firmante f WHERE f.tramite_id = t.id) AS firmantes
      FROM tramite t WHERE t.solicitante_id = $1 ORDER BY t.actualizado_en DESC LIMIT 200`, [u.id]);
  }
  async detalle(id: string, solicitante: string) {
    const t = await this.mio(id, solicitante);
    const [firmantes, bitacora, enlace, correos] = await Promise.all([
      this.db.filas('SELECT orden, nombre, correo, estado, motivo, actualizado_en AS "actualizadoEn" FROM firmante WHERE tramite_id = $1 ORDER BY orden', [id]),
      this.db.filas('SELECT actor, accion, detalle, fecha FROM bitacora WHERE tramite_id = $1 ORDER BY id', [id]),
      this.db.una('SELECT vence_en AS "venceEn", creado_en AS "creadoEn" FROM enlace WHERE tramite_id = $1 ORDER BY creado_en DESC LIMIT 1', [id]),
      this.db.filas('SELECT tipo, destino, estado, intentos, creado_en AS fecha FROM correo WHERE tramite_id = $1 ORDER BY creado_en', [id]),
    ]);
    return { id: t.id, titulo: t.titulo, documentoId: t.documento_id, documentoNombre: t.documento_nombre, tipo: t.tipo, estado: t.estado, turno: t.turno,
      solicitante: t.solicitante_nombre, huellaOriginal: t.huella_original, huellaFirmada: t.huella_firmada, creadoEn: t.creado_en,
      iniciadoEn: t.iniciado_en, concluidoEn: t.concluido_en, firmantes, bitacora, enlace: enlace ?? null, correos };
  }

  // ---------- Administrador: estado general, sin documento ni correos de los firmantes ----------
  async supervisar() {
    const [resumen, tramites] = await Promise.all([
      this.db.filas('SELECT estado, count(*)::int AS total FROM tramite GROUP BY estado'),
      this.db.filas(`SELECT t.id, t.titulo, t.solicitante_nombre AS solicitante, t.estado, t.actualizado_en AS "actualizadoEn",
        (SELECT f.nombre FROM firmante f WHERE f.tramite_id = t.id AND f.orden = t.turno) AS "turnoDe"
        FROM tramite t ORDER BY t.actualizado_en DESC LIMIT 200`),
    ]);
    return { resumen: Object.fromEntries(resumen.map((r) => [r.estado, r.total])), tramites };
  }
}
