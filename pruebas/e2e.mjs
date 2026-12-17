/* Pruebas de extremo a extremo. Corren en una copia aislada (proyecto integrasign-pruebas, puerto 8443),
   así que no tocan los datos ni el correo de la instalación normal. Use .\pruebas\ejecutar.ps1 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import forge from 'node-forge';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // certificado local autofirmado
process.removeAllListeners('warning');
const RAIZ = new URL('..', import.meta.url);
const env = Object.fromEntries(readFileSync(new URL('.env', RAIZ), 'utf8').split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const API = 'https://localhost:8443/api/', MAIL = 'http://localhost:8026/api/v1/';
const soloCuentas = process.argv[2] === 'cuentas';
// El mismo código que usa el navegador para abrir el .p12 y firmar
const navegador = vm.createContext({ forge, Uint8Array });
vm.runInContext(readFileSync(new URL('frontend/publico/js/certificado.js', RAIZ), 'utf8'), navegador);
const abrirP12 = (bytes, clave = 'clave123') => navegador.abrirP12(new Blob([bytes]), clave);

const resultados = [];
async function caso(nombre, fn) {
  const t = Date.now();
  try { await fn(); resultados.push([nombre, 'PASA', '', Date.now() - t]); console.log('PASA  ' + nombre); }
  catch (e) { resultados.push([nombre, 'FALLA', e.message, Date.now() - t]); console.log('FALLA ' + nombre + '\n      ' + e.message); }
}
function igual(a, b, que) { if (a !== b) throw new Error(`${que}: se esperaba ${JSON.stringify(b)} y llegó ${JSON.stringify(a)}`); }
function cierto(v, que) { if (!v) throw new Error(que); }
const docker = (...a) => execFileSync('docker', ['compose', '-p', 'integrasign-pruebas', '-f', 'docker-compose.yml', '-f', 'pruebas/docker-compose.pruebas.yml', ...a], { cwd: fileURLToPath(RAIZ), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const sql = (base, q) => docker('exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', base + '_db', '-tAc', q).trim();
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(fn, que, ms = 20000) {
  const fin = Date.now() + ms;
  for (;;) { const r = await fn(); if (r) return r; if (Date.now() > fin) throw new Error('No ocurrió a tiempo: ' + que); await espera(400); }
}
async function pedir(metodo, ruta, { token, enlace, json, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (enlace) headers['X-Enlace-Token'] = enlace;
  let body;
  if (json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) { body = new FormData(); for (const [k, v] of Object.entries(form)) Array.isArray(v) ? body.append(k, new Blob([v[0]]), v[1]) : body.append(k, v); }
  const r = await fetch(API + ruta, { method: metodo, headers, body });
  // Las pruebas superan el límite por minuto de Kong: se espera y se repite
  if (r.status === 429 && r.headers.get('retry-after')) { await espera(1000 * r.headers.get('retry-after') + 500); return pedir(metodo, ruta, { token, enlace, json, form }); }
  const b = Buffer.from(await r.arrayBuffer());
  let d = null;
  if ((r.headers.get('content-type') || '').includes('json')) d = JSON.parse(b.toString());
  return { s: r.status, d, b };
}
async function bien(metodo, ruta, o) { const r = await pedir(metodo, ruta, o); if (r.s >= 300) throw new Error(`${metodo} ${ruta} → ${r.s} ${JSON.stringify(r.d)}`); return r.d ?? r.b; }
async function mal(codigoHttp, codigo, metodo, ruta, o) {
  const r = await pedir(metodo, ruta, o);
  igual(r.s, codigoHttp, `${metodo} ${ruta}`);
  if (codigo) igual(r.d?.codigo, codigo, `${metodo} ${ruta}`);
  return r.d;
}
/* Último correo recibido por una persona, con filtro opcional por asunto y fecha */
async function correo(destino, asunto = /./, desde = 0) {
  return hasta(async () => {
    const l = await (await fetch(MAIL + 'search?query=' + encodeURIComponent('to:"' + destino + '"'))).json();
    const m = l.messages.find((x) => asunto.test(x.Subject) && Date.parse(x.Created) >= desde);
    return m && (await fetch(MAIL + 'message/' + m.ID)).json();
  }, 'correo a ' + destino + ' ' + asunto);
}
const codigoDe = async (destino, desde) => /<strong>(\d{6})<\/strong>/.exec((await correo(destino, /código/i, desde)).HTML)[1];
const enlaceDe = async (destino, desde) => /11-revisar-documento\.html#([\w-]{43})/.exec((await correo(destino, /./, desde)).HTML)[1];
function cedula() {
  const d = [1, 7, randomInt(6), ...Array.from({ length: 6 }, () => randomInt(10))];
  const s = d.reduce((a, n, i) => { const v = i % 2 ? n : n * 2; return a + (v > 9 ? v - 9 : v); }, 0);
  return d.join('') + ((10 - s % 10) % 10);
}
const cert = (n) => readFileSync(new URL('certificados-prueba/' + n + '.p12', RAIZ));
async function pdf(paginas, texto = 'Contrato de prueba') {
  const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= paginas; i++) d.addPage([595, 842]).drawText(`${texto} - hoja ${i}`, { x: 60, y: 760, size: 18, font: f });
  return Buffer.from(await d.save({ useObjectStreams: false }));
}
/* PDF con imágenes de ruido que pesa exactamente los bytes pedidos */
async function pdfDe(bytes, paginas = 10) {
  let relleno = 1000;
  for (let i = 0; i < 6; i++) {
    const d = await PDFDocument.create(), lado = Math.floor(Math.sqrt((bytes - 60000) / paginas / 3));
    for (let p = 0; p < paginas; p++) {
      const img = d.context.register(d.context.stream(ruido.subarray(p, p + lado * lado * 3), { Type: 'XObject', Subtype: 'Image', Width: lado, Height: lado, ColorSpace: 'DeviceRGB', BitsPerComponent: 8 }));
      const g = d.addPage([595, 842]); g.node.setXObject(PDFName.of('Im0'), img);
      g.node.addContentStream(d.context.register(d.context.stream('q 500 0 0 500 40 200 cm /Im0 Do Q')));
    }
    d.catalog.set(PDFName.of('Relleno'), d.context.register(d.context.stream(ruido.subarray(0, relleno))));
    const b = Buffer.from(await d.save({ useObjectStreams: false }));
    if (b.length === bytes) return b;
    relleno += bytes - b.length;
  }
  throw new Error('No se pudo generar el PDF de prueba');
}
const ruido = randomBytes(21 * 1048576);
/* PNG de una "firma" oscura sobre papel gris claro */
function fotoFirma(vacia = false) {
  const w = 600, h = 260, filas = [];
  for (let y = 0; y < h; y++) {
    const f = Buffer.alloc(1 + w * 3, 225); f[0] = 0;
    if (!vacia) for (let x = 60; x < 540; x++) if (Math.abs(y - (130 + 60 * Math.sin(x / 28))) < 5) f.fill(25, 1 + x * 3, 4 + x * 3);
    filas.push(f);
  }
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xEDB88320 : 0); } return ~c >>> 0; };
  const trozo = (t, d) => { const c = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), k = Buffer.alloc(4); l.writeUInt32BE(d.length); k.writeUInt32BE(crc(c)); return Buffer.concat([l, c, k]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), trozo('IHDR', ih), trozo('IDAT', deflateSync(Buffer.concat(filas))), trozo('IEND', Buffer.alloc(0))]);
}

const marca = Date.now().toString(36);
const CLAVE = 'Prueba2026*';
async function crearCuenta(nombre, verificar = true) {
  const c = { nombres: nombre, apellidos: 'De Prueba', cedula: cedula(), correo: `${nombre.toLowerCase()}.${marca}@prueba.ec`, clave: CLAVE };
  await bien('POST', 'auth/registro', { json: c });
  if (verificar) { await bien('POST', 'auth/verificar', { json: { correo: c.correo, codigo: await codigoDe(c.correo) } }); Object.assign(c, await bien('POST', 'auth/login', { json: { correo: c.correo, clave: CLAVE } })); }
  return c;
}

/* ---------- Cuentas ---------- */
let ana, beto, admin;
await caso('RF-01/02 Registro, código por correo, activación e ingreso', async () => {
  ana = await crearCuenta('Ana', false);
  await mal(403, 'CORREO_SIN_VERIFICAR', 'POST', 'auth/login', { json: { correo: ana.correo, clave: CLAVE } });
  const codigo = await codigoDe(ana.correo);
  cierto((await pedir('POST', 'auth/verificar', { json: { correo: ana.correo, codigo: codigo === '000000' ? '111111' : '000000' } })).s >= 400, 'Aceptó un código incorrecto');
  await bien('POST', 'auth/verificar', { json: { correo: ana.correo, codigo } });
  cierto((await pedir('POST', 'auth/verificar', { json: { correo: ana.correo, codigo } })).s >= 400, 'El código se pudo usar dos veces');
  Object.assign(ana, await bien('POST', 'auth/login', { json: { correo: ana.correo, clave: CLAVE } }));
  igual(ana.cuenta.rol, 'USUARIO', 'rol');
});
await caso('RF-01 Rechaza correo repetido, cédula falsa y clave débil', async () => {
  const b = { nombres: 'Otra', apellidos: 'Persona', cedula: cedula(), correo: ana.correo, clave: CLAVE };
  await mal(409, 'CORREO_REGISTRADO', 'POST', 'auth/registro', { json: b });
  await mal(400, null, 'POST', 'auth/registro', { json: { ...b, correo: `x.${marca}@prueba.ec`, cedula: '1234567890' } });
  await mal(400, null, 'POST', 'auth/registro', { json: { ...b, correo: `x.${marca}@prueba.ec`, clave: 'Cort4*' } });
  for (const clave of ['prueba2026*', 'PRUEBA2026*', 'PruebaDebil*', 'Prueba2026']) await mal(400, null, 'POST', 'auth/registro', { json: { ...b, correo: `x.${marca}@prueba.ec`, clave } });
});
await caso('RF-03 Credenciales falsas: mensaje genérico y bloqueo al quinto fallo', async () => {
  beto = await crearCuenta('Beto');
  const a = await mal(401, 'CREDENCIALES_INVALIDAS', 'POST', 'auth/login', { json: { correo: `nadie.${marca}@prueba.ec`, clave: 'Incorrecta1' } });
  for (let i = 0; i < 5; i++) igual((await mal(401, 'CREDENCIALES_INVALIDAS', 'POST', 'auth/login', { json: { correo: beto.correo, clave: 'Incorrecta1' } })).mensaje, a.mensaje, 'mensaje');
  await mal(429, 'BLOQUEO_TEMPORAL', 'POST', 'auth/login', { json: { correo: beto.correo, clave: CLAVE } });
});
await caso('RF-05 Cambio de correo con verificación del nuevo', async () => {
  const nuevo = `ana2.${marca}@prueba.ec`;
  await bien('POST', 'cuentas/yo/correo', { token: ana.token, json: { correo: nuevo } });
  await mal(422, 'CODIGO_INVALIDO', 'POST', 'cuentas/yo/correo/confirmar', { token: ana.token, json: { codigo: '000000' } });
  Object.assign(ana, await bien('POST', 'cuentas/yo/correo/confirmar', { token: ana.token, json: { codigo: await codigoDe(nuevo) } }));
  igual(ana.cuenta.correo, nuevo, 'correo'); ana.correo = nuevo;
});
await caso('RNF Kong exige sesión en las rutas privadas y rechaza tokens alterados', async () => {
  await mal(401, null, 'GET', 'cuentas/yo/renovar');
  await mal(401, null, 'POST', 'cuentas/yo/renovar', { token: ana.token.slice(0, -6) + 'AAAAAA' });
  await mal(401, null, 'GET', 'tramites');
  await mal(401, null, 'GET', 'documentos');
  await mal(403, null, 'GET', 'cuentas', { token: ana.token });
});
const CLAVE_ADMIN = 'AdminPruebas2026*';
await caso('RF-04 Administrador: contraseña + certificado .p12 y cambio de clave inicial', async () => {
  let inicial = env.ADMIN_CLAVE_INICIAL;
  let r = await pedir('POST', 'auth/login', { json: { correo: env.ADMIN_CORREO, clave: inicial } });
  for (const otra of [CLAVE_ADMIN, 'AdminPruebas2026']) if (r.s === 401) { inicial = otra; r = await pedir('POST', 'auth/login', { json: { correo: env.ADMIN_CORREO, clave: inicial } }); }
  igual(r.d.requiere, 'CERTIFICADO', 'segundo factor');
  const tokenPrevio = r.d.tokenPrevio, p = async (n) => { const c = await abrirP12(cert(n)); return { json: { tokenPrevio, certificado: c.certificados[0], firma: c.firmarTexto('integrasign-acceso:' + tokenPrevio) } }; };
  await mal(401, null, 'GET', 'cuentas', { token: tokenPrevio });
  await mal(403, 'CERTIFICADO_NO_AUTORIZADO', 'POST', 'auth/certificado', await p('firmante1'));
  await mal(422, 'CERTIFICADO_VENCIDO', 'POST', 'auth/certificado', await p('vencido'));
  await mal(422, 'CERTIFICADO_NO_VIGENTE', 'POST', 'auth/certificado', await p('aun-no-valido'));
  await mal(422, 'CERTIFICADO_INVALIDO', 'POST', 'auth/certificado', { json: { ...(await p('admin')).json, firma: (await p('firmante1')).json.firma } }); // certificado público sin su llave
  admin = await bien('POST', 'auth/certificado', await p('admin'));
  if (admin.cuenta.debeCambiarClave) {
    await mal(403, null, 'GET', 'cuentas', { token: admin.token });
    admin = await bien('POST', 'cuentas/yo/clave', { token: admin.token, json: { actual: inicial, nueva: CLAVE_ADMIN } });
  }
  await bien('GET', 'cuentas', { token: admin.token });
});
await caso('RF-23 Administrador corrige, suspende y reactiva cuentas', async () => {
  const id = ana.cuenta.id, t = { token: admin.token };
  const c = await bien('PUT', 'cuentas/' + id, { ...t, json: { nombres: 'Ana María', apellidos: 'De Prueba', cedula: ana.cedula, correo: ana.correo } });
  igual(c.nombres, 'Ana María', 'nombres');
  await bien('POST', `cuentas/${id}/suspender`, t);
  await mal(401, 'CREDENCIALES_INVALIDAS', 'POST', 'auth/login', { json: { correo: ana.correo, clave: CLAVE } });
  await mal(401, null, 'POST', 'cuentas/yo/renovar', { token: ana.token });
  await bien('POST', `cuentas/${id}/reactivar`, t);
  Object.assign(ana, await bien('POST', 'auth/login', { json: { correo: ana.correo, clave: CLAVE } }));
});

await caso('RNF-01 Todas las contraseñas están guardadas con bcrypt', async () => {
  igual(sql('auth', "SELECT count(*) FROM cuenta WHERE clave_hash !~ '^[$]2[aby][$]1[0-9][$].{53}$'"), '0', 'contraseñas sin bcrypt');
  cierto(Number(sql('auth', 'SELECT count(*) FROM cuenta')) > 2, 'No hay cuentas que revisar');
});

/* ---------- Documentos, trámites y firma ---------- */
if (!soloCuentas) {
  const T = () => ({ token: ana.token });
  const subir = async (b, nombre = 'contrato.pdf') => bien('POST', 'documentos', { ...T(), form: { archivo: [b, nombre] } });
  const persona = (n) => ({ nombre: n, correo: `${n.toLowerCase()}.${marca}.${randomInt(1e6)}@firma.ec` });
  async function tramite(tipo, firmantes, b) {
    const d = await subir(b ?? await pdf(2));
    const t = await bien('POST', 'tramites', { ...T(), json: { titulo: 'Trámite ' + tipo + ' ' + marca, tipo, documentoId: d.id, firmantes } });
    const desde = Date.now() - 1000;
    await bien('POST', `tramites/${t.id}/iniciar`, T());
    return { id: t.id, doc: d.id, desde };
  }
  const ver = (id) => bien('GET', 'tramites/' + id, T());
  /** Como el navegador: con .p12 solo envía los certificados públicos y la firma; con foto, la imagen. */
  async function firmar(enlace, archivo, nombre, { clave = 'clave123', ...extra } = {}) {
    if (!nombre.endsWith('.p12')) return pedir('POST', 'firma/firmar', { enlace, form: { archivo: [archivo, nombre], acepta: 'true' } });
    let c;
    try { c = await abrirP12(archivo, clave); } catch (e) { return { s: 422, d: { codigo: 'LOCAL', mensaje: e.message } }; }
    const r = await pedir('POST', 'firma/preparar', { enlace, json: { certificados: c.certificados } });
    if (r.s !== 200) return r;
    return pedir('POST', 'firma/firmar', { enlace, json: { certificados: c.certificados, firma: c.firmar(r.d.resumen), fecha: r.d.fecha, declaraNoRevocado: true, acepta: true, ...extra } });
  }

  await caso('RF-06 Valida el archivo: ni falsos PDF ni más de 20 MB', async () => {
    cierto((await pedir('POST', 'documentos', { ...T(), form: { archivo: [Buffer.from('hola'), 'falso.pdf'] } })).s >= 400, 'Aceptó un PDF falso');
    cierto((await pedir('POST', 'documentos', { ...T(), form: { archivo: [Buffer.concat([await pdf(1), Buffer.alloc(21 * 1048576)]), 'grande.pdf'] } })).s >= 400, 'Aceptó más de 20 MB');
  });
  await caso('RF-20 Unir, extraer, comprimir y proteger', async () => {
    const a = await subir(await pdf(3)), b = await subir(await pdf(2)), foto = await subir(fotoFirma(), 'anexo.png');
    const u = await bien('POST', 'documentos/herramientas/unir', { ...T(), json: { ids: [a.id, b.id, foto.id] } });
    igual(u.paginas, 6, 'páginas unidas');
    igual((await bien('POST', 'documentos/herramientas/extraer', { ...T(), json: { id: u.id, rango: '1-2, 5' } })).paginas, 3, 'páginas extraídas');
    cierto((await pedir('POST', 'documentos/herramientas/extraer', { ...T(), json: { id: u.id, rango: '9' } })).s >= 400, 'Aceptó una página inexistente');
    const c = await bien('POST', 'documentos/herramientas/comprimir', { ...T(), json: { id: u.id, nivel: 'alta' } });
    cierto(c.tamano <= u.tamano, 'La compresión agrandó el archivo');
    const p = await bien('POST', 'documentos/herramientas/proteger', { ...T(), json: { id: a.id, clave: 'Secreta123' } });
    cierto((await bien('GET', `documentos/${p.id}/contenido`, T())).includes('/Encrypt'), 'La copia no quedó cifrada');
  });
  await caso('RNF-10/16 Admite 20 MB exactos y rechaza archivos renombrados, dañados o con contenido activo', async () => {
    const MB20 = 20 * 1048576;
    igual((await subir(await pdfDe(MB20))).tamano, MB20, 'tamaño admitido');
    const no = (b, http, codigo) => mal(http, codigo, 'POST', 'documentos', { ...T(), form: { archivo: [b, 'x.pdf'] } });
    await no(await pdfDe(MB20 + 1), 413, 'ARCHIVO_GRANDE');
    await no(fotoFirma(), 422, 'NO_ES_PDF');
    await no((await pdf(3)).subarray(0, 700), 422, 'PDF_DANADO');
    const d = await PDFDocument.create(); d.addPage(); d.addJavaScript('x', 'app.alert(1)');
    await no(Buffer.from(await d.save()), 422, 'CONTENIDO_ACTIVO');
  });
  await caso('RF-07 Condiciones: de 1 a 5 firmantes, sin correos repetidos ni inválidos, y borrador corregible', async () => {
    const d = await subir(await pdf(1)), f = Array.from({ length: 6 }, (_, i) => persona('P' + i));
    const base = { titulo: 'Condiciones', tipo: 'P12', documentoId: d.id, firmantes: f.slice(0, 5) };
    const no = (x) => mal(400, 'DATOS_INVALIDOS', 'POST', 'tramites', { ...T(), json: { ...base, ...x } });
    await no({ firmantes: f }); await no({ firmantes: [] }); await no({ firmantes: [f[0], { ...f[1], correo: f[0].correo.toUpperCase() }] });
    await no({ firmantes: [{ nombre: 'Mal', correo: 'sin-arroba' }] }); await no({ tipo: undefined }); await no({ tipo: 'AMBAS' });
    const t = await bien('POST', 'tramites', { ...T(), json: base });
    igual(t.estado, 'BORRADOR', 'estado');
    const c = await bien('PUT', 'tramites/' + t.id, { ...T(), json: { ...base, tipo: 'MANUSCRITA', firmantes: [f[4], f[0]] } });
    igual(c.tipo + c.firmantes.map((x) => x.correo), 'MANUSCRITA' + [f[4].correo, f[0].correo], 'borrador corregido');
    await espera(2500);
    igual((await (await fetch(MAIL + 'search?query=' + encodeURIComponent(`to:"${f[4].correo}"`))).json()).messages.length, 0, 'correos antes de confirmar');
  });
  await caso('RF-08/RNF-15 Doble inicio simultáneo, bloqueo del trámite y huella del original', async () => {
    const b = await pdf(2), d = await subir(b), f = [persona('Doble')];
    const json = { titulo: 'Bloqueo', tipo: 'P12', documentoId: d.id, firmantes: f };
    const t = await bien('POST', 'tramites', { ...T(), json });
    const r = await Promise.all([1, 2].map(() => pedir('POST', `tramites/${t.id}/iniciar`, T())));
    igual(r.map((x) => x.s).sort().join(), '200,409', 'respuestas');
    const v = await ver(t.id);
    igual(v.huellaOriginal, createHash('sha256').update(b).digest('hex'), 'huella del original');
    igual(v.correos.length, 1, 'convocatorias');
    await mal(409, 'TRAMITE_BLOQUEADO', 'PUT', 'tramites/' + t.id, { ...T(), json });
    cierto(/copia derivada/.test((await mal(409, 'DOCUMENTO_BLOQUEADO', 'POST', 'documentos/herramientas/extraer', { ...T(), json: { id: d.id, rango: '1' } })).mensaje), 'No sugiere la copia derivada');
    igual((await ver(t.id)).huellaOriginal, v.huellaOriginal, 'huella tras los intentos');
    // Dos firmas idénticas al mismo tiempo
    const enlace = await enlaceDe(f[0].correo), c = await abrirP12(cert('firmante1')), p = await bien('POST', 'firma/preparar', { enlace, json: { certificados: c.certificados } });
    const envio = { enlace, json: { certificados: c.certificados, firma: c.firmar(p.resumen), fecha: p.fecha, declaraNoRevocado: true, acepta: true } };
    const z = await Promise.all([1, 2, 3].map(() => pedir('POST', 'firma/firmar', envio)));
    igual(z.filter((x) => x.s < 300).length, 1, 'firmas aceptadas');
    igual((await ver(t.id)).bitacora.filter((x) => x.accion === 'FIRMA').length, 1, 'firmas registradas');
  });
  await caso('RF-09/17/19, RNF-13 Cinco firmantes en orden, cierre y bitácora completa', async () => {
    const f = ['A', 'B', 'C', 'D', 'E'].map((x) => persona('Cinco' + x)), t = await tramite('MANUSCRITA', f);
    for (let i = 0; i < 5; i++) {
      const v = await ver(t.id);
      igual(v.firmantes.map((x) => x.estado).join(), f.map((_, k) => k < i ? 'FIRMADO' : k === i ? 'TURNO' : 'PENDIENTE').join(), 'estados');
      igual(v.correos.filter((x) => x.tipo === 'TURNO').length, i + 1, 'convocatorias');
      igual((await firmar(await enlaceDe(f[i].correo), fotoFirma(), 'f.png')).s < 300, true, 'firma ' + (i + 1));
    }
    const v = await ver(t.id), n = (a) => v.bitacora.filter((x) => x.accion === a).length;
    igual(v.estado, 'CONCLUIDO', 'estado');
    igual([n('CREACION'), n('INICIO'), n('TURNO_HABILITADO'), n('FIRMA'), n('CONCLUSION')].join(), '1,1,5,5,1', 'eventos');
    cierto(v.bitacora.every((x) => x.actor && x.fecha && x.accion), 'Evento sin usuario, fecha o tipo');
    await mal(409, 'ESTADO_NO_PERMITIDO', 'POST', `tramites/${t.id}/cancelar`, T());
    // RF-22: si el archivo guardado se altera, se avisa y no se entrega
    const ruta = sql('documentos', `SELECT clave FROM documento_version WHERE documento_id='${t.doc}' ORDER BY numero DESC LIMIT 1`);
    docker('exec', '-T', 'mantenimiento', 'sh', '-c', `printf X | dd of=/almacen/${ruta} bs=1 seek=900 conv=notrunc`);
    igual((await bien('POST', `documentos/${t.doc}/verificar`, { ...T(), form: { nada: '' } })).valido, false, 'verificación del alterado');
    await mal(409, 'HUELLA_NO_COINCIDE', 'GET', `documentos/${t.doc}/contenido`, T());
  });
  let p12;
  await caso('RF-07/08/09/10/13/15/17/18/26 Tres firmas .p12 por turnos hasta concluir', async () => {
    const f = [persona('Uno'), persona('Dos'), persona('Tres')];
    p12 = await tramite('P12', f);
    for (let i = 0; i < 3; i++) {
      const enlace = await enlaceDe(f[i].correo, p12.desde);
      const v = await bien('GET', 'firma', { enlace });
      igual(v.orden, i + 1, 'turno');
      cierto((await bien('GET', 'firma/documento', { enlace })).subarray(0, 5).toString() === '%PDF-', 'No entregó el documento');
      if (i === 0) {
        igual((await (await fetch(MAIL + 'search?query=' + encodeURIComponent(`to:"${f[1].correo}"`))).json()).messages.length, 0, 'correos antes del turno');
        igual((await firmar(enlace, cert('vencido'), 'v.p12')).s, 422, 'certificado vencido');
        igual((await firmar(enlace, cert('firmante1'), 'f.p12', { clave: 'mala' })).s, 422, 'clave incorrecta');
        cierto((await firmar(enlace, cert('firmante1'), 'f.p12', { declaraNoRevocado: false })).s >= 400, 'Firmó sin declarar no revocado');
      }
      const r = await firmar(enlace, cert('firmante' + (i + 1)), 'f.p12');
      igual(r.s < 300, true, 'firma ' + (i + 1) + ' ' + JSON.stringify(r.d));
      await mal(410, 'ENLACE_USADO', 'GET', 'firma', { enlace });
    }
    igual((await ver(p12.id)).estado, 'CONCLUIDO', 'estado');
    p12.final = await bien('GET', `documentos/${p12.doc}/contenido`, T());
    const t = await ver(p12.id);
    igual(createHash('sha256').update(p12.final).digest('hex'), t.huellaFirmada, 'huella');
    await correo(ana.correo, /conclu/i, p12.desde);
  });
  await caso('RNF-04/05 El servidor rechaza firmas falsas y archivos .p12', async () => {
    const f = [persona('Falso')], t = await tramite('P12', f), enlace = await enlaceDe(f[0].correo, t.desde);
    const uno = await abrirP12(cert('firmante1')), dos = await abrirP12(cert('firmante2'));
    const { resumen, fecha } = await bien('POST', 'firma/preparar', { enlace, json: { certificados: uno.certificados } });
    const envio = { certificados: uno.certificados, fecha, declaraNoRevocado: true, acepta: true };
    await mal(422, 'FIRMA_INVALIDA', 'POST', 'firma/firmar', { enlace, json: { ...envio, firma: dos.firmar(resumen) } }); // llave de otra persona
    await mal(422, 'FIRMA_INVALIDA', 'POST', 'firma/firmar', { enlace, json: { ...envio, firma: uno.firmarTexto('otro documento') } });
    await mal(422, 'FIRMA_CADUCADA', 'POST', 'firma/firmar', { enlace, json: { ...envio, fecha: new Date(Date.now() - 600000).toISOString(), firma: uno.firmar(resumen) } });
    await mal(400, 'SIN_FIRMA', 'POST', 'firma/firmar', { enlace, form: { archivo: [cert('firmante1'), 'f.p12'], clave: 'clave123', declaraNoRevocado: 'true', acepta: 'true' } });
    igual((await ver(t.id)).estado, 'EN_CURSO', 'estado');
    await bien('POST', 'firma/firmar', { enlace, json: { ...envio, firma: uno.firmar(resumen) } });
  });
  await caso('RF-22 Verificación de integridad: auténtico y alterado', async () => {
    const v = await bien('POST', `documentos/${p12.doc}/verificar`, { ...T(), form: { nada: '' } });
    igual(v.valido, true, 'válido'); igual(v.firmas.firmas.length, 3, 'firmas');
    cierto(v.firmas.firmas.every((x) => x.valida), 'Alguna firma no es válida');
    const malo = Buffer.from(p12.final); malo[Math.floor(malo.length / 3)] ^= 1;
    igual((await bien('POST', `documentos/${p12.doc}/verificar`, { ...T(), form: { archivo: [malo, 'x.pdf'] } })).valido, false, 'alterado');
  });
  await caso('RF-21 Copias derivadas sin tocar el original firmado', async () => {
    const extra = await subir(await pdf(1, 'Anexo'));
    for (const j of [{ operacion: 'copia' }, { operacion: 'comprimir', nivel: 'media' }, { operacion: 'anexar', anexoId: extra.id }, { operacion: 'proteger', clave: 'Secreta123' }])
      igual((await bien('POST', `documentos/${p12.doc}/derivada`, { ...T(), json: j })).estado, 'DERIVADA', j.operacion);
    cierto(p12.final.equals(await bien('GET', `documentos/${p12.doc}/contenido`, T())), 'El original cambió');
    cierto((await pedir('POST', 'documentos/herramientas/comprimir', { ...T(), json: { id: p12.doc, nivel: 'alta' } })).s >= 400, 'Dejó modificar el documento firmado');
  });
  await caso('RF-16 Firma manuscrita: limpieza, vista previa y estampado', async () => {
    const f = [persona('Mano')], t = await tramite('MANUSCRITA', f), enlace = await enlaceDe(f[0].correo, t.desde);
    const v = await bien('POST', 'firma/vista-previa', { enlace, form: { archivo: [fotoFirma(), 'firma.png'] } });
    cierto(Buffer.from(v.png, 'base64').subarray(1, 4).toString() === 'PNG', 'La vista previa no es PNG');
    cierto((await pedir('POST', 'firma/vista-previa', { enlace, form: { archivo: [fotoFirma(true), 'vacia.png'] } })).s >= 400, 'Aceptó una foto vacía');
    const r = await firmar(enlace, fotoFirma(), 'firma.png');
    igual(r.s < 300, true, 'firma ' + JSON.stringify(r.d));
    igual((await ver(t.id)).estado, 'CONCLUIDO', 'estado');
  });
  await caso('RF-14/19 Rechazo con motivo, reenvío y cancelación', async () => {
    const f = [persona('Rosa'), persona('Luis')], t = await tramite('P12', f), enlace = await enlaceDe(f[0].correo, t.desde);
    cierto((await pedir('POST', 'firma/rechazar', { enlace, json: { motivo: '' } })).s >= 400, 'Aceptó un rechazo sin motivo');
    await bien('POST', 'firma/rechazar', { enlace, json: { motivo: 'La cláusula 2 está incompleta' } });
    igual((await ver(t.id)).estado, 'RECHAZADO', 'estado');
    await correo(ana.correo, /rechaz/i, t.desde);
    await espera(1100); const desde = Date.now();
    await bien('POST', `tramites/${t.id}/reenviar`, T());
    cierto(await enlaceDe(f[0].correo, desde) !== enlace, 'Reutilizó el enlace');
    await bien('POST', `tramites/${t.id}/cancelar`, T());
    cierto((await pedir('GET', 'firma', { enlace: await enlaceDe(f[0].correo, desde) })).s >= 400, 'El enlace cancelado sigue vivo');
  });
  await caso('RNF-02/06 Accesos ajenos negados y registrados', async () => {
    const otra = await crearCuenta('Eva');
    const no = (metodo, ruta, t = otra.token) => mal(403, 'ACCESO_DENEGADO', metodo, ruta, { token: t });
    await no('GET', 'tramites/' + p12.id); await no('POST', `tramites/${p12.id}/cancelar`); await no('GET', 'tramites/supervision');
    await no('GET', 'documentos/' + p12.doc); await no('GET', `documentos/${p12.doc}/contenido`);
    await no('GET', 'cuentas'); await no('GET', `documentos/${p12.doc}/contenido`, admin.token);
    await mal(404, 'ENLACE_INVALIDO', 'GET', 'firma', { token: otra.token }); // tener sesión no permite firmar
    await espera(500);
    const contar = (base, tabla, campo) => Number(sql(base, `SELECT count(*) FROM ${tabla} WHERE ${campo}='${otra.correo}'` + (base === 'auth' ? " AND accion='ACCESO_DENEGADO'" : '')));
    igual([contar('tramites', 'acceso_denegado', 'usuario'), contar('documentos', 'acceso_denegado', 'usuario'), contar('auth', 'evento_cuenta', 'actor')].join(), '3,2,1', 'intentos registrados');
  });
  await caso('RF-25 Supervisión del administrador sin acceso al contenido', async () => {
    const s = await bien('GET', 'tramites/supervision', { token: admin.token });
    cierto(s.tramites.some((x) => x.id === p12.id), 'No lista el trámite');
    cierto(s.resumen.CONCLUIDO > 0 && s.resumen.BORRADOR > 0, 'Faltan totales por estado');
    cierto((await bien('GET', 'cuentas/resumen', { token: admin.token })).activas > 0, 'Faltan totales de cuentas');
    cierto((await pedir('GET', `documentos/${p12.doc}/contenido`, { token: admin.token })).s >= 400, 'El administrador pudo leer el documento');
    await mal(403, null, 'GET', 'tramites/supervision', T());
  });
  await caso('RF-11/12/24 Parámetros, recordatorio y vencimiento del enlace', async () => {
    const a = { token: admin.token }, antes = await bien('GET', 'parametros', a);
    cierto((await pedir('PUT', 'parametros', { ...a, json: { vigenciaMinutos: 0, maxFirmantes: 9, maxMb: 50 } })).s === 400, 'Aceptó parámetros fuera de rango');
    await mal(403, null, 'PUT', 'parametros', { ...T(), json: {} });
    const previo = await tramite('P12', [persona('Previo')]), vence = (await ver(previo.id)).enlace.venceEn;
    await bien('PUT', 'parametros', { ...a, json: { vigenciaMinutos: 2, maxFirmantes: 5, maxMb: 20 } });
    try {
      igual((await ver(previo.id)).enlace.venceEn, vence, 'vencimiento del enlace ya emitido');
      const f = [persona('Tarde')], t = await tramite('P12', f), enlace = await enlaceDe(f[0].correo, t.desde);
      await hasta(async () => (await ver(t.id)).bitacora.some((x) => x.accion === 'RECORDATORIO'), 'recordatorio', 90000);
      await hasta(async () => (await ver(t.id)).estado === 'VENCIDO', 'vencimiento', 90000);
      await mal(410, 'ENLACE_VENCIDO', 'GET', 'firma', { enlace });
      await correo(ana.correo, /venci/i, t.desde);
    } finally { await bien('PUT', 'parametros', { ...a, json: { vigenciaMinutos: antes.vigenciaMinutos, maxFirmantes: antes.maxFirmantes, maxMb: antes.maxMb } }); }
  });
  await caso('RNF-08 Veinte operaciones con 20 MB en 30 segundos o menos', async () => {
    const grande = await subir(await pdfDe(20 * 1048576)), m1 = await subir(await pdfDe(10 * 1048576 - 20000)), m2 = await subir(await pdfDe(10 * 1048576 - 20000));
    let peor = 0;
    for (let i = 0; i < 20; i++) {
      const [ruta, json] = [['unir', { ids: [m1.id, m2.id] }], ['extraer', { id: grande.id, rango: '1-9' }], ['comprimir', { id: grande.id, nivel: ['baja', 'media', 'alta'][i % 3] }]][i % 3];
      const t = Date.now(); await bien('POST', 'documentos/herramientas/' + ruta, { ...T(), json }); peor = Math.max(peor, Date.now() - t);
    }
    console.log('      operación más lenta: ' + peor + ' ms'); cierto(peor <= 30000, 'Tardó ' + peor + ' ms');
  });
  await caso('RNF-09 Cinco usuarios a la vez: menos de 3 segundos', async () => {
    const f = [persona('Veloz')], t = await tramite('P12', f), enlace = await enlaceDe(f[0].correo);
    let peor = 0;
    const medir = async (ruta, o) => { const i = Date.now(); await bien('GET', ruta, o); peor = Math.max(peor, Date.now() - i); };
    await Promise.all([1, 2, 3, 4, 5].map(async () => { for (let i = 0; i < 4; i++) { await medir('tramites', T()); await medir('tramites/' + t.id, T()); await medir('firma', { enlace }); await medir('firma/documento', { enlace }); } }));
    console.log('      respuesta más lenta: ' + peor + ' ms'); cierto(peor < 3000, 'Tardó ' + peor + ' ms');
  });
  await caso('RNF-12 Correo caído: tres intentos, fallo registrado y reenvío al volver', async () => {
    const f = [persona('Caido')]; let t;
    docker('stop', 'mailpit');
    try {
      const c = { nombres: 'Caída', apellidos: 'De Prueba', cedula: cedula(), correo: `caida.${marca}@prueba.ec`, clave: CLAVE };
      await bien('POST', 'auth/registro', { json: c });
      t = await tramite('P12', f);
      const correoT = await hasta(async () => (await ver(t.id)).correos.find((x) => x.estado === 'FALLIDO'), 'fallo del correo de turno', 120000);
      igual(correoT.intentos, 3, 'intentos');
      cierto((await ver(t.id)).bitacora.some((x) => x.accion === 'CORREO_FALLIDO'), 'El fallo no está en la bitácora');
      await hasta(() => sql('auth', `SELECT count(*) FROM evento_cuenta WHERE actor='${c.correo}' AND accion='CORREO_FALLIDO' AND detalle LIKE '%3 intentos%'`) === '1', 'fallo del código', 120000);
      igual(sql('tramites', "SELECT count(*) FROM correo WHERE estado='FALLIDO' AND html IS NOT NULL"), '0', 'correos fallidos que conservan el enlace');
    } finally { docker('start', 'mailpit'); }
    await espera(4000);
    await bien('POST', `tramites/${t.id}/reenviar`, T());
    cierto(await enlaceDe(f[0].correo), 'No llegó el enlace al reenviar');
  });
}

const ok = resultados.filter((r) => r[1] === 'PASA').length;
console.log(`\n${ok} de ${resultados.length} casos pasan`);
writeFileSync(new URL('resultados.md', import.meta.url), `# Resultados de las pruebas de extremo a extremo\n\nEjecución: ${new Date().toLocaleString('es-EC')}${soloCuentas ? ' (solo cuentas)' : ''}. ${ok} de ${resultados.length} casos pasan.\n\n| Caso | Resultado | Tiempo (ms) | Detalle |\n|---|---|---|---|\n` + resultados.map((r) => `| ${r[0]} | ${r[1]} | ${r[3]} | ${r[2].replace(/\|/g, '/')} |`).join('\n') + '\n');
process.exit(ok === resultados.length ? 0 : 1);
