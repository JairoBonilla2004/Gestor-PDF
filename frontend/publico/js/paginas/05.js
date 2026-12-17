let lista = [];
const ACCION = { BORRADOR: 'Continuar', EN_CURSO: 'Ver estado', CONCLUIDO: 'Ver documento', RECHAZADO: 'Ver motivo' };
function pintar() {
  const q = $('buscar').value.toLowerCase(), e = $('filtro').value;
  const filas = lista.filter(function (t) { return (!e || t.estado === e) && (t.titulo + t.documentoNombre).toLowerCase().includes(q); });
  $('filas').innerHTML = filas.map(function (t) {
    const hechas = t.firmantes.filter(function (f) { return f.estado === 'FIRMADO'; }).length;
    return '<tr><td class="doc">' + esc(t.titulo) + '<small>' + esc(t.documentoNombre) + '</small></td><td><div class="avatars">' +
      t.firmantes.map(function (f) { return '<span class="av ' + (f.estado === 'FIRMADO' ? 'done' : f.estado === 'RECHAZADO' ? 'bad' : '') + '" title="' + esc(f.nombre) + '">' + esc(iniciales(f.nombre)) + '</span>'; }).join('') +
      '</div></td><td><div class="progress"><span style="width:' + Math.round(hechas / t.firmantes.length * 100) + '%"></span></div><span class="small muted">' + hechas + ' de ' + t.firmantes.length + '</span></td><td>' +
      etiqueta(t.estado) + '</td><td class="small">' + fecha(t.actualizadoEn) + '</td><td class="right"><a class="btn btn-secondary btn-sm" href="' +
      (t.estado === 'BORRADOR' ? '06-nuevo-tramite.html?tramite=' : t.estado === 'CONCLUIDO' ? '09-documento-final.html?id=' : '07-estado-tramite.html?id=') + t.id + '">' + (ACCION[t.estado] || 'Ver detalle') + '</a></td></tr>';
  }).join('') || '<tr><td colspan="6" class="muted">' + (lista.length ? 'Ningún trámite coincide.' : 'Todavía no tiene trámites. Cree el primero con «Nuevo trámite».') + '</td></tr>';
}
async function cargar() {
  try {
    lista = await api('GET', 'tramites');
    ['EN_CURSO', 'CONCLUIDO', 'RECHAZADO', 'VENCIDO'].forEach(function (e) { $('n-' + e).textContent = lista.filter(function (t) { return t.estado === e; }).length; });
    pintar();
  } catch (x) { aviso(x.message); }
}
$('buscar').addEventListener('input', pintar);
$('filtro').addEventListener('change', pintar);
cargar(); setInterval(cargar, 15000);
