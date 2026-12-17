let docs = [], union = [];
const EST = { PREPARACION: ['gris', 'Disponible'], BLOQUEADO: ['curso', 'En trámite'], CONCLUIDO: ['ok', 'Firmado'], DERIVADA: ['warn', 'Copia derivada'] };
const usable = function (d) { return (d.estado === 'PREPARACION' || d.estado === 'DERIVADA') && !d.protegido; };
const acciones = function (d) {
  return '<button class="btn btn-secondary btn-sm" type="button" data-bajar="' + d.id + '">Descargar</button>' +
    (d.estado === 'PREPARACION' && !d.protegido ? ' <a class="btn btn-primary btn-sm" href="06-nuevo-tramite.html?doc=' + d.id + '">Enviar a firmar</a>' : '');
};

async function cargar(elegido) {
  docs = await api('GET', 'documentos');
  const op = docs.filter(usable).map(function (d) { return '<option value="' + d.id + '">' + esc(d.nombre) + ' · ' + d.paginas + ' pág. · ' + tamano(d.tamano) + '</option>'; }).join('');
  ['extraer', 'comprimir', 'proteger'].forEach(function (s) {
    const x = $('sel-' + s), antes = elegido || x.value;
    x.innerHTML = op || '<option value="">Agregue un documento</option>';
    if (docs.some(function (d) { return d.id === antes && usable(d); })) x.value = antes;
  });
  $('sel-unir').innerHTML = '<option value="">Elija un documento…</option>' + op;
  $('docs').innerHTML = docs.map(function (d) {
    const e = d.protegido ? ['gris', 'Con contraseña'] : EST[d.estado];
    return '<tr><td class="doc">' + esc(d.nombre) + '</td><td>' + d.paginas + '</td><td>' + tamano(d.tamano) + '</td><td><span class="badge ' + e[0] + '">' + e[1] + '</span></td><td class="right">' + acciones(d) + '</td></tr>';
  }).join('') || '<tr><td colspan="5" class="muted">Todavía no hay documentos.</td></tr>';
  union = union.filter(function (id) { return docs.some(function (d) { return d.id === id && usable(d); }); });
  pintarUnion();
}

function pintarUnion() {
  $('union').innerHTML = union.map(function (id, i) {
    const d = docs.find(function (x) { return x.id === id; });
    if (!d) return '';
    return '<li class="signer" style="grid-template-columns:34px 1fr auto"><span class="ord">' + (i + 1) + '</span><div><strong>' + esc(d.nombre) + '</strong><div class="small muted">' + d.paginas + ' pág. · ' + tamano(d.tamano) + '</div></div><span class="acciones"><button class="icon-btn" type="button" aria-label="Subir" data-subir="' + i + '">' + ico('arriba') + '</button><button class="icon-btn" type="button" aria-label="Quitar" data-quitar="' + i + '">' + ico('basura') + '</button></span></li>';
  }).join('') || '<li class="muted small">Elija al menos dos documentos.</li>';
}

$('union').addEventListener('click', function (e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.quitar) union.splice(Number(b.dataset.quitar), 1);
  else if (Number(b.dataset.subir) > 0) { const i = Number(b.dataset.subir); union.splice(i - 1, 2, union[i], union[i - 1]); }
  pintarUnion();
});
$('sel-unir').addEventListener('change', function (e) {
  if (e.target.value && !union.includes(e.target.value)) union.push(e.target.value);
  e.target.value = '';
  pintarUnion();
});

$('subir').addEventListener('change', async function (e) {
  $('error').classList.add('hidden');
  let ultimo;
  try {
    for (const f of Array.from(e.target.files)) { aviso('Subiendo ' + f.name + '…'); ultimo = await subirDocumento(f); union.push(ultimo.id); }
    aviso('Documento agregado.');
  } catch (x) {
    $('error').innerHTML = ico('alerta') + '<span>' + esc(x.message) + '</span>';
    $('error').classList.remove('hidden');
  }
  e.target.value = '';
  await cargar(ultimo && ultimo.id);
});

const OPS = {
  unir: function () { if (union.length < 2) throw new Error('Elija al menos dos documentos'); return { ids: union }; },
  extraer: function () { return { id: $('sel-extraer').value, rango: $('rango').value }; },
  comprimir: function () { return { id: $('sel-comprimir').value, nivel: document.querySelector('input[name=nivel]:checked').value }; },
  proteger: function () { if ($('pc1').value !== $('pc2').value) throw new Error('Las contraseñas no coinciden'); return { id: $('sel-proteger').value, clave: $('pc1').value }; }
};
document.querySelectorAll('[data-op]').forEach(function (b) {
  b.addEventListener('click', function () {
    conBoton(b, $('error'), async function () {
      const op = b.dataset.op, cuerpo = OPS[op]();
      const antes = docs.find(function (d) { return d.id === cuerpo.id; });
      const r = await api('POST', 'documentos/herramientas/' + op, cuerpo);
      if (op === 'unir') union = [];
      if (op === 'proteger') $('pc1').value = $('pc2').value = '';
      let detalle = r.paginas + ' páginas, ' + tamano(r.tamano) + '.';
      if (op === 'comprimir' && antes) detalle = r.tamano < antes.tamano ? 'De ' + tamano(antes.tamano) + ' a ' + tamano(r.tamano) + ' (−' + Math.round(100 - r.tamano / antes.tamano * 100) + ' %).' : 'El documento ya estaba comprimido.';
      $('resultado').className = 'alert ok';
      $('resultado').style.marginBottom = '1rem';
      $('resultado').innerHTML = ico('check') + '<span><strong>' + esc(r.nombre) + '</strong>. ' + detalle + '<br><span class="row wrap" style="margin-top:.6rem">' + acciones(r) + '</span></span>';
      await cargar(r.id);
      $('resultado').scrollIntoView({ block: 'center' });
    });
  });
});
document.addEventListener('click', function (e) {
  const b = e.target.closest('[data-bajar]');
  if (b) conBoton(b, $('error'), function () { return descargar(b.dataset.bajar); });
});

const inicial = new URLSearchParams(location.search).get('doc');
if (inicial) union.push(inicial);
cargar(inicial).catch(function (x) { aviso(x.message); });
