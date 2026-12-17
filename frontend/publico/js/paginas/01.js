$('form-login').addEventListener('submit', function (e) {
  e.preventDefault();
  conBoton(e.submitter, $('error'), async function () {
    sessionStorage.clear();
    try {
      const r = await api('POST', 'auth/login', { correo: $('correo').value, clave: $('clave').value });
      if (r.requiere === 'CERTIFICADO') {
        sessionStorage.setItem('previo', JSON.stringify({ token: r.tokenPrevio, correo: r.correo }));
        location.href = '02-verificacion-administrador.html';
      } else { Sesion.guardar(r); location.href = '05-mis-tramites.html'; }
    } catch (x) {
      if (x.codigo !== 'CORREO_SIN_VERIFICAR') throw x;
      sessionStorage.setItem('correoRegistro', $('correo').value);
      location.href = '04-verificar-correo.html';
    }
  });
});
