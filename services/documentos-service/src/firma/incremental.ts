import { Signer, SignPdf } from '@signpdf/signpdf';
import * as forge from 'node-forge';
import { Titular } from './certificado';
import { Campo, latino } from './preparar';

/**
 * Arma el contenedor CMS con una firma hecha fuera del servidor. Sin ella, solo calcula el resumen que
 * debe firmar el navegador; como la fecha y los certificados son los mismos, ambas pasadas coinciden.
 */
class FirmaExterna extends Signer {
  resumen = '';
  constructor(private readonly cadena: forge.pki.Certificate[], private readonly firma?: string) { super(); }
  async sign(datos: Buffer, cuando?: Date): Promise<Buffer> {
    const { oids } = forge.pki, p7 = forge.pkcs7.createSignedData();
    p7.content = forge.util.createBuffer(datos.toString('latin1'));
    for (const c of this.cadena) p7.addCertificate(c);
    const llave = { sign: (md: forge.md.MessageDigest) => {
      this.resumen = forge.util.encode64(md.digest().getBytes());
      return this.firma ? forge.util.decode64(this.firma) : '';
    } };
    p7.addSigner({ key: llave as any, certificate: this.cadena[0], digestAlgorithm: oids.sha256, authenticatedAttributes: [
      { type: oids.contentType, value: oids.data }, { type: oids.signingTime, value: cuando as any }, { type: oids.messageDigest }] });
    p7.sign({ detached: true });
    return Buffer.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), 'latin1');
  }
}

const LARGO_FIRMA = 20_000;
/** Cadena PDF en Latin-1 con lo que no es ASCII escapado en octal. */
const texto = (t: string) => '(' + latino(t).replace(/[\\()]/g, '\\$&')
  .replace(/[\x80-\xff]/g, (c) => '\\' + c.charCodeAt(0).toString(8).padStart(3, '0')) + ')';
const dos = (n: number) => String(n).padStart(2, '0');

/**
 * Firma como actualización incremental: agrega objetos al final sin tocar un solo byte anterior,
 * por eso las firmas previas siguen siendo válidas.
 */
export async function firmarConCertificado(pdf: Buffer, campo: Campo, titular: Titular, ahora: Date, firmaHecha?: string) {
  const t = pdf.toString('latin1');
  const cola = t.slice(t.lastIndexOf('trailer'));
  const previo = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(cola)?.[1];
  const size = Number(/\/Size\s+(\d+)/.exec(cola)?.[1]);
  const root = /\/Root\s+(\d+\s+\d+\s+R)/.exec(cola)?.[1];
  const info = /\/Info\s+(\d+\s+\d+\s+R)/.exec(cola)?.[1];
  if (!previo || !size || !root) throw new Error('Estructura de PDF inesperada');

  const local = new Date(ahora.getTime() - 5 * 3600_000); // Ecuador continental, UTC-5
  const dia = `${dos(local.getUTCDate())}/${dos(local.getUTCMonth() + 1)}/${local.getUTCFullYear()}`;
  const hora = `${dos(local.getUTCHours())}:${dos(local.getUTCMinutes())}:${dos(local.getUTCSeconds())}`;
  const M = `D:${local.getUTCFullYear()}${dos(local.getUTCMonth() + 1)}${dos(local.getUTCDate())}${hora.replace(/:/g, '')}-05'00'`;

  const [x1, y1, x2, y2] = campo.rect;
  const ancho = x2 - x1, alto = y2 - y1;
  const lineas: [string, number, string][] = [
    ['F1', 8, 'Firmado electrónicamente por:'], ['F2', 11, titular.nombre.slice(0, 34)],
    ['F1', 7, `Emisor: ${titular.emisor.slice(0, 52)}`], ['F1', 7, `Fecha: ${dia} ${hora} (UTC-5)`],
    ['F1', 6, 'La plataforma no verifica la revocación del certificado'],
  ];
  const sello = `q 0.91 0.97 0.97 rg 4 4 ${ancho - 8} ${alto - 8} re f Q BT 0.05 0.2 0.22 rg 12 ${alto - 20} Td `
    + lineas.map(([f, s, l], i) => `/${f} ${s} Tf ${i ? '0 -15 Td ' : ''}${texto(l)} Tj`).join(' ') + ' ET';

  const firma = size, apariencia = size + 1;
  const fuente = (n: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${n} /Encoding /WinAnsiEncoding >>`;
  const objetos: [number, string][] = [
    [campo.objeto, `<< /Type /Annot /Subtype /Widget /FT /Sig /T (Firma${campo.orden}) /F 132 /Rect [${campo.rect.join(' ')}] /P ${campo.pagina} 0 R /V ${firma} 0 R /AP << /N ${apariencia} 0 R >> >>`],
    [firma, `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 /********** /********** /**********] /Contents <${'0'.repeat(LARGO_FIRMA * 2)}> /Reason ${texto('Firma del documento en IntegraSign')} /Name ${texto(titular.nombre)} /M (${M}) >>`],
    [apariencia, `<< /Type /XObject /Subtype /Form /BBox [0 0 ${ancho} ${alto}] /Resources << /Font << /F1 ${fuente('Helvetica')} /F2 ${fuente('Helvetica-Bold')} >> >> /Length ${sello.length} >>\nstream\n${sello}\nendstream`],
  ];
  let salida = t.endsWith('\n') ? '' : '\n';
  const posiciones = new Map<number, number>();
  for (const [n, cuerpo] of objetos) {
    posiciones.set(n, pdf.length + salida.length);
    salida += `${n} 0 obj\n${cuerpo}\nendobj\n`;
  }
  const entrada = (n: number) => `${String(posiciones.get(n)).padStart(10, '0')} 00000 n \n`;
  const xref = pdf.length + salida.length;
  salida += `xref\n${campo.objeto} 1\n${entrada(campo.objeto)}${firma} 2\n${entrada(firma)}${entrada(apariencia)}`
    + `trailer\n<< /Size ${size + 2} /Root ${root}${info ? ` /Info ${info}` : ''} /Prev ${previo} >>\nstartxref\n${xref}\n%%EOF`;

  const firmante = new FirmaExterna(titular.cadena, firmaHecha);
  const firmado = await new SignPdf().sign(Buffer.concat([pdf, Buffer.from(salida, 'latin1')]), firmante, ahora);
  return { pdf: firmado, resumen: firmante.resumen };
}
