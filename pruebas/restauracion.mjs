/* RNF-18: respalda la copia de pruebas, restaura en un sistema vacío (proyecto integrasign-restauracion)
   y comprueba que todo vuelva: cuentas, trámites y archivos con su huella. No toca la instalación normal.
   Necesita la copia de pruebas encendida; al terminar, el sistema restaurado queda detenido. */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const docker = (proyecto, ...a) => execFileSync('docker', ['compose', '-p', 'integrasign-' + proyecto, '-f', 'docker-compose.yml', '-f', 'pruebas/docker-compose.pruebas.yml', ...a],
  { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
const TABLAS = { auth: ['cuenta', 'evento_cuenta'], tramites: ['tramite', 'firmante', 'bitacora', 'enlace'], documentos: ['documento', 'documento_version'] };
const sql = (p, base, q) => docker(p, 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', base + '_db', '-tAc', q).trim();
/* Huella de todas las filas de cada tabla */
const foto = (p) => Object.entries(TABLAS).flatMap(([b, ts]) => ts.map((t) => `${t}: ${sql(p, b, `SELECT count(*) || ' filas, ' || md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) FROM ${t} x`)}`));

docker('pruebas', 'stop', 'kong', 'auth-service', 'tramites-service', 'documentos-service');
const antes = foto('pruebas');
const carpeta = /respaldos\/(\S+)/.exec(docker('pruebas', 'exec', '-T', 'mantenimiento', 'sh', '/mantenimiento.sh', 'respaldar'))[1];
console.log('Respaldo: ' + carpeta);
docker('pruebas', 'stop');

docker('restauracion', 'up', '-d', '--wait', 'postgres');
console.log(docker('restauracion', 'run', '--rm', '--no-deps', '-T', 'mantenimiento', 'sh', '/mantenimiento.sh', 'restaurar', carpeta).trim().split('\n').pop());
const despues = foto('restauracion');
let fallos = antes.filter((x, i) => x !== despues[i]).length;
antes.forEach((x, i) => console.log((x === despues[i] ? 'IGUAL     ' : 'DISTINTO  ') + x.split(',')[0]));

const versiones = sql('restauracion', 'documentos', 'SELECT clave, sha256 FROM documento_version ORDER BY clave').split('\n').map((l) => l.split('|'));
const huellas = new Map(docker('restauracion', 'run', '--rm', '--no-deps', '-T', 'mantenimiento', 'sh', '-c', 'cd /almacen && find . -type f -exec sha256sum {} +').trim().split('\n').map((l) => { const [h, r] = l.split(/\s+\*?\.\//); return [r.trim(), h]; }));
const malos = versiones.filter(([c, h]) => huellas.get(c) !== h);
console.log(`Archivos: ${versiones.length - malos.length} de ${versiones.length} coinciden con su huella registrada`);
malos.forEach(([c]) => console.log('  distinto: ' + c));
/* e2e.mjs altera a propósito un archivo por ejecución para probar RF-22: debe volver tal como estaba en el respaldo */
if (process.argv[2] !== undefined) fallos += malos.length !== Number(process.argv[2]);

docker('restauracion', 'up', '-d');
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; process.removeAllListeners('warning');
let codigo = 0;
for (let i = 0; i < 60 && codigo !== 200; i++) { await new Promise((r) => setTimeout(r, 2000)); codigo = await fetch('https://localhost:8443/api/auth/salud').then((r) => r.status, () => 0); }
console.log('Sistema restaurado en marcha: ' + (codigo === 200 ? 'sí' : 'no')); fallos += codigo !== 200;
docker('restauracion', 'stop');
console.log(fallos ? `FALLA: ${fallos} diferencias` : 'PASA: la restauración es completa');
process.exit(fallos ? 1 : 0);
