const previo = JSON.parse(sessionStorage.getItem('previo') || 'null');
if (!previo) location.replace('01-inicio-sesion.html');
else $('correo-admin').textContent = previo.correo;
vincularArchivo('archivo', 'archivo-info', 'p12');
function errorCert(t) { $('err-txt').textContent = t; $('err-cert').classList.toggle('hidden', !t); }
$('validar').addEventListener('click', function () {
  errorCert('');
  const f = $('archivo').files[0];
  if (!f) return errorCert('Seleccione su archivo .p12.');
  conBoton($('validar'), null, async function () {
    try {
      const p12 = await abrirP12(f, $('clave-cert').value);
      const r = await api('POST', 'auth/certificado', { tokenPrevio: previo.token, certificado: p12.certificados[0], firma: p12.firmarTexto('integrasign-acceso:' + previo.token) });
      $('archivo').value = '';
      sessionStorage.removeItem('previo');
      Sesion.guardar(r);
      if (r.cuenta.debeCambiarClave) { $('validar').classList.add('hidden'); $('cambio').classList.remove('hidden'); $('actual').focus(); } else entrar();
    } catch (x) { errorCert(x.message); } finally { $('clave-cert').value = ''; }
  });
});
$('cambio').addEventListener('submit', function (e) {
  e.preventDefault(); errorCert('');
  conBoton(e.submitter, null, async function () {
    try { Sesion.guardar(await api('POST', 'cuentas/yo/clave', { actual: $('actual').value, nueva: $('nueva').value })); entrar(); }
    catch (x) { errorCert(x.message); $('err-cert').scrollIntoView({ block: 'center' }); }
  });
});
function entrar() { $('estado').classList.remove('hidden'); setTimeout(function () { location.href = '14-panel-administrador.html'; }, 700); }
