let cuentas = [], tramites = [], editando = null;
const EC = { ACTIVA: ['ok', 'Activa'], SUSPENDIDA: ['warn', 'Suspendida'], INACTIVA: ['gris', 'Sin verificar'] };

function pintarCuentas() {
  const q = $('buscar').value.toLowerCase();
  $('cuentas').innerHTML = cuentas.filter(function (c) { return (c.nombres + ' ' + c.apellidos + ' ' + c.correo).toLowerCase().includes(q); }).map(function (c) {
    const s = c.estado === 'SUSPENDIDA';
    return '<tr><td class="doc">' + esc(c.nombres + ' ' + c.apellidos) + '</td><td>' + esc(c.correo) + '</td><td><span class="badge ' + EC[c.estado][0] + '">' + EC[c.estado][1] + '</span></td><td class="small">' + fecha(c.ultimoIngreso) + '</td><td class="right"><button class="btn btn-secondary btn-sm" type="button" data-corregir="' + c.id + '">Corregir</button> <button class="btn btn-sm ' + (s ? 'btn-primary' : 'btn-danger') + '" type="button" data-alternar="' + c.id + '" data-accion="' + (s ? 'reactivar' : 'suspender') + '">' + (s ? 'Reactivar' : 'Suspender') + '</button></td></tr>';
  }).join('') || '<tr><td colspan="5" class="muted">No hay cuentas.</td></tr>';
}

const intervenir = function (t) { return t.estado === 'VENCIDO' || t.estado === 'RECHAZADO'; };
function pintarTramites() {
  const f = $('filtro').value;
  $('tramites').innerHTML = tramites.filter(function (t) { return !f || (f === 'INTERVENCION' ? intervenir(t) : t.estado === f); }).map(function (t) {
    const o = t.estado === 'EN_CURSO' ? 'Turno de ' + t.turnoDe : t.estado === 'VENCIDO' ? 'Requiere intervención: enlace sin usar' : t.estado === 'RECHAZADO' ? 'Requiere intervención: rechazo sin respuesta' : '—';
    return '<tr><td class="doc">' + esc(t.titulo) + '</td><td>' + esc(t.solicitante) + '</td><td>' + etiqueta(t.estado) + '</td><td class="small muted">' + esc(o) + '</td></tr>';
  }).join('') || '<tr><td colspan="4" class="muted">No hay trámites.</td></tr>';
}

/* Cada parte se carga por separado: si un servicio falla, el resto del panel sigue disponible */
async function cargarCuentas() {
  const r = await Promise.all([api('GET', 'cuentas'), api('GET', 'cuentas/resumen')]);
  cuentas = r[0];
  $('n-activas').textContent = r[1].activas;
  $('n-suspendidas').textContent = r[1].suspendidas;
  $('por-estado-cuentas').textContent = 'Activas: ' + r[1].activas + ' · Suspendidas: ' + r[1].suspendidas + ' · Sin verificar: ' + r[1].sinVerificar;
  pintarCuentas();
}
async function cargarTramites() {
  const r = await api('GET', 'tramites/supervision'), n = r.resumen;
  tramites = r.tramites;
  $('n-curso').textContent = n.EN_CURSO || 0;
  $('n-intervencion').textContent = (n.VENCIDO || 0) + (n.RECHAZADO || 0);
  $('por-estado-tramites').textContent = Object.keys(ESTADOS).map(function (e) { return ESTADOS[e][1] + ': ' + (n[e] || 0); }).join(' · ');
  pintarTramites();
}
$('buscar').addEventListener('input', pintarCuentas);
$('filtro').addEventListener('change', pintarTramites);

$('cuentas').addEventListener('click', function (e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.alternar) {
    conBoton(b, null, async function () {
      await api('POST', 'cuentas/' + b.dataset.alternar + '/' + b.dataset.accion);
      aviso(b.dataset.accion === 'suspender' ? 'La cuenta fue suspendida.' : 'La cuenta fue reactivada.');
      await cargarCuentas();
    });
    return;
  }
  editando = cuentas.find(function (c) { return c.id === b.dataset.corregir; });
  ['nombres', 'apellidos', 'cedula', 'correo'].forEach(function (k) { $('c-' + k).value = editando[k] || ''; });
  abrirModal('modal-corregir');
});
$('corregir').addEventListener('submit', function (e) {
  e.preventDefault();
  conBoton(e.submitter, null, async function () {
    await api('PUT', 'cuentas/' + editando.id, { nombres: $('c-nombres').value, apellidos: $('c-apellidos').value, cedula: $('c-cedula').value, correo: $('c-correo').value });
    cerrarModal('modal-corregir');
    aviso('Cuenta corregida.');
    await cargarCuentas();
  });
});

function verParametros(p) {
  const min = p.vigenciaMinutos % 60 !== 0;
  $('demo').classList.toggle('hidden', !p.modoDemo);
  $('en-minutos').checked = min;
  $('unidad').textContent = min ? 'minutos' : 'horas';
  $('horas').value = min ? p.vigenciaMinutos : p.vigenciaMinutos / 60;
  $('max-firm').value = p.maxFirmantes;
  $('max-mb').value = p.maxMb;
}
$('en-minutos').addEventListener('change', function (e) { $('unidad').textContent = e.target.checked ? 'minutos' : 'horas'; });
$('guardar').addEventListener('click', function () {
  conBoton($('guardar'), null, async function () {
    const n = function (id) { return $(id).value === '' ? null : Number($(id).value); }, v = n('horas');
    verParametros(await api('PUT', 'parametros', { vigenciaMinutos: v === null ? null : v * ($('en-minutos').checked ? 1 : 60), maxFirmantes: n('max-firm'), maxMb: n('max-mb') }));
    aviso('Parámetros guardados. Se aplican a los enlaces nuevos.');
  });
});

cargarCuentas().catch(function (x) { aviso(x.message); });
cargarTramites().catch(function (x) { aviso(x.message); });
api('GET', 'parametros').then(verParametros).catch(function (x) { aviso(x.message); });
