import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { ErrorNegocio } from '../comun/errores';

/**
 * Repositorio documental. STORAGE_DRIVER=supabase usa un bucket privado; local usa el volumen /almacen.
 * El navegador nunca recibe una dirección del repositorio: todo pasa por los permisos de este servicio.
 */
@Injectable()
export class Almacen implements OnModuleInit {
  private readonly log = new Logger('Almacen');
  private readonly supabase = process.env.STORAGE_DRIVER === 'supabase';
  private readonly url = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '') + '/storage/v1';
  private readonly bucket = process.env.SUPABASE_BUCKET || 'integrasign';
  private readonly raiz = resolve(process.env.ALMACEN_DIR ?? '/almacen');

  private cabeceras(extra: Record<string, string> = {}) {
    const k = process.env.SUPABASE_SERVICE_KEY ?? '';
    return { apikey: k, Authorization: `Bearer ${k}`, ...extra };
  }

  async onModuleInit() {
    this.log.log(`Repositorio documental: ${this.supabase ? 'Supabase Storage' : 'local'}`);
    if (!this.supabase) return;
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_KEY en .env');
    const existe = await fetch(`${this.url}/bucket/${this.bucket}`, { headers: this.cabeceras() });
    if (existe.ok) {
      if (((await existe.json()) as { public?: boolean }).public) throw new Error('El bucket de Supabase debe ser privado');
      return;
    }
    const r = await fetch(`${this.url}/bucket`, { method: 'POST', headers: this.cabeceras({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: this.bucket, name: this.bucket, public: false }) });
    if (!r.ok) throw new Error(`No se pudo crear el bucket en Supabase (HTTP ${r.status}). Revise la URL y la clave`);
  }

  async guardar(clave: string, datos: Buffer): Promise<void> {
    if (!this.supabase) {
      const destino = join(this.raiz, clave);
      await mkdir(dirname(destino), { recursive: true });
      await writeFile(destino + '.parcial', datos);
      await rename(destino + '.parcial', destino);
      return;
    }
    const r = await fetch(`${this.url}/object/${this.bucket}/${clave}`, { method: 'POST',
      headers: this.cabeceras({ 'Content-Type': 'application/pdf', 'x-upsert': 'false' }), body: new Uint8Array(datos) });
    if (!r.ok) this.fallo('guardar', r.status);
  }

  async leer(clave: string): Promise<Buffer> {
    if (!this.supabase) return readFile(join(this.raiz, clave));
    const r = await fetch(`${this.url}/object/authenticated/${this.bucket}/${clave}`, { headers: this.cabeceras() });
    if (!r.ok) this.fallo('leer', r.status);
    return Buffer.from(await r.arrayBuffer());
  }

  private fallo(accion: string, estado: number): never {
    this.log.error(`Supabase no pudo ${accion} un archivo: HTTP ${estado}`);
    throw new ErrorNegocio(502, 'REPOSITORIO_NO_DISPONIBLE', 'El repositorio documental no está disponible. Intente de nuevo');
  }
}
