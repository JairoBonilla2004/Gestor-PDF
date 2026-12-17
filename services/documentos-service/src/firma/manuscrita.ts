import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import sharp from 'sharp';
import { ErrorNegocio } from '../comun/errores';
import { Campo, latino } from './preparar';

const ilegible = (m: string) => new ErrorNegocio(422, 'FOTO_ILEGIBLE', m + ' Repita la foto sobre papel blanco, con buena luz y sin sombras');

/** Quita el fondo: compara cada punto con el brillo de su entorno, así tolera sombras suaves. Devuelve un PNG transparente. */
export async function limpiarFirma(foto: Buffer): Promise<Buffer> {
  let gris: { data: Buffer; info: sharp.OutputInfo }, fondo: Buffer;
  try {
    const formato = (await sharp(foto, { limitInputPixels: 50_000_000 }).metadata()).format;
    if (!formato || !['jpeg', 'png', 'webp'].includes(formato)) throw new Error();
    const base = await sharp(foto, { limitInputPixels: 50_000_000 }).rotate().flatten({ background: '#fff' })
      .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).greyscale().median(3).png().toBuffer();
    gris = await sharp(base).greyscale().raw().toBuffer({ resolveWithObject: true });
    fondo = await sharp(base).greyscale().blur(Math.max(5, gris.info.width / 25)).raw().toBuffer();
  } catch {
    throw ilegible('No se pudo leer la imagen.');
  }
  const { width: w, height: h, channels } = gris.info;
  const paso = fondo.length / (w * h);
  const salida = Buffer.alloc(w * h * 4);
  let tinta = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let i = 0; i < w * h; i++) {
    const relacion = gris.data[i * channels] / Math.max(1, fondo[i * paso]);
    const alfa = Math.min(1, Math.max(0, (0.88 - relacion) / 0.2));
    salida.set([15, 35, 90, Math.round(alfa * 255)], i * 4);
    if (alfa > 0.5) {
      tinta++;
      const x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const proporcion = tinta / (w * h);
  if (proporcion < 0.001 || x1 - x0 < 30 || y1 - y0 < 10) throw ilegible('No se distingue una firma en la foto.');
  if (proporcion > 0.2) throw ilegible('La foto tiene demasiadas manchas o sombras.');
  return sharp(salida, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }).png().toBuffer();
}

export async function colocarFirma(pdf: Buffer, campo: Campo, firma: Buffer): Promise<Buffer> {
  const doc = await PDFDocument.load(pdf);
  const pagina = doc.getPages().at(-1)!;
  const [x1, y1, x2, y2] = campo.rect;
  const img = await doc.embedPng(firma);
  const t = img.scaleToFit(x2 - x1 - 20, y2 - y1 - 32);
  pagina.drawImage(img, { x: x1 + (x2 - x1 - t.width) / 2, y: y1 + 24 + (y2 - y1 - 32 - t.height) / 2, ...t });
  const fuente = await doc.embedFont(StandardFonts.Helvetica);
  const cuando = new Date().toLocaleString('es-EC', { timeZone: 'America/Guayaquil', hour12: false });
  pagina.drawText(latino(`Firma manuscrita digitalizada - ${cuando}`), { x: x1 + 10, y: y1 + 8, size: 7, font: fuente, color: rgb(0.35, 0.42, 0.45) });
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}
