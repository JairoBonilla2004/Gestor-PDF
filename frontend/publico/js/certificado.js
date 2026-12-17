/* Abre el .p12 y firma dentro del navegador. El archivo, la clave y la llave privada nunca se envían:
   al servidor solo llegan los certificados públicos y el resultado de la firma. */
async function abrirP12(archivo, clave) {
  if (archivo.size > 1048576) throw new Error('El archivo es demasiado grande para ser un certificado .p12');
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  let bolsas, certs;
  try {
    const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(bytes), false), false, clave);
    const oid = forge.pki.oids;
    const sacar = function (tipo) { return p12.getBags({ bagType: tipo })[tipo] || []; };
    bolsas = sacar(oid.pkcs8ShroudedKeyBag).concat(sacar(oid.keyBag));
    certs = sacar(oid.certBag).map(function (b) { return b.cert; }).filter(Boolean);
  } catch (e) {
    throw new Error('El archivo está dañado o la clave es incorrecta. Puede intentarlo de nuevo');
  } finally { bytes.fill(0); }

  /* Algunos certificados traen dos llaves, una para cifrar y otra para firmar: se prefiere la de firma */
  const pares = [];
  bolsas.forEach(function (b) {
    const cert = b.key && b.key.n && certs.find(function (c) { return c.publicKey.n && c.publicKey.n.equals(b.key.n); });
    if (!cert) return;
    const uso = cert.getExtension('keyUsage'), ahora = new Date();
    pares.push({ llave: b.key, cert: cert, puntos: (!uso || uso.digitalSignature || uso.nonRepudiation ? 2 : 0) + (cert.validity.notBefore <= ahora && cert.validity.notAfter >= ahora ? 1 : 0) });
  });
  pares.sort(function (a, b) { return b.puntos - a.puntos; });
  if (!pares.length) throw new Error('El archivo no contiene una llave RSA con su certificado');
  const par = pares[0], cadena = [par.cert];
  for (let c = par.cert; cadena.length < 5;) {
    c = certs.find(function (x) { return !cadena.includes(x) && c.isIssuer(x); });
    if (!c) break;
    cadena.push(c);
  }
  const firmarResumen = function (binario) {
    return forge.util.encode64(par.llave.sign({ algorithm: 'sha256', digest: function () { return forge.util.createBuffer(binario); } }));
  };
  return {
    certificados: cadena.map(function (c) { return forge.util.encode64(forge.asn1.toDer(forge.pki.certificateToAsn1(c)).getBytes()); }),
    /* resumen: SHA-256 en base64 de los datos que se firman */
    firmar: function (resumen) {
      const b = forge.util.decode64(resumen);
      if (b.length !== 32) throw new Error('La plataforma envió datos de firma no válidos');
      return firmarResumen(b);
    },
    firmarTexto: function (texto) { return firmarResumen(forge.md.sha256.create().update(texto, 'utf8').digest().getBytes()); }
  };
}
