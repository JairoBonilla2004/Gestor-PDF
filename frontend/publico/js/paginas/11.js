/* El token llega después de # y se quita de la barra de direcciones */
if (location.hash.length > 1) {
  sessionStorage.setItem('enlace', location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
}
const enlace = sessionStorage.getItem('enlace');

function salir(x) {
  sessionStorage.setItem('enlaceError', JSON.stringify(x.datos || { mensaje: x.message }));
  location.replace('13-enlace-vencido.html');
}

(async function () {
  let t;
  try { t = await api('GET', 'firma', null, { enlace: enlace || 'x' }); } catch (x) { return salir(x); }
  $('vence').textContent = 'Enlace temporal · vence en ' + restante(t.venceEn);
  $('turno').textContent = 'Su turno: ' + t.orden + ' de ' + t.firmantes.length;
  $('nombre').textContent = t.documentoNombre;
  $('solicitante').textContent = t.solicitante;
  $('datos').innerHTML = filaDato('Trámite', t.titulo) + filaDato('Enviado por', t.solicitante) + filaDato('Fecha de envío', fecha(t.iniciadoEn)) + filaDato('Su firma', TIPOS[t.tipo]);
  $('orden').innerHTML = t.firmantes.map(function (f) {
    const hecho = f.estado === 'FIRMADO', mio = f.orden === t.orden;
    return '<li class="' + (hecho ? 'done' : mio ? 'turn' : '') + '"><span class="dot">' + (hecho ? '&#10003;' : f.orden) + '</span><div class="who">' + esc(f.nombre) + (mio ? ' (usted)' : '') + '</div><div class="when">' + (hecho ? 'Firmó el ' + fecha(f.actualizadoEn) : mio ? 'Turno activo' : 'Pendiente') + '</div></li>';
  }).join('');
  try {
    const res = await api('GET', 'firma/documento', null, { enlace: enlace, archivo: true });
    await mostrarPdf($('pdf'), await res.arrayBuffer(), $('paginas'));
  } catch (x) {
    $('pdf').textContent = 'No se pudo mostrar el documento: ' + x.message;
    $('aceptar').classList.add('hidden');
  }
})();

$('confirmar-rechazo').addEventListener('click', function () {
  conBoton($('confirmar-rechazo'), null, async function () {
    const r = await api('POST', 'firma/rechazar', { motivo: $('motivo').value }, { enlace: enlace });
    sessionStorage.removeItem('enlace');
    cerrarModal('modal-rechazo');
    document.querySelector('main').innerHTML = '<section class="card mensaje"><h1>Rechazo registrado</h1><p class="muted">El trámite se detuvo y se avisó a ' + esc(r.solicitante) + '. Ya puede cerrar esta página.</p></section>';
  });
});
