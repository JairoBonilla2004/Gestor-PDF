/* Dibuja todas las páginas del PDF; no ejecuta su contenido activo */
import * as pdfjs from './pdfjs/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = '/js/pdfjs/pdf.worker.min.mjs';
export async function mostrar(caja, bytes, paginas) {
  const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, standardFontDataUrl: '/js/pdfjs/standard_fonts/', cMapUrl: '/js/pdfjs/cmaps/', cMapPacked: true }).promise;
  caja.replaceChildren();
  Object.assign(caja.style, { maxHeight: '78vh', overflowY: 'auto', padding: '.8rem', background: '#e6eeee' });
  if (paginas) paginas.textContent = doc.numPages + (doc.numPages === 1 ? ' página' : ' páginas');
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const v = p.getViewport({ scale: 1.6 });
    const c = document.createElement('canvas');
    c.width = v.width; c.height = v.height;
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Página ' + i + ' de ' + doc.numPages);
    Object.assign(c.style, { width: '100%', display: 'block', marginBottom: '.8rem', background: '#fff' });
    caja.append(c);
    await p.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
  }
}
