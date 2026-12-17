import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { Almacen } from '../almacen/almacen.service';
import { Db } from '../comun/db';
import { ErrorNegocio } from '../comun/errores';
import { leerCertificados } from '../firma/certificado';
import { firmarConCertificado } from '../firma/incremental';
import { colocarFirma, limpiarFirma } from '../firma/manuscrita';
import { Campo, FirmanteHoja, prepararParaFirma, TipoFirma } from '../firma/preparar';
import { verificarFirmas } from '../firma/verificar';
import * as pdf from '../pdf/herramientas';
import { imagenAPdf, validarPdf } from '../pdf/validacion';

interface Fila {
  id: string; propietario_id: string; nombre: string; estado: string; protegido: boolean; tramite_id: string | null;
  derivado_de: string | null; campos: Campo[] | null; version_actual: number; creado_en: Date;
  clave: string; sha256: string; tamano: number; paginas: number; firmante_orden: number | null;
}
const CON_VERSION = `SELECT d.*, v.clave, v.sha256, v.tamano, v.paginas, v.firmante_orden
  FROM documento d JOIN documento_version v ON v.documento_id = d.id AND v.numero = d.version_actual`;
export const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const conSufijo = (nombre: string, sufijo: string) => nombre.replace(/\.pdf$/i, '').slice(0, 150) + sufijo + '.pdf';

@Injectable()
export class DocumentosService {
  constructor(private readonly db: Db, private readonly almacen: Almacen) {}
  private limite = { mb: 20, hasta: 0 };

  static vista(f: Fila) {
    return { id: f.id, nombre: f.nombre, estado: f.estado, protegido: f.protegido, paginas: f.paginas, tamano: f.tamano,
      sha256: f.sha256, derivadoDe: f.derivado_de, creadoEn: f.creado_en };
  }

  /** El límite lo fija el Administrador; si el otro servicio no responde se usa el último valor conocido. */
  private async maxBytes() {
    if (Date.now() > this.limite.hasta) {
      try {
        const r = await fetch(`${process.env.TRAMITES_URL}/interno/parametros`, {
          headers: { 'x-clave-interna': process.env.CLAVE_INTERNA ?? '' }, signal: AbortSignal.timeout(2000) });
        if (r.ok) this.limite.mb = ((await r.json()) as { maxMb: number }).maxMb;
      } catch { /* se conserva el valor anterior */ }
      this.limite.hasta = Date.now() + 2000;
    }
    return this.limite.mb * 1024 * 1024;
  }

  private async mia(id: string, propietario: string, c?: PoolClient): Promise<Fila> {
    const f = await this.db.una<Fila>(`${CON_VERSION} WHERE d.id = $1 AND d.propietario_id = $2${c ? ' FOR UPDATE OF d' : ''}`, [id, propietario], c);
    if (f) return f;
    if (await this.db.una('SELECT 1 FROM documento WHERE id = $1', [id], c)) throw new ErrorNegocio(403, 'ACCESO_DENEGADO', 'No tiene acceso a este documento');
    throw new ErrorNegocio(404, 'NO_EXISTE', 'El documento no existe');
  }
  private async editable(id: string, propietario: string): Promise<Fila> {
    const f = await this.mia(id, propietario);
    if (f.estado === 'CONCLUIDO' || f.estado === 'BLOQUEADO')
      throw new ErrorNegocio(409, 'DOCUMENTO_BLOQUEADO', 'El documento ya entró en un trámite y no se puede modificar. Genere una copia derivada o cree un trámite nuevo');
    if (f.protegido) throw new ErrorNegocio(409, 'PDF_PROTEGIDO', 'El documento está protegido con contraseña. Use la versión sin proteger');
    return f;
  }

  private async crear(propietario: string, nombre: string, datos: Buffer, paginas: number,
    extra: { estado?: string; protegido?: boolean; derivadoDe?: string } = {}) {
    const id = randomUUID(), clave = `${id}/0-${randomUUID()}.pdf`;
    await this.almacen.guardar(clave, datos);
    await this.db.transaccion(async (c) => {
      await c.query('INSERT INTO documento (id, propietario_id, nombre, estado, protegido, derivado_de) VALUES ($1,$2,$3,$4,$5,$6)',
        [id, propietario, nombre, extra.estado ?? 'PREPARACION', extra.protegido ?? false, extra.derivadoDe ?? null]);
      await c.query('INSERT INTO documento_version (documento_id, numero, clave, sha256, tamano, paginas) VALUES ($1,0,$2,$3,$4,$5)',
        [id, clave, sha256(datos), datos.length, paginas]);
    });
    return DocumentosService.vista(await this.mia(id, propietario));
  }

  private async nuevaVersion(c: PoolClient, f: Fila, datos: Buffer, paginas: number, orden: number | null) {
    const numero = f.version_actual + 1, clave = `${f.id}/${numero}-${randomUUID()}.pdf`, huella = sha256(datos);
    await this.almacen.guardar(clave, datos);
    await c.query('INSERT INTO documento_version (documento_id, numero, clave, sha256, tamano, paginas, firmante_orden) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [f.id, numero, clave, huella, datos.length, paginas, orden]);
    await c.query('UPDATE documento SET version_actual = $2 WHERE id = $1', [f.id, numero]);
    return huella;
  }

  /** Lee un archivo y comprueba que sea exactamente el que se registró. */
  private async leerIntegro(f: Pick<Fila, 'clave' | 'sha256'>): Promise<Buffer> {
    const datos = await this.almacen.leer(f.clave);
    if (sha256(datos) !== f.sha256)
      throw new ErrorNegocio(409, 'HUELLA_NO_COINCIDE', 'El archivo guardado no coincide con la huella registrada. No se ofrece como válido');
    return datos;
  }

  // ---------- Solicitante ----------
  async subir(propietario: string, archivo: Express.Multer.File | undefined) {
    if (!archivo?.size) throw new ErrorNegocio(400, 'SIN_ARCHIVO', 'Seleccione un archivo');
    if (archivo.size > await this.maxBytes()) throw new ErrorNegocio(413, 'ARCHIVO_GRANDE', `El archivo supera el máximo de ${this.limite.mb} MB`);
    const nombre = Buffer.from(archivo.originalname, 'latin1').toString('utf8').replace(/[\x00-\x1f\\/:*?"<>|]/g, '_').slice(0, 180) || 'documento.pdf';
    const esImagen = /\.(jpe?g|png)$/i.test(nombre);
    const datos = esImagen ? await imagenAPdf(archivo.buffer) : archivo.buffer;
    const paginas = await validarPdf(datos);
    return this.crear(propietario, esImagen ? nombre.replace(/\.\w+$/, '.pdf') : nombre, datos, paginas);
  }
  async listar(propietario: string) {
    return (await this.db.filas<Fila>(`${CON_VERSION} WHERE d.propietario_id = $1 ORDER BY d.creado_en DESC LIMIT 100`, [propietario])).map(DocumentosService.vista);
  }
  async detalle(id: string, propietario: string) { return DocumentosService.vista(await this.mia(id, propietario)); }
  async contenido(id: string, propietario: string) {
    const f = await this.mia(id, propietario);
    return { datos: await this.leerIntegro(f), nombre: f.estado === 'CONCLUIDO' ? conSufijo(f.nombre, '_firmado') : f.nombre };
  }

  async unir(propietario: string, ids: string[]) {
    if (ids.length < 2 || ids.length > 10) throw new ErrorNegocio(400, 'DATOS_INVALIDOS', 'Seleccione entre 2 y 10 documentos');
    const filas: Fila[] = [];
    for (const id of ids) filas.push(await this.editable(id, propietario));
    const datos = await pdf.unir(await Promise.all(filas.map((f) => this.leerIntegro(f))));
    if (datos.length > await this.maxBytes())
      throw new ErrorNegocio(413, 'ARCHIVO_GRANDE', `El resultado supera el máximo de ${this.limite.mb} MB. Comprima los documentos antes de unirlos`);
    return this.crear(propietario, conSufijo(filas[0].nombre, '_unido'), datos, filas.reduce((s, f) => s + f.paginas, 0));
  }
  async extraer(propietario: string, id: string, rango: string) {
    const f = await this.editable(id, propietario);
    const paginas = pdf.leerRango(rango, f.paginas);
    return this.crear(propietario, conSufijo(f.nombre, '_extracto'), await pdf.extraer(await this.leerIntegro(f), paginas), paginas.length);
  }
  async comprimir(propietario: string, id: string, nivel: pdf.Nivel) {
    const f = await this.editable(id, propietario);
    const r = await this.crear(propietario, conSufijo(f.nombre, '_comprimido'), await pdf.comprimir(await this.leerIntegro(f), nivel), f.paginas);
    return { ...r, tamanoAnterior: f.tamano };
  }
  async proteger(propietario: string, id: string, clave: string) {
    const f = await this.editable(id, propietario);
    return this.crear(propietario, conSufijo(f.nombre, '_protegido'), await pdf.proteger(await this.leerIntegro(f), clave), f.paginas, { protegido: true });
  }

  /** El original firmado no se toca: la copia es otro documento, con nombre y estado propios (RF-21). */
  async derivar(propietario: string, id: string, op: { operacion: string; nivel?: pdf.Nivel; anexoId?: string; clave?: string }) {
    const f = await this.mia(id, propietario);
    if (f.estado !== 'CONCLUIDO') throw new ErrorNegocio(409, 'TRAMITE_NO_CONCLUIDO', 'La copia derivada se genera cuando el trámite concluye');
    let datos = await pdf.copiaDerivada(await this.leerIntegro(f), op.operacion === 'comprimir' ? op.nivel : undefined);
    let paginas = f.paginas;
    if (op.operacion === 'anexar') {
      const anexo = await this.editable(op.anexoId!, propietario);
      datos = await pdf.unir([datos, await this.leerIntegro(anexo)]);
      paginas += anexo.paginas;
    }
    if (op.operacion === 'proteger') datos = await pdf.proteger(datos, op.clave!);
    return this.crear(propietario, conSufijo(f.nombre, '_COPIA_DERIVADA'), datos, paginas,
      { estado: 'DERIVADA', derivadoDe: f.id, protegido: op.operacion === 'proteger' });
  }
  async derivadas(propietario: string, id: string) {
    await this.mia(id, propietario);
    return (await this.db.filas<Fila>(`${CON_VERSION} WHERE d.derivado_de = $1 ORDER BY d.creado_en DESC`, [id])).map(DocumentosService.vista);
  }

  /** Verifica el archivo guardado o, si se adjunta uno, el que tiene el usuario. */
  async verificar(propietario: string, id: string, archivo?: Express.Multer.File) {
    const f = await this.mia(id, propietario);
    if (f.estado !== 'CONCLUIDO') throw new ErrorNegocio(409, 'TRAMITE_NO_CONCLUIDO', 'El documento todavía no está firmado por todos');
    const datos = archivo?.buffer ?? await this.almacen.leer(f.clave);
    const huella = sha256(datos);
    const firmas = f.campos!.some((c) => c.objeto > 0) ? verificarFirmas(datos) : null;
    const coincide = huella === f.sha256;
    return { valido: coincide && (firmas?.integro ?? true), huellaCoincide: coincide, huellaRegistrada: f.sha256, huellaCalculada: huella, firmas };
  }

  // ---------- Uso interno del servicio de trámites ----------
  async bloquear(id: string, p: { propietarioId: string; tramiteId: string; tipo: TipoFirma; firmantes: FirmanteHoja[] }) {
    return this.db.transaccion(async (c) => {
      const f = await this.mia(id, p.propietarioId, c);
      const original = (await this.db.una<{ sha256: string }>('SELECT sha256 FROM documento_version WHERE documento_id = $1 AND numero = 0', [id], c))!;
      if (f.estado === 'BLOQUEADO' && f.tramite_id === p.tramiteId) return { huellaOriginal: original.sha256 };
      if (f.estado !== 'PREPARACION') throw new ErrorNegocio(409, 'DOCUMENTO_BLOQUEADO', 'El documento ya pertenece a otro trámite');
      if (f.protegido) throw new ErrorNegocio(409, 'PDF_PROTEGIDO', 'Un documento con contraseña no se puede enviar a firmar. Use la versión sin proteger');
      const { datos, campos } = await prepararParaFirma(await this.leerIntegro(f), f.nombre, f.sha256, p.tipo, p.firmantes);
      await this.nuevaVersion(c, f, datos, f.paginas + 1, null);
      await c.query(`UPDATE documento SET estado = 'BLOQUEADO', tramite_id = $2, campos = $3 WHERE id = $1`, [id, p.tramiteId, JSON.stringify(campos)]);
      return { huellaOriginal: original.sha256 };
    });
  }

  private async enTramite(tramiteId: string, c?: PoolClient) {
    const f = await this.db.una<Fila>(`${CON_VERSION} WHERE d.tramite_id = $1${c ? ' FOR UPDATE OF d' : ''}`, [tramiteId], c);
    if (!f) throw new ErrorNegocio(404, 'NO_EXISTE', 'El documento no existe');
    return f;
  }
  async contenidoTramite(tramiteId: string) { return this.leerIntegro(await this.enTramite(tramiteId)); }

  private firmar(tramiteId: string, orden: number, aplicar: (datos: Buffer, campo: Campo) => Promise<Buffer>) {
    return this.db.transaccion(async (c) => {
      const f = await this.enTramite(tramiteId, c);
      // Repetición tras un corte entre servicios: la firma de este turno ya está aplicada
      if (f.firmante_orden === orden) return { huella: f.sha256 };
      if (f.estado !== 'BLOQUEADO' || f.version_actual !== orden) throw new ErrorNegocio(409, 'FUERA_DE_TURNO', 'No es el turno de este firmante');
      const datos = await aplicar(await this.leerIntegro(f), f.campos!.find((x) => x.orden === orden)!);
      return { huella: await this.nuevaVersion(c, f, datos, f.paginas, orden) };
    });
  }
  /** Primer paso: calcula qué debe firmar el navegador. No cambia el documento. */
  async prepararP12(tramiteId: string, orden: number, certificados: unknown) {
    const titular = leerCertificados(certificados);
    const f = await this.enTramite(tramiteId);
    if (f.estado !== 'BLOQUEADO' || f.version_actual !== orden) throw new ErrorNegocio(409, 'FUERA_DE_TURNO', 'No es el turno de este firmante');
    const fecha = new Date(Math.floor(Date.now() / 1000) * 1000);
    const { resumen } = await firmarConCertificado(await this.leerIntegro(f), f.campos!.find((x) => x.orden === orden)!, titular, fecha);
    return { resumen, fecha: fecha.toISOString() };
  }
  /** Segundo paso: inserta la firma hecha en el navegador y la comprueba antes de guardar. */
  async firmarP12(tramiteId: string, orden: number, b: { certificados?: unknown; firma?: unknown; fecha?: unknown }) {
    const titular = leerCertificados(b.certificados);
    const fecha = new Date(String(b.fecha)), edad = Date.now() - fecha.getTime();
    if (!(edad >= -1000 && edad < 5 * 60_000)) throw new ErrorNegocio(422, 'FIRMA_CADUCADA', 'Pasó demasiado tiempo. Vuelva a firmar');
    const firma = b.firma;
    if (typeof firma !== 'string' || !/^[A-Za-z0-9+/]{300,1400}={0,2}$/.test(firma)) throw new ErrorNegocio(422, 'FIRMA_INVALIDA', 'La firma recibida no es válida');
    const r = await this.firmar(tramiteId, orden, async (datos, campo) => {
      const { pdf: firmado } = await firmarConCertificado(datos, campo, titular, fecha, firma);
      if (!verificarFirmas(firmado).integro) throw new ErrorNegocio(422, 'FIRMA_INVALIDA', 'La firma no corresponde al certificado o al documento');
      return firmado;
    });
    return { ...r, titular: titular.nombre, emisor: titular.emisor };
  }
  async firmarManuscrita(tramiteId: string, orden: number, foto: Buffer) {
    const limpia = await limpiarFirma(foto);
    return this.firmar(tramiteId, orden, (datos, campo) => colocarFirma(datos, campo, limpia));
  }
  async concluir(tramiteId: string) {
    const f = await this.enTramite(tramiteId);
    await this.db.pool.query(`UPDATE documento SET estado = 'CONCLUIDO' WHERE id = $1`, [f.id]);
    return { huella: f.sha256 };
  }
}
