const e = JSON.parse(sessionStorage.getItem('enlaceError') || '{}');
sessionStorage.removeItem('enlace');
const vencido = e.codigo === 'ENLACE_VENCIDO';
$('caso-vencido').classList.toggle('hidden', !vencido);
$('caso-usado').classList.toggle('hidden', vencido);
if (vencido) {
  $('cuando').textContent = 'Este enlace de firma venció el ' + fecha(e.venceEn) + ', por lo que no es posible abrir el documento.';
  $('tramite').textContent = 'El trámite «' + e.titulo + '» quedó registrado como vencido y se avisó a ' + e.solicitante + ', quien podrá decidir cómo continuar.';
} else if (e.codigo !== 'ENLACE_USADO') {
  $('usado-h').textContent = 'No es posible abrir el documento';
  $('usado-txt').textContent = e.mensaje || 'El enlace no es válido.';
}
