// Prepara el entorno local: secretos, claves JWT, certificado HTTPS, certificados .p12 de prueba y kong.yml.
// Es repetible: no reemplaza lo que ya existe, salvo kong.yml.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import forge from 'node-forge';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const ruta = (...p) => join(raiz, ...p);
const CLAVE_P12 = 'clave123';
mkdirSync(ruta('secrets'), { recursive: true });
mkdirSync(ruta('certificados-prueba'), { recursive: true });

const DIA = 86400000;
function certificado(cn, desde, hasta, extensiones = []) {
  const par = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const privada = forge.pki.privateKeyFromPem(par.privateKey.export({ type: 'pkcs1', format: 'pem' }));
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.setRsaPublicKey(privada.n, privada.e);
  cert.serialNumber = '01' + randomBytes(8).toString('hex');
  cert.validity.notBefore = new Date(Date.now() + desde * DIA);
  cert.validity.notAfter = new Date(Date.now() + hasta * DIA);
  const sujeto = [{ name: 'commonName', value: cn }, { name: 'organizationName', value: 'IntegraSign Pruebas' }, { name: 'countryName', value: 'EC' }];
  cert.setSubject(sujeto); cert.setIssuer(sujeto);
  if (extensiones.length) cert.setExtensions(extensiones);
  cert.sign(privada, forge.md.sha256.create());
  return { privada, cert };
}
const der = (c) => Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(c)).getBytes(), 'latin1');

// 1. Claves RS256 para los JWT
if (!existsSync(ruta('secrets/jwt-privada.pem'))) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  writeFileSync(ruta('secrets/jwt-privada.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }));
  writeFileSync(ruta('secrets/jwt-publica.pem'), publicKey.export({ type: 'spki', format: 'pem' }));
}

// 2. Certificado HTTPS local (autofirmado)
if (!existsSync(ruta('secrets/tls.crt'))) {
  const { privada, cert } = certificado('localhost', -1, 365, [
    { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }] }]);
  writeFileSync(ruta('secrets/tls.crt'), forge.pki.certificateToPem(cert));
  writeFileSync(ruta('secrets/tls.key'), forge.pki.privateKeyToPem(privada));
}

// 3. Certificados .p12 de prueba (clave: clave123)
const casos = {
  'admin': ['Administrador IntegraSign', -1, 365],
  'firmante1': ['Carlos Mendoza', -1, 365],
  'firmante2': ['Lucia Andrade', -1, 365],
  'firmante3': ['Daniela Paredes', -1, 365],
  'vencido': ['Certificado Vencido', -400, -30],
  'aun-no-valido': ['Certificado Futuro', 30, 400],
};
let huellaAdmin = null;
for (const [archivo, [cn, desde, hasta]] of Object.entries(casos)) {
  const destino = ruta('certificados-prueba', archivo + '.p12');
  if (existsSync(destino)) continue;
  const { privada, cert } = certificado(cn, desde, hasta);
  const p12 = forge.pkcs12.toPkcs12Asn1(privada, [cert], CLAVE_P12, { algorithm: 'aes256', friendlyName: cn });
  writeFileSync(destino, Buffer.from(forge.asn1.toDer(p12).getBytes(), 'latin1'));
  if (archivo === 'admin') {
    const md = forge.md.sha256.create(); md.update(der(cert).toString('latin1'));
    huellaAdmin = md.digest().toHex();
  }
}

// Si .env se perdió pero el admin.p12 sigue ahí, la huella se recalcula desde él
if (!huellaAdmin && existsSync(ruta('certificados-prueba/admin.p12'))) {
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(readFileSync(ruta('certificados-prueba/admin.p12')).toString('latin1')), CLAVE_P12);
  const c = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag][0].cert;
  const md = forge.md.sha256.create(); md.update(der(c).toString('latin1'));
  huellaAdmin = md.digest().toHex();
}

// 4. Archivo .env con secretos aleatorios
let env = existsSync(ruta('.env')) ? readFileSync(ruta('.env'), 'utf8') : readFileSync(ruta('.env.example'), 'utf8');
for (const v of ['DB_PASSWORD', 'OTP_PEPPER', 'ENLACE_SECRETO', 'CLAVE_INTERNA'])
  env = env.replace(new RegExp(`^${v}=[ \\t]*$`, 'm'), `${v}=${randomBytes(24).toString('hex')}`);
if (huellaAdmin) env = env.replace(/^ADMIN_CERT_SHA256=.*$/m, `ADMIN_CERT_SHA256=${huellaAdmin}`);
writeFileSync(ruta('.env'), env);

// 5. kong.yml con la clave pública
const publica = readFileSync(ruta('secrets/jwt-publica.pem'), 'utf8').trim().split(/\r?\n/).map((l) => '          ' + l).join('\n');
writeFileSync(ruta('kong/kong.yml'), readFileSync(ruta('kong/kong.plantilla.yml'), 'utf8').replace('__CLAVE_PUBLICA__', publica));
console.log('Entorno listo. Certificados de prueba en certificados-prueba/ (clave: ' + CLAVE_P12 + ')');
