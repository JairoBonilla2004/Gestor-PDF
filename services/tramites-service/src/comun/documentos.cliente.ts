import { Injectable } from '@nestjs/common';
import { ErrorNegocio } from './errores';

/** Solo datos públicos: certificados, firma ya hecha en el navegador y fecha de firma. */
export interface FirmaCertificado { certificados: unknown; firma: string; fecha: string }

/** Llamadas internas al servicio de documentos. Sus errores esperados se devuelven tal cual al usuario. */
@Injectable()
export class DocumentosCliente {
  private async pedir(ruta: string, init: RequestInit = {}): Promise<Response> {
    let r: Response;
    try {
      r = await fetch(`${process.env.DOCUMENTOS_URL}/interno/${ruta}`, { ...init, signal: AbortSignal.timeout(60_000),
        headers: { ...(init.headers as Record<string, string>), 'x-clave-interna': process.env.CLAVE_INTERNA ?? '' } });
    } catch {
      throw new ErrorNegocio(503, 'SERVICIO_NO_DISPONIBLE', 'El servicio de documentos no responde. Intente de nuevo');
    }
    if (r.ok) return r;
    const e = (await r.json().catch(() => ({}))) as { codigo?: string; mensaje?: string };
    throw new ErrorNegocio(r.status >= 500 ? 502 : r.status, e.codigo ?? 'ERROR_DOCUMENTOS', e.mensaje ?? 'No se pudo procesar el documento');
  }
  private async json<T>(ruta: string, init?: RequestInit) { return (await (await this.pedir(ruta, init)).json()) as T; }

  detalle(id: string, propietario: string) { return this.json<{ nombre: string; estado: string; protegido: boolean }>(`documentos/${id}/de/${propietario}`); }
  private cuerpo(b: object) { return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }; }
  bloquear(id: string, datos: object) { return this.json<{ huellaOriginal: string }>(`documentos/${id}/bloquear`, this.cuerpo(datos)); }
  async contenido(tramiteId: string) { return Buffer.from(await (await this.pedir(`tramites/${tramiteId}/contenido`)).arrayBuffer()); }

  private formulario(campo: string, archivo: Buffer, extra: Record<string, string> = {}) {
    const f = new FormData();
    f.set(campo, new Blob([new Uint8Array(archivo)]), 'archivo');
    for (const [k, v] of Object.entries(extra)) f.set(k, v);
    return { method: 'POST', body: f };
  }
  prepararP12(tramiteId: string, orden: number, certificados: unknown) {
    return this.json<{ resumen: string; fecha: string }>(`tramites/${tramiteId}/preparar-p12`, this.cuerpo({ orden, certificados }));
  }
  firmarP12(tramiteId: string, orden: number, f: FirmaCertificado) {
    return this.json<{ huella: string; titular: string; emisor: string }>(`tramites/${tramiteId}/firmar-p12`, this.cuerpo({ orden, ...f }));
  }
  firmarManuscrita(tramiteId: string, orden: number, foto: Buffer) {
    return this.json<{ huella: string }>(`tramites/${tramiteId}/firmar-manuscrita`, this.formulario('foto', foto, { orden: String(orden) }));
  }
  limpiarFirma(foto: Buffer) { return this.json<{ png: string }>('limpiar-firma', this.formulario('foto', foto)); }
  concluir(tramiteId: string) { return this.json<{ huella: string }>(`tramites/${tramiteId}/concluir`, { method: 'POST' }); }
}
