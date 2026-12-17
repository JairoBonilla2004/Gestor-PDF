const id = new URLSearchParams(location.search).get('id');
const NOMBRES = { CREACION: 'Creación', INICIO: 'Inicio', TURNO_HABILITADO: 'Turno habilitado', REVISION: 'Revisión', FIRMA: 'Firma', FIRMA_FALLIDA: 'Intento fallido', RECHAZO: 'Rechazo', VENCIMIENTO: 'Vencimiento', RECORDATORIO: 'Recordatorio', REENVIO: 'Reenvío', CANCELACION: 'Cancelación', CONCLUSION: 'Conclusión', ACCESO_NEGADO: 'Acceso negado', CORREO_FALLIDO: 'Correo no entregado' };

function alerta(clase, icono, html) {
  $('alerta').innerHTML = '<div class="alert ' + clase + '" style="margin-bottom:1.1rem">' + ico(icono) + '<span>' + html + '</span></div>';
}

function situacion(t, actual) {
  const quien = actual ? '<strong>' + esc(actual.nombre) + '</strong>' : '';
  const ultimo = t.correos.filter(function (c) { return c.tipo === 'TURNO'; }).pop();
  if (t.estado === 'EN_CURSO' && ultimo && ultimo.estado === 'FALLIDO') return alerta('bad', 'alerta', 'No se pudo entregar el correo a ' + quien + ' después de ' + ultimo.intentos + ' intentos. Revise el servicio de correo y reenvíe la convocatoria.');
  if (t.estado === 'EN_CURSO') return alerta('info', 'reloj', 'Es el turno de ' + quien + '. ' + (ultimo && ultimo.estado === 'ENVIADO' ? 'Se le envió el enlace de firma' : 'Se está enviando el enlace de firma') + (t.enlace ? ', que vence en ' + restante(t.enlace.venceEn) : '') + '.');
  if (t.estado === 'RECHAZADO') return alerta('bad', 'alerta', quien + ' rechazó la firma. Motivo: «' + esc(actual.motivo) + '». El trámite quedó detenido.');
  if (t.estado === 'VENCIDO') return alerta('warn', 'reloj', 'El enlace de ' + quien + ' venció sin ser usado. Se conservan las firmas que ya se habían realizado.');
  if (t.estado === 'CONCLUIDO') return alerta('ok', 'check', 'Todas las firmas se completaron. El documento final ya está disponible.');
  if (t.estado === 'CANCELADO') return alerta('info', 'info', 'El trámite fue cancelado y sus enlaces dejaron de funcionar.');
  alerta('info', 'info', 'Este trámite quedó como borrador y no se ha iniciado.');
}

function pintar(t) {
  $('titulo').textContent = t.titulo;
  $('sub').textContent = t.documentoNombre + (t.iniciadoEn ? ' · iniciado el ' + fecha(t.iniciadoEn) : ' · sin iniciar');
  $('etiqueta').className = 'badge ' + ESTADOS[t.estado][0];
  $('etiqueta').textContent = ESTADOS[t.estado][1];
  const hechas = t.firmantes.filter(function (f) { return f.estado === 'FIRMADO'; }).length;
  $('progreso').textContent = hechas + ' de ' + t.firmantes.length + ' firmas completadas';
  situacion(t, t.firmantes[t.turno - 1]);
  const C = { FIRMADO: ['done', '&#10003;', 'Firmó el '], TURNO: ['turn', null, 'Turno activo desde el '], RECHAZADO: ['rej', '&#10005;', 'Rechazó el '], VENCIDO: ['exp', '!', 'Enlace vencido el '] };
  $('linea').innerHTML = t.firmantes.map(function (f) {
    const c = C[f.estado] || ['', null, ''];
    return '<li class="' + c[0] + '"><span class="dot">' + (c[1] || f.orden) + '</span><div class="who">' + esc(f.nombre) + '</div><div class="small muted">' + esc(f.correo) + '</div><div class="when">' + (c[2] ? c[2] + fecha(f.actualizadoEn) : 'Pendiente') + '</div></li>';
  }).join('');
  $('detalle').innerHTML = filaDato('Solicitante', t.solicitante) + filaDato('Tipo de firma', TIPOS[t.tipo]) +
    (t.enlace ? filaDato('Enlace vence', fecha(t.enlace.venceEn)) : '') +
    (t.huellaOriginal ? '<div><span>Huella del original</span><span title="' + esc(t.huellaOriginal) + '">' + esc(t.huellaOriginal.slice(0, 16)) + '…</span></div>' : '');
  $('btn-final').classList.toggle('hidden', t.estado !== 'CONCLUIDO');
  $('btn-final').href = '09-documento-final.html?id=' + t.id;
  $('btn-reenviar').classList.toggle('hidden', !['RECHAZADO', 'VENCIDO', 'EN_CURSO'].includes(t.estado));
  $('btn-cancelar').classList.toggle('hidden', ['CONCLUIDO', 'CANCELADO'].includes(t.estado));
  $('bitacora').innerHTML = t.bitacora.map(function (b) {
    return '<tr><td class="small">' + fecha(b.fecha) + '</td><td>' + esc(NOMBRES[b.accion] || b.accion) + '</td><td class="small">' + esc(b.actor) + '</td><td class="small muted" style="overflow-wrap:anywhere">' + esc(b.detalle) + '</td></tr>';
  }).join('');
}

async function cargar() {
  try { pintar(await api('GET', 'tramites/' + encodeURIComponent(id))); } catch (x) { alerta('bad', 'alerta', esc(x.message)); }
}

function accion(boton, ruta, texto) {
  $(boton).addEventListener('click', function () {
    if (ruta === 'cancelar' && !confirm('¿Cancelar el trámite? Los enlaces dejarán de funcionar y no se puede deshacer.')) return;
    conBoton($(boton), null, async function () {
      await api('POST', 'tramites/' + encodeURIComponent(id) + '/' + ruta);
      await cargar();
      aviso(texto);
    });
  });
}
accion('btn-reenviar', 'reenviar', 'Se envió un enlace nuevo. El anterior dejó de funcionar.');
accion('btn-cancelar', 'cancelar', 'El trámite fue cancelado.');
cargar();
setInterval(cargar, 10000);
