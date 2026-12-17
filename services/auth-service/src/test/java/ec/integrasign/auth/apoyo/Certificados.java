package ec.integrasign.auth.apoyo;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.cert.X509Certificate;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.HexFormat;
import org.bouncycastle.asn1.x500.X500Name;
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter;
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder;
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder;

/** Certificados X.509 autofirmados de prueba, con la vigencia que cada caso necesite. */
public final class Certificados {
  public final KeyPair par;
  public final X509Certificate cert;

  private Certificados(KeyPair par, X509Certificate cert) {
    this.par = par;
    this.cert = cert;
  }

  public static Certificados vigente() { return con(Instant.now().minusSeconds(3600), Instant.now().plusSeconds(86400)); }
  public static Certificados vencido() { return con(Instant.now().minusSeconds(86400 * 60L), Instant.now().minusSeconds(86400)); }
  public static Certificados futuro() { return con(Instant.now().plusSeconds(86400), Instant.now().plusSeconds(86400 * 60L)); }

  private static Certificados con(Instant desde, Instant hasta) {
    try {
      KeyPair par = Llaves.nuevoPar();
      X500Name nombre = new X500Name("CN=Titular de Prueba,O=IntegraSign Pruebas,C=EC");
      var constructor = new JcaX509v3CertificateBuilder(nombre, new BigInteger(64, new java.security.SecureRandom()),
          Date.from(desde), Date.from(hasta), nombre, par.getPublic());
      var firmante = new JcaContentSignerBuilder("SHA256withRSA").build(par.getPrivate());
      return new Certificados(par, new JcaX509CertificateConverter().getCertificate(constructor.build(firmante)));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  /** El certificado público en Base64, como lo envía el navegador. */
  public String enBase64() {
    try { return Base64.getEncoder().encodeToString(cert.getEncoded()); } catch (Exception e) { throw new IllegalStateException(e); }
  }

  /** Huella SHA-256 en hexadecimal minúscula, la que se registra como certificado autorizado. */
  public String huella() {
    try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded())); }
    catch (Exception e) { throw new IllegalStateException(e); }
  }

  /** Firma un texto con la llave privada de este certificado. */
  public String firmar(String texto) { return firmar(texto, par.getPrivate()); }

  public static String firmar(String texto, PrivateKey llave) {
    try {
      Signature s = Signature.getInstance("SHA256withRSA");
      s.initSign(llave);
      s.update(texto.getBytes(StandardCharsets.UTF_8));
      return Base64.getEncoder().encodeToString(s.sign());
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }
}
