function enviar(id, fn) {
  $(id).addEventListener('submit', function (e) { e.preventDefault(); conBoton(e.submitter, $('error'), fn); });
}
enviar('f-correo', async function () {
  await api('POST', 'cuentas/yo/correo', { correo: $('nuevo').value });
  $('f-codigo').classList.remove('hidden');
  $('codigo').focus();
  aviso('Enviamos un código a la nueva dirección.');
});
enviar('f-codigo', async function () {
  Sesion.guardar(await api('POST', 'cuentas/yo/correo/confirmar', { codigo: $('codigo').value }));
  $('f-codigo').classList.add('hidden');
  $('f-codigo').reset();
  $('f-correo').reset();
  armarEstructura();
  aviso('Su correo fue actualizado.');
});
enviar('f-clave', async function () {
  Sesion.guardar(await api('POST', 'cuentas/yo/clave', { actual: $('actual').value, nueva: $('nueva').value }));
  $('f-clave').reset();
  aviso('Su contraseña fue actualizada.');
});
