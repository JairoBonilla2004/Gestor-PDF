import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ErrorNegocio } from '../comun/errores';

/** Ejecuta un programa sin shell y con límite de tiempo. Devuelve su código de salida. */
export function ejecutar(programa: string, args: string[], entrada?: string): Promise<number> {
  return new Promise((ok, mal) => {
    const p = spawn(programa, args, { stdio: ['pipe', 'ignore', 'ignore'], timeout: 30_000, killSignal: 'SIGKILL' });
    p.on('error', mal);
    p.on('close', (codigo) => codigo === null
      ? mal(new ErrorNegocio(422, 'TIEMPO_EXCEDIDO', 'La operación tardó más de 30 segundos. Pruebe con un archivo más pequeño')) : ok(codigo));
    p.stdin.on('error', () => undefined);
    p.stdin.end(entrada);
  });
}

/** Carpeta temporal (en memoria, /tmp es tmpfs) que se borra siempre al terminar. */
export async function conTemporales<T>(entradas: Buffer[], fn: (rutas: string[], salida: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'pdf-'));
  try {
    const rutas = entradas.map((_, i) => join(dir, `entrada${i}.pdf`));
    await Promise.all(entradas.map((b, i) => writeFile(rutas[i], b)));
    return await fn(rutas, join(dir, 'salida.pdf'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
export const leerSalida = (ruta: string) => readFile(ruta);
