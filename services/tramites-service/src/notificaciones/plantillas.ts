const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const fechaHora = (d: Date) => d.toLocaleString('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'long', timeStyle: 'short' });
const web = () => (process.env.PUBLIC_URL ?? 'https://localhost').replace(/\/+$/, '');

export interface DatosTramite { id: string; titulo: string; tipo: string; solicitante: string }
const modalidad = (t: string) => (t === 'P12' ? 'Firma electrónica (.p12)' : 'Firma manuscrita digitalizada');

function marco(nombre: string, parrafos: string[], filas: [string, string][], boton: [string, string], pie = '') {
  return `<div style="font-family:Arial,sans-serif;color:#1d3436;max-width:560px;margin:auto">
<h2 style="color:#0f6e6d">IntegraSign</h2><p>Hola, ${esc(nombre)}:</p>
${parrafos.map((p) => `<p>${esc(p)}</p>`).join('')}
<table style="width:100%;border-collapse:collapse;font-size:14px">${filas.map(([a, b]) =>
    `<tr><td style="padding:6px 0;color:#5b7072">${esc(a)}</td><td style="padding:6px 0;text-align:right"><strong>${esc(b)}</strong></td></tr>`).join('')}</table>
<p style="text-align:center;margin:26px 0"><a href="${esc(boton[1])}" style="background:#0f7c7a;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none">${esc(boton[0])}</a></p>
<p style="font-size:12px;color:#5b7072">${esc(pie)} Correo automático, por favor no responda.</p></div>`;
}

/** El token va después de "#": el navegador no lo envía al servidor y no queda en los registros de acceso. */
const enlaceFirma = (token: string) => `${web()}/11-revisar-documento.html#${token}`;
const enlaceEstado = (id: string) => `${web()}/07-estado-tramite.html?id=${id}`;

export function correoTurno(t: DatosTramite, f: { nombre: string; orden: number; total: number }, token: string, vence: Date, recordatorio = false) {
  return {
    asunto: `${recordatorio ? 'Recordatorio: su enlace está por vencer' : 'Es su turno de firmar'}: ${t.titulo}`,
    html: marco(f.nombre,
      [recordatorio ? 'Todavía no ha firmado este documento y su enlace está por vencer.' : `${t.solicitante} le envió un documento para que lo revise y lo firme. Ahora es su turno.`],
      [['Documento', t.titulo], ['Su turno', `${f.orden} de ${f.total}`], ['Tipo de firma', modalidad(t.tipo)], ['El enlace vence', fechaHora(vence)]],
      ['Revisar y firmar el documento', enlaceFirma(token)],
      'Este enlace es personal y de un solo uso: no lo reenvíe. Si no lo utiliza antes de la fecha indicada, el trámite se registrará como vencido. Si no esperaba este mensaje, ignórelo.'),
  };
}
export function correoRechazo(t: DatosTramite, firmante: string, motivo: string) {
  return { asunto: `Firma rechazada: ${t.titulo}`, html: marco(t.solicitante,
    [`${firmante} rechazó la firma y el trámite quedó detenido. Ningún otro firmante fue convocado.`, 'Puede reenviar la convocatoria o cancelar el trámite.'],
    [['Documento', t.titulo], ['Motivo', motivo]], ['Ver el trámite', enlaceEstado(t.id)]) };
}
export function correoVencimiento(t: DatosTramite, firmante: string) {
  return { asunto: `Enlace vencido: ${t.titulo}`, html: marco(t.solicitante,
    [`El enlace de ${firmante} venció sin que firmara. El trámite quedó registrado como vencido y se conservan las firmas anteriores.`, 'Puede reenviar la convocatoria con un enlace nuevo o cancelar el trámite.'],
    [['Documento', t.titulo], ['Firmante', firmante]], ['Ver el trámite', enlaceEstado(t.id)]) };
}
export function correoConclusion(t: DatosTramite, total: number) {
  return { asunto: `Trámite concluido: ${t.titulo}`, html: marco(t.solicitante,
    ['Todas las firmas se completaron. Ya puede descargar y verificar el documento firmado.'],
    [['Documento', t.titulo], ['Firmas', `${total} de ${total}`], ['Tipo de firma', modalidad(t.tipo)]],
    ['Ir al documento final', `${web()}/09-documento-final.html?id=${t.id}`]) };
}
