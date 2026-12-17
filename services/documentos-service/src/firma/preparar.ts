import { PDFDocument, PDFName, PDFString, rgb, StandardFonts } from 'pdf-lib';
import { ErrorNegocio } from '../comun/errores';

export type TipoFirma = 'P12' | 'MANUSCRITA';
export interface Campo { orden: number; objeto: number; pagina: number; rect: [number, number, number, number] }
export interface FirmanteHoja { orden: number; nombre: string }

/** Las fuentes estándar de PDF solo admiten caracteres latinos. */
export const latino = (t: string) => t.normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');

/**
 * Agrega la hoja de firmas con un recuadro por firmante. En trámites .p12 crea desde ya los campos de firma:
 * así cada firmante solo completa el suyo y las firmas anteriores siguen siendo válidas.
 */
export async function prepararParaFirma(original: Buffer, nombre: string, huella: string, tipo: TipoFirma, firmantes: FirmanteHoja[]) {
  if (original.includes('/ByteRange'))
    throw new ErrorNegocio(422, 'YA_FIRMADO', 'El documento ya contiene firmas electrónicas y prepararlo las invalidaría');
  const doc = await PDFDocument.load(original);
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const pagina = doc.addPage([595, 842]);
  const verde = rgb(0.06, 0.43, 0.43), gris = rgb(0.35, 0.42, 0.45);
  pagina.drawText('HOJA DE FIRMAS', { x: 50, y: 780, size: 18, font: negrita, color: verde });
  pagina.drawText(latino(nombre).slice(0, 80), { x: 50, y: 760, size: 10, font: normal, color: gris });
  pagina.drawText(`Huella SHA-256 del original: ${huella}`, { x: 50, y: 745, size: 7, font: normal, color: gris });
  pagina.drawText(tipo === 'P12' ? 'Modalidad: firma electrónica con certificado (.p12)'
    : 'Modalidad: firma manuscrita digitalizada. Es una representación visual sin garantía de autenticidad.',
  { x: 50, y: 730, size: 8, font: normal, color: gris });

  const campos: Campo[] = [];
  const formulario = tipo === 'P12' ? doc.catalog.getOrCreateAcroForm() : undefined;
  for (const f of firmantes) {
    const y = 605 - (f.orden - 1) * 125;
    const rect: Campo['rect'] = [300, y, 545, y + 100];
    pagina.drawRectangle({ x: 50, y, width: 495, height: 100, borderColor: rgb(0.75, 0.85, 0.85), borderWidth: 1 });
    pagina.drawText(`Firmante ${f.orden}`, { x: 62, y: y + 72, size: 9, font: normal, color: gris });
    pagina.drawText(latino(f.nombre).slice(0, 34), { x: 62, y: y + 54, size: 11, font: negrita });
    let objeto = 0;
    if (formulario) {
      const ref = doc.context.register(doc.context.obj({
        Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: PDFString.of(`Firma${f.orden}`), F: 132, Rect: rect, P: pagina.ref }));
      pagina.node.addAnnot(ref);
      formulario.addField(ref);
      objeto = ref.objectNumber;
    }
    campos.push({ orden: f.orden, objeto, pagina: pagina.ref.objectNumber, rect });
  }
  if (formulario) {
    formulario.dict.set(PDFName.of('SigFlags'), doc.context.obj(3));
    formulario.dict.delete(PDFName.of('XFA'));
    formulario.dict.delete(PDFName.of('NeedAppearances'));
  }
  const datos = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
  return { datos: Buffer.from(datos), campos };
}
