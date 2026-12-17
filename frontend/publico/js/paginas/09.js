const id = new URLSearchParams(location.search).get('id');
let t;

function mostrar(clase, icono, html) {
  $('resultado').className = 'alert ' + clase;
  $('resultado').innerHTML = ico(icono) + '<span>' + html + '</span>';
}

async function cargarCopias() {
  const c = await api('GET', 'documentos/' + t.documentoId + '/derivadas');
  $('copias').innerHTML = c.map(function (d) {
    return '<button class="btn btn-secondary btn-block btn-sm" type="button" style="white-space:normal;overflow-wrap:anywhere" data-bajar="' + d.id + '">' + esc(d.nombre) + (d.protegido ? ' (con contraseña)' : '') + ' · ' + tamano(d.tamano) + '</button>';
  }).join('') || 'Ninguna';
}

(async function () {
  try {
    t = await api('GET', 'tramites/' + encodeURIComponent(id));
    if (t.estado !== 'CONCLUIDO') { location.replace('07-estado-tramite.html?id=' + t.id); return; }
    $('subtitulo').textContent = t.titulo + ' · todas las firmas se completaron el ' + fecha(t.concluidoEn);
    $('firmas').innerHTML = t.firmantes.map(function (f) { return filaDato(f.nombre, fecha(f.actualizadoEn)); }).join('') + filaDato('Tipo de firma', TIPOS[t.tipo]);
    const d = await api('GET', 'documentos/' + t.documentoId);
    $('nombre').textContent = d.nombre.replace(/\.pdf$/i, '') + '_firmado.pdf';
    $('info').textContent = 'PDF · ' + d.paginas + ' páginas · ' + tamano(d.tamano);
    await cargarCopias();
    await mostrarPdf($('pdf'), await bytesDocumento(t.documentoId), $('paginas'));
  } catch (x) {
    mostrar('bad', 'alerta', esc(x.message));
    $('descargar').disabled = true;
  }
})();

async function verificar(archivo) {
  const r = await api('POST', 'documentos/' + t.documentoId + '/verificar', archivo ? formulario({ archivo: archivo }) : new FormData());
  const firmas = (r.firmas ? r.firmas.firmas : []).map(function (f) { return '<br>' + (f.valida ? '✓' : '✗') + ' ' + esc(f.titular); }).join('');
  if (r.valido) {
    mostrar('ok', 'check', 'El documento no ha cambiado desde que se firmó. La huella coincide.' +
      (firmas ? '<br><strong>Firmas electrónicas válidas:</strong>' + firmas : '<br>Las firmas manuscritas son una representación visual sin garantía de autenticidad.'));
  } else {
    mostrar('bad', 'alerta', '<strong>Alerta:</strong> el archivo no coincide con el documento registrado al concluir el trámite. No lo use como válido.' + firmas);
  }
}

$('descargar').addEventListener('click', function () { conBoton($('descargar'), null, function () { return descargar(t.documentoId); }); });
$('btn-verificar').addEventListener('click', function () { conBoton($('btn-verificar'), null, function () { return verificar(); }); });
$('otro').addEventListener('change', async function (e) {
  const f = e.target.files[0];
  if (!f) return;
  try { await verificar(f); } catch (x) { aviso(x.message); }
  e.target.value = '';
});
$('operacion').addEventListener('change', function (e) {
  document.querySelectorAll('[data-op]').forEach(function (d) { d.classList.toggle('hidden', d.dataset.op !== e.target.value); });
});
$('generar').addEventListener('click', function () {
  conBoton($('generar'), null, async function () {
    const op = $('operacion').value, b = { operacion: op };
    if (op === 'comprimir') b.nivel = $('nivel').value;
    if (op === 'proteger') b.clave = $('clave').value;
    if (op === 'anexar') {
      if (!$('anexo').files[0]) throw new Error('Elija el archivo a anexar');
      b.anexoId = (await subirDocumento($('anexo').files[0])).id;
    }
    const r = await api('POST', 'documentos/' + t.documentoId + '/derivada', b);
    $('clave').value = '';
    cerrarModal('modal-copia');
    mostrar('info', 'info', 'Se generó <strong>' + esc(r.nombre) + '</strong>. No reemplaza al documento firmado original.');
    await cargarCopias();
  });
});
$('copias').addEventListener('click', function (e) {
  const b = e.target.closest('[data-bajar]');
  if (b) conBoton(b, null, function () { return descargar(b.dataset.bajar); });
});
