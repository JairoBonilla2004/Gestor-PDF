const enlace = sessionStorage.getItem('enlace');
let tipo, fotoLista = false;

function salir(x) {
  sessionStorage.setItem('enlaceError', JSON.stringify(x.datos || { mensaje: x.message }));
  location.replace('13-enlace-vencido.html');
}
vincularArchivo('p12', 'p12-info', 'p12');

(async function () {
  let t;
  try { t = await api('GET', 'firma', null, { enlace: enlace || 'x' }); } catch (x) { return salir(x); }
  tipo = t.tipo;
  $('vence').textContent = 'Enlace temporal · vence en ' + restante(t.venceEn);
  $('nombre').textContent = t.documentoNombre;
  $('tipo-badge').textContent = TIPOS[tipo];
  $(tipo === 'P12' ? 'm-p12' : 'm-man').classList.add('active');
  revisarListo();
  try {
    const res = await api('GET', 'firma/documento', null, { enlace: enlace, archivo: true });
    await mostrarPdf($('pdf'), await res.arrayBuffer(), $('paginas'));
    $('pdf').scrollTop = $('pdf').scrollHeight;
  } catch (x) { aviso(x.message); }
})();

/* El botón se activa solo cuando está todo listo, y mientras tanto indica qué falta */
function revisarListo() {
  const falta = [];
  if (tipo === 'P12') {
    if (!$('p12').files.length) falta.push('elegir su certificado');
    if (!$('clave').value) falta.push('escribir la clave');
    if (!$('declara').checked) falta.push('declarar que no ha sido revocado');
  } else if (!fotoLista) falta.push('subir la foto de su firma');
  if (!$('acepta').checked) falta.push('confirmar que revisó el documento');
  $('firmar').disabled = !tipo || falta.length > 0;
  $('falta').textContent = tipo && falta.length ? 'Para firmar le falta: ' + falta.join(', ') + '.' : '';
}
['p12', 'declara', 'acepta'].forEach(function (i) { $(i).addEventListener('change', revisarListo); });
$('clave').addEventListener('input', revisarListo);

$('foto').addEventListener('change', async function (e) {
  const f = e.target.files[0];
  if (!f) return;
  fotoLista = false;
  revisarListo();
  $('error').classList.add('hidden');
  aviso('Limpiando la firma…');
  try {
    const r = await api('POST', 'firma/vista-previa', formulario({ archivo: f }), { enlace: enlace });
    $('img-foto').src = URL.createObjectURL(f);
    $('img-limpia').src = 'data:image/png;base64,' + r.png;
    $('compara').classList.remove('hidden');
    fotoLista = true;
    revisarListo();
  } catch (x) {
    if (x.estado === 410) return salir(x);
    $('compara').classList.add('hidden');
    e.target.value = '';
    $('error').innerHTML = ico('alerta') + '<span>' + esc(x.message) + '</span>';
    $('error').classList.remove('hidden');
  }
});

$('firmar').addEventListener('click', function () {
  conBoton($('firmar'), $('error'), async function () {
    const archivo = $(tipo === 'P12' ? 'p12' : 'foto').files[0];
    if (!archivo) throw new Error(tipo === 'P12' ? 'Suba su certificado .p12' : 'Suba la foto de su firma');
    if (tipo === 'P12' && !$('clave').value) throw new Error('Escriba la clave de su certificado');
    if (tipo === 'MANUSCRITA' && !fotoLista) throw new Error('Espere a ver la vista previa de su firma');
    if (tipo === 'P12' && !$('declara').checked) throw new Error('Debe marcar la declaración de que su certificado no ha sido revocado');
    if (!$('acepta').checked) throw new Error('Confirme que revisó el documento y acepta firmarlo');
    try {
      let datos;
      if (tipo === 'P12') {
        const p12 = await abrirP12(archivo, $('clave').value);
        const previo = await api('POST', 'firma/preparar', { certificados: p12.certificados }, { enlace: enlace });
        datos = { certificados: p12.certificados, firma: p12.firmar(previo.resumen), fecha: previo.fecha, declaraNoRevocado: true, acepta: true };
      } else datos = formulario({ archivo: archivo, acepta: true });
      const r = await api('POST', 'firma/firmar', datos, { enlace: enlace });
      sessionStorage.removeItem('enlace');
      $('p12').value = '';
      $('final').textContent = 'Su firma quedó registrada y el enlace ya no se puede volver a usar. ' +
        (r.siguiente ? 'Se avisó a ' + r.siguiente + ', que es la siguiente persona en firmar.' : 'Era la última firma: el trámite concluyó y se avisó a ' + r.solicitante + '.');
      abrirModal('listo');
    } catch (x) {
      if (x.estado === 410) return salir(x);
      throw x;
    } finally { $('clave').value = ''; }
  }).then(revisarListo);
});
