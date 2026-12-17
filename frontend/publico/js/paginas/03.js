$('form-registro').addEventListener('submit', function (e) {
  e.preventDefault();
  conBoton(e.submitter, $('error'), async function () {
    if ($('clave').value !== $('clave2').value) throw new Error('Las contraseñas no coinciden');
    await api('POST', 'auth/registro', { nombres: $('nombres').value, apellidos: $('apellidos').value, cedula: $('cedula').value, correo: $('correo').value, clave: $('clave').value });
    sessionStorage.setItem('correoRegistro', $('correo').value);
    location.href = '04-verificar-correo.html';
  });
});
