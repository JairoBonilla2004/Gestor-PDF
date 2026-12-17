let maximo = 5, docId = new URLSearchParams(location.search).get('doc'), tramiteId = null, preparado = null, listo = null;
const lista = $('lista'), yo = Sesion.cuenta() || {};
function fila(nombre, correo, propia) {
  const li = document.createElement('li');
  li.className = 'signer';
  if (propia) li.dataset.yo = '1';
  const b = function (titulo, atributo, icono) { return '<button class="icon-btn" type="button" title="' + titulo + '" aria-label="' + titulo + '" ' + atributo + '>' + ico(icono) + '</button>'; };
  li.innerHTML = '<span class="ord"></span><input class="input" aria-label="Nombre" placeholder="Nombre y apellido" maxlength="120" value="' + esc(nombre) + '"><input class="input" type="email" aria-label="Correo" placeholder="correo@ejemplo.com" maxlength="160" value="' + esc(correo) + '"' + (propia ? ' readonly' : '') + '><span class="acciones">' +
    b('Subir', 'data-mover="-1"', 'arriba') + b('Bajar', 'data-mover="1"', 'abajo') + b('Quitar', 'data-quitar', 'basura') + '</span>';
  lista.append(li); numerar();
}
function numerar() {
  const f = lista.children;
  Array.from(f).forEach(function (x, i) { x.querySelector('.ord').textContent = i + 1; });
  $('contador').textContent = f.length + ' de ' + maximo + ' firmantes';
  $('agregar').disabled = f.length >= maximo;
  $('yo').checked = !!lista.querySelector('[data-yo]');
}
lista.addEventListener('click', function (e) {
  const b = e.target.closest('button'); if (!b) return;
  const x = b.closest('.signer');
  if (b.hasAttribute('data-quitar')) x.remove();
  else if (b.dataset.mover === '-1' && x.previousElementSibling) x.previousElementSibling.before(x);
  else if (b.dataset.mover === '1' && x.nextElementSibling) x.nextElementSibling.after(x);
  numerar();
});
$('agregar').addEventListener('click', function () { fila('', ''); });
$('yo').addEventListener('change', function () {
  const mia = lista.querySelector('[data-yo]');
  if (mia) mia.remove();
  else if (lista.children.length < maximo) fila(yo.nombres + ' ' + yo.apellidos, yo.correo, true);
  else aviso('Ya llegó al máximo de firmantes.');
  numerar();
});
fila('', '');
api('GET', 'parametros').then(function (p) {
  maximo = p.maxFirmantes; numerar();
  $('limite').textContent = 'Solo archivos PDF de hasta ' + p.maxMb + ' MB.';
  $('vigencia').textContent = duracion(p.vigenciaMinutos);
}).catch(function () {});

function mostrarDoc(d) {
  docId = d.id; preparado = null;
  $('doc-cargado').innerHTML = '<div class="file-ok"><div class="tipo">PDF</div><div class="meta"><strong>' + esc(d.nombre) + '</strong><small>' + tamano(d.tamano) + ' · ' + d.paginas + (d.paginas === 1 ? ' página' : ' páginas') + '</small></div>' + ico('check') + '</div>';
  $('doc-cargado').classList.remove('hidden');
  if (!$('titulo').value) $('titulo').value = d.nombre.replace(/\.pdf$/i, '').replace(/_+/g, ' ').slice(0, 150);
}
/* Continúa un borrador guardado al ver el resumen */
const borrador = new URLSearchParams(location.search).get('tramite');
if (borrador) api('GET', 'tramites/' + encodeURIComponent(borrador)).then(async function (t) {
  if (t.estado !== 'BORRADOR') { location.replace('07-estado-tramite.html?id=' + t.id); return; }
  tramiteId = t.id;
  $('titulo').value = t.titulo;
  document.querySelector('input[name=tipo][value=' + (t.tipo === 'P12' ? 'electrónica' : 'manuscrita') + ']').checked = true;
  lista.innerHTML = '';
  t.firmantes.forEach(function (f) { fila(f.nombre, f.correo, f.correo === yo.correo); });
  mostrarDoc(await api('GET', 'documentos/' + t.documentoId));
}).catch(function (x) { fallo(x.message); });
if (docId) api('GET', 'documentos/' + encodeURIComponent(docId)).then(mostrarDoc).catch(function (x) { docId = null; aviso(x.message); });
function fallo(t) { $('error').innerHTML = ico('alerta') + '<span>' + esc(t) + '</span>'; $('error').classList.remove('hidden'); }
$('doc').addEventListener('change', async function (e) {
  const f = e.target.files[0]; if (!f) return;
  docId = null; $('error').classList.add('hidden');
  $('doc-cargado').classList.remove('hidden'); $('doc-cargado').textContent = 'Revisando el documento…';
  try { mostrarDoc(await subirDocumento(f)); } catch (x) { $('doc-cargado').classList.add('hidden'); e.target.value = ''; fallo(x.message); }
});

const solo = function () { return document.querySelector('input[name=modo]:checked').value === 'solo'; };
document.querySelectorAll('input[name=modo]').forEach(function (r) {
  r.addEventListener('change', function () {
    $('bloque-firma').classList.toggle('hidden', solo()); $('aviso-solo').classList.toggle('hidden', !solo());
    $('iniciar').textContent = solo() ? 'Ir a Herramientas PDF' : 'Revisar resumen';
  });
});
$('anexos').addEventListener('change', function (e) {
  preparado = null;
  $('anexos-info').textContent = Array.from(e.target.files).map(function (f) { return f.name; }).join(', ');
});
[['chk-comprimir', 'nivel'], ['chk-extraer', 'rango']].forEach(function (p) {
  $(p[0]).addEventListener('change', function (e) { $(p[1]).disabled = !e.target.checked; preparado = null; });
  $(p[1]).addEventListener('change', function () { preparado = null; });
});
document.querySelectorAll('input[name=tipo]').forEach(function (r) {
  r.addEventListener('change', function () { $('tipos').classList.remove('invalido'); $('err-tipo').classList.remove('show'); });
});

/* Extraer, unir y comprimir, en ese orden y siempre antes de iniciar */
async function preparar() {
  if (preparado) return preparado;
  let id = docId;
  if ($('chk-extraer').checked) id = (await api('POST', 'documentos/herramientas/extraer', { id: id, rango: $('rango').value })).id;
  const ids = [id];
  for (const f of $('anexos').files) ids.push((await subirDocumento(f)).id);
  if (ids.length > 1) id = (await api('POST', 'documentos/herramientas/unir', { ids: ids })).id;
  if ($('chk-comprimir').checked) id = (await api('POST', 'documentos/herramientas/comprimir', { id: id, nivel: $('nivel').value })).id;
  return (preparado = id);
}
$('iniciar').addEventListener('click', function () {
  if (solo()) { location.href = '08-herramientas-pdf.html' + (docId ? '?doc=' + docId : ''); return; }
  const tipo = document.querySelector('input[name=tipo]:checked');
  $('tipos').classList.toggle('invalido', !tipo); $('err-tipo').classList.toggle('show', !tipo);
  if (!tipo) { $('bloque-tipo').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  conBoton($('iniciar'), $('error'), async function () {
    if (!docId) throw new Error('Cargue el documento PDF');
    const firmantes = Array.from(lista.children).map(function (x) { const i = x.querySelectorAll('input'); return { nombre: i[0].value, correo: i[1].value }; });
    const cuerpo = { titulo: $('titulo').value, documentoId: docId, tipo: tipo.value === 'manuscrita' ? 'MANUSCRITA' : 'P12', firmantes: firmantes };
    cuerpo.documentoId = await preparar();
    const t = await api(tramiteId ? 'PUT' : 'POST', 'tramites' + (tramiteId ? '/' + tramiteId : ''), cuerpo);
    tramiteId = t.id;
    const d = await api('GET', 'documentos/' + t.documentoId);
    const ajustes = [$('chk-extraer').checked && 'páginas ' + $('rango').value, $('anexos').files.length && $('anexos').files.length + ' anexo(s)', $('chk-comprimir').checked && 'comprimido'].filter(Boolean).join(', ');
    $('r-datos').innerHTML = filaDato('Trámite', t.titulo) + filaDato('Documento', d.nombre) + filaDato('Tamaño', tamano(d.tamano) + ' · ' + d.paginas + (d.paginas === 1 ? ' página' : ' páginas')) +
      (ajustes ? filaDato('Preparación', ajustes) : '') + filaDato('Tipo de firma', TIPOS[t.tipo]) + filaDato('Cada enlace vence a las', $('vigencia').textContent);
    $('r-firmantes').innerHTML = t.firmantes.map(function (f) { return '<li><strong>' + esc(f.nombre) + '</strong> <span class="muted">' + esc(f.correo) + '</span></li>'; }).join('');
    $('error-resumen').classList.add('hidden');
    listo = t;
    abrirModal('resumen');
  });
});
$('r-ver').addEventListener('click', function () { conBoton($('r-ver'), $('error-resumen'), function () { return descargar(listo.documentoId); }); });
$('confirmar').addEventListener('click', function () {
  conBoton($('confirmar'), $('error-resumen'), async function () {
    await api('POST', 'tramites/' + listo.id + '/iniciar');
    $('tipo-elegido').textContent = TIPOS[listo.tipo].toLowerCase();
    $('primero').textContent = listo.firmantes[0].correo;
    $('ver-estado').href = '07-estado-tramite.html?id=' + listo.id;
    cerrarModal('resumen'); abrirModal('confirmacion');
  });
});
