import { createHash, verify } from 'node:crypto';
import * as forge from 'node-forge';

export interface ResultadoFirma { titular: string; emisor: string; valida: boolean }
export interface ResultadoVerificacion { firmas: ResultadoFirma[]; integro: boolean }

/** Comprueba cada firma electrónica del PDF y que no se haya agregado nada después de la última. */
export function verificarFirmas(pdf: Buffer): ResultadoVerificacion {
  const t = pdf.toString('latin1');
  const firmas: ResultadoFirma[] = [];
  let cubreTodo = false;
  for (const m of t.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)) {
    const [a, b, c, d] = m.slice(1).map(Number);
    const r: ResultadoFirma = { titular: 'Desconocido', emisor: 'Desconocido', valida: false };
    firmas.push(r);
    cubreTodo = a === 0 && c + d === pdf.length;
    try {
      const der = Buffer.from(t.slice(a + b + 1, c - 1), 'hex').toString('latin1');
      const asn1 = forge.asn1.fromDer(forge.util.createBuffer(der), { parseAllBytes: false } as any);
      const p7: any = forge.pkcs7.messageFromAsn1(asn1);
      const atributos: any[] = p7.rawCapture.authenticatedAttributes;
      const declarado = atributos.map((x) => x.value)
        .find((v) => forge.asn1.derToOid(v[0].value) === forge.pki.oids.messageDigest)?.[1].value[0].value as string;
      const real = createHash('sha256').update(pdf.subarray(a, a + b)).update(pdf.subarray(c, c + d)).digest().toString('latin1');
      const firmado = forge.asn1.toDer(forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, atributos)).getBytes();
      for (const cert of p7.certificates as forge.pki.Certificate[]) {
        if (!verify('sha256', Buffer.from(firmado, 'latin1'), forge.pki.certificateToPem(cert), Buffer.from(p7.rawCapture.signature, 'latin1'))) continue;
        r.titular = String(cert.subject.getField('CN')?.value ?? r.titular);
        r.emisor = String(cert.issuer.getField('CN')?.value ?? r.emisor);
        r.valida = declarado === real;
        break;
      }
    } catch {
      // Una firma ilegible cuenta como no válida
    }
  }
  return { firmas, integro: firmas.length > 0 && cubreTodo && firmas.every((f) => f.valida) };
}
