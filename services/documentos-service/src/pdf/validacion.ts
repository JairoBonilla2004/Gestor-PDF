import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream } from 'pdf-lib';
import sharp from 'sharp';
import { ErrorNegocio } from '../comun/errores';
import { conTemporales, ejecutar } from './procesos';

const ACCIONES = new Set(['/JavaScript', '/Launch', '/ImportData', '/SubmitForm', '/Rendition', '/GoToE']);
const CLAVES = ['JS', 'JavaScript', 'EmbeddedFiles', 'RichMediaContent'];

function activo(o: unknown, nivel = 0): boolean {
  if (nivel > 30) return true;
  if (o instanceof PDFStream) return activo(o.dict, nivel + 1);
  if (o instanceof PDFArray) return o.asArray().some((x) => activo(x, nivel + 1));
  if (!(o instanceof PDFDict)) return false;
  const s = o.get(PDFName.of('S'));
  if (s instanceof PDFName && ACCIONES.has(s.toString())) return true;
  if (CLAVES.some((k) => o.has(PDFName.of(k)))) return true;
  return o.values().some((x) => activo(x, nivel + 1));
}

/** Comprueba tipo, estructura y contenido activo antes de aceptar un PDF (RNF-16). Devuelve el número de páginas. */
export async function validarPdf(datos: Buffer): Promise<number> {
  if (!datos.subarray(0, 1024).includes('%PDF-')) throw new ErrorNegocio(422, 'NO_ES_PDF', 'El archivo no es un PDF');
  await conTemporales([datos], async ([ruta]) => {
    if ((await ejecutar('qpdf', ['--is-encrypted', ruta])) === 0)
      throw new ErrorNegocio(422, 'PDF_PROTEGIDO', 'El PDF está protegido con contraseña. Quítela antes de subirlo');
    const r = await ejecutar('qpdf', ['--check', ruta]);
    if (r !== 0 && r !== 3) throw new ErrorNegocio(422, 'PDF_DANADO', 'El PDF está dañado y no se puede procesar');
  });
  let doc: PDFDocument;
  let paginas: number;
  try {
    doc = await PDFDocument.load(datos, { updateMetadata: false });
    paginas = doc.getPageCount();
  } catch {
    throw new ErrorNegocio(422, 'PDF_DANADO', 'El PDF está dañado y no se puede procesar');
  }
  if (!paginas) throw new ErrorNegocio(422, 'PDF_DANADO', 'El PDF no tiene páginas');
  if (doc.context.enumerateIndirectObjects().some(([, o]) => activo(o)))
    throw new ErrorNegocio(422, 'CONTENIDO_ACTIVO', 'El PDF contiene código, acciones o archivos incrustados y no se admite');
  return paginas;
}

/** Convierte una imagen (copia de cédula) en un PDF A4 de una página. */
export async function imagenAPdf(datos: Buffer): Promise<Buffer> {
  let jpg: Buffer;
  try {
    const img = sharp(datos, { limitInputPixels: 50_000_000 });
    if (!['jpeg', 'png'].includes((await img.metadata()).format ?? '')) throw new Error();
    jpg = await img.rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' }).jpeg({ quality: 85 }).toBuffer();
  } catch {
    throw new ErrorNegocio(422, 'ARCHIVO_NO_ADMITIDO', 'Solo se admiten archivos PDF, JPG o PNG');
  }
  const doc = await PDFDocument.create();
  const imagen = await doc.embedJpg(jpg);
  const pagina = doc.addPage([595, 842]);
  const t = imagen.scaleToFit(515, 762);
  pagina.drawImage(imagen, { x: (595 - t.width) / 2, y: (842 - t.height) / 2, ...t });
  return Buffer.from(await doc.save());
}
