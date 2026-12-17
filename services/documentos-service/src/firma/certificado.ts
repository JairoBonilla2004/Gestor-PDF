import * as forge from 'node-forge';
import { ErrorNegocio } from '../comun/errores';

export interface Titular { nombre: string; emisor: string; desde: Date; hasta: Date; cadena: forge.pki.Certificate[] }
const fecha = (d: Date) => d.toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric' });

/**
 * Lee los certificados públicos que envía el navegador (el del firmante va primero) y comprueba su vigencia (RF-26).
 * El .p12, su clave y la llave privada nunca llegan al servidor. No consulta la revocación.
 */
export function leerCertificados(entrada: unknown): Titular {
  let cadena: forge.pki.Certificate[];
  try {
    if (!Array.isArray(entrada) || !entrada.length || entrada.length > 5 || entrada.some((c) => typeof c !== 'string' || c.length > 12_000)) throw new Error();
    cadena = entrada.map((c: string) => forge.pki.certificateFromAsn1(forge.asn1.fromDer(forge.util.decode64(c))));
    if (!(cadena[0].publicKey as forge.pki.rsa.PublicKey).n) throw new Error();
  } catch {
    throw new ErrorNegocio(422, 'CERTIFICADO_INVALIDO', 'El certificado está dañado o no es de tipo RSA. Puede intentarlo de nuevo');
  }
  const cert = cadena[0], { notBefore: desde, notAfter: hasta } = cert.validity, ahora = new Date();
  if (hasta < ahora) throw new ErrorNegocio(422, 'CERTIFICADO_VENCIDO', `Su certificado venció el ${fecha(hasta)}. Use un certificado vigente`);
  if (desde > ahora) throw new ErrorNegocio(422, 'CERTIFICADO_NO_VIGENTE', `Su certificado será válido desde el ${fecha(desde)}. Use un certificado vigente`);
  const uso = cert.getExtension('keyUsage') as any;
  if (uso && !uso.digitalSignature && !uso.nonRepudiation) throw new ErrorNegocio(422, 'CERTIFICADO_INVALIDO', 'Ese certificado no está emitido para firmar');
  const cn = (e: { getField(n: string): any }) => utf8(String(e.getField('CN')?.value ?? e.getField('O')?.value ?? 'Sin nombre'));
  return { nombre: cn(cert.subject), emisor: cn(cert.issuer), desde, hasta, cadena };
}
function utf8(t: string) { try { return forge.util.decodeUtf8(t); } catch { return t; } }
