const correo = sessionStorage.getItem('correoRegistro');
if (!correo) location.replace('01-inicio-sesion.html');
$('destino').textContent = correo;
activarCodigo('#otp');
const casillas = Array.from(document.querySelectorAll('#otp input'));
casillas.forEach(function (c, i) { c.setAttribute('aria-label', 'Dígito ' + (i + 1)); });
casillas[0].addEventListener('paste', function (e) {
  const n = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
  if (n.length === 6) { e.preventDefault(); casillas.forEach(function (c, i) { c.value = n[i]; }); $('verificar').focus(); }
});
$('verificar').addEventListener('click', function () {
  conBoton($('verificar'), $('error'), async function () {
    await api('POST', 'auth/verificar', { correo: correo, codigo: casillas.map(function (c) { return c.value; }).join('') });
    $('vista-codigo').classList.add('hidden'); $('vista-ok').classList.remove('hidden');
  });
});
let seg = 45;
function contar() { $('cuenta').textContent = seg > 0 ? '(disponible en 0:' + String(seg).padStart(2, '0') + ')' : ''; if (seg > 0) seg--; }
contar(); setInterval(contar, 1000);
$('reenviar').addEventListener('click', async function (e) {
  e.preventDefault();
  if (seg > 0) return aviso('Espere unos segundos antes de pedir otro código.');
  try { await api('POST', 'auth/reenviar', { correo: correo }); seg = 45; aviso('Se envió un nuevo código a su correo.'); } catch (x) { aviso(x.message); }
});
