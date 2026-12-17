import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { ErrorNegocio } from '../comun/errores';
import { conTemporales, ejecutar, leerSalida } from './procesos';

export type Nivel = 'baja' | 'media' | 'alta';
const CALIDAD: Record<Nivel, string> = { baja: '/printer', media: '/ebook', alta: '/screen' };
const falla = () => new ErrorNegocio(422, 'OPERACION_FALLIDA', 'No se pudo procesar el documento');

/** Interpreta "1-3, 5" y comprueba que esté dentro del documento. */
export function leerRango(texto: string, total: number): number[] {
  const mal = () => new ErrorNegocio(422, 'RANGO_INVALIDO', `Indique páginas entre 1 y ${total}. Ejemplo: 1-3, 5`);
  const paginas: number[] = [];
  for (const parte of texto.split(',')) {
    const m = /^\s*(\d{1,5})\s*(?:-\s*(\d{1,5})\s*)?$/.exec(parte);
    if (!m) throw mal();
    const desde = +m[1], hasta = +(m[2] ?? m[1]);
    if (desde < 1 || hasta > total || desde > hasta) throw mal();
    for (let p = desde; p <= hasta; p++) if (!paginas.includes(p)) paginas.push(p);
  }
  return paginas;
}

export const unir = (pdfs: Buffer[]) => conTemporales(pdfs, async (rutas, salida) => {
  const r = await ejecutar('qpdf', ['--empty', '--pages', ...rutas, '--', salida]);
  if (r !== 0 && r !== 3) throw falla();
  return leerSalida(salida);
});

export const extraer = (pdf: Buffer, paginas: number[]) => conTemporales([pdf], async ([ruta], salida) => {
  const r = await ejecutar('qpdf', ['--empty', '--pages', ruta, paginas.join(','), '--', salida]);
  if (r !== 0 && r !== 3) throw falla();
  return leerSalida(salida);
});

function ghostscript(pdf: Buffer, calidad: string, extra: string[] = []) {
  return conTemporales([pdf], async ([ruta], salida) => {
    const r = await ejecutar('gs', ['-sDEVICE=pdfwrite', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-dQUIET', '-dCompatibilityLevel=1.6',
      `-dPDFSETTINGS=${calidad}`, '-dAutoRotatePages=/None', ...extra, `-sOutputFile=${salida}`, ruta]);
    if (r !== 0) throw falla();
    return leerSalida(salida);
  });
}

/** Si el resultado pesa más que el original, conserva el original. */
export async function comprimir(pdf: Buffer, nivel: Nivel): Promise<Buffer> {
  const r = await ghostscript(pdf, CALIDAD[nivel]);
  return r.length < pdf.length ? r : pdf;
}

/** La contraseña va por la entrada estándar: no aparece en la lista de procesos ni se guarda. */
export const proteger = (pdf: Buffer, clave: string) => conTemporales([pdf], async ([ruta], salida) => {
  const r = await ejecutar('qpdf', ['@-'], ['--encrypt', clave, clave, '256', '--', ruta, salida].join('\n') + '\n');
  if (r !== 0 && r !== 3) throw falla();
  return leerSalida(salida);
});

/** Base de toda copia derivada: las firmas quedan como imagen y cada página lleva un aviso. */
export async function copiaDerivada(pdf: Buffer, nivel?: Nivel): Promise<Buffer> {
  const plano = await ghostscript(pdf, nivel ? CALIDAD[nivel] : '/prepress', ['-dPreserveAnnots=false']);
  const doc = await PDFDocument.load(plano);
  const fuente = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const p of doc.getPages())
    p.drawText('COPIA DERIVADA - no reemplaza al documento firmado original', { x: 24, y: 10, size: 8, font: fuente, color: rgb(0.7, 0.1, 0.1) });
  return Buffer.from(await doc.save());
}
