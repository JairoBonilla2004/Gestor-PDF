package ec.integrasign.auth.seguridad;

import ec.integrasign.auth.comun.ErrorNegocio;
import java.io.ByteArrayInputStream;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.Signature;
import java.security.cert.CertificateExpiredException;
import java.security.cert.CertificateFactory;
import java.security.cert.CertificateNotYetValidException;
import java.security.cert.X509Certificate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.HexFormat;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Segundo factor: el navegador firma un desafío con el .p12 y aquí solo se comprueba con el certificado público. */
@Service
public class CertificadoServicio {
  private static final DateTimeFormatter FECHA = DateTimeFormatter.ofPattern("dd/MM/yyyy").withZone(ZoneId.of("America/Guayaquil"));

  /** Devuelve la huella SHA-256 del certificado que firmó el desafío. */
  public String comprobarDesafio(String certificado, String firma, byte[] desafio) {
    try {
      X509Certificate cert = (X509Certificate) CertificateFactory.getInstance("X.509")
          .generateCertificate(new ByteArrayInputStream(Base64.getDecoder().decode(certificado)));
      comprobarVigencia(cert);
      Signature s = Signature.getInstance("SHA256withRSA");
      s.initVerify(cert.getPublicKey());
      s.update(desafio);
      if (!s.verify(Base64.getDecoder().decode(firma))) throw error("CERTIFICADO_INVALIDO", "La firma no corresponde al certificado");
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()));
    } catch (GeneralSecurityException | IllegalArgumentException e) {
      throw error("CERTIFICADO_INVALIDO", "El certificado no es válido");
    }
  }
  private static void comprobarVigencia(X509Certificate cert) {
    try {
      cert.checkValidity();
    } catch (CertificateExpiredException e) {
      throw error("CERTIFICADO_VENCIDO", "Su certificado venció el " + FECHA.format(cert.getNotAfter().toInstant()) + ". Use un certificado vigente.");
    } catch (CertificateNotYetValidException e) {
      throw error("CERTIFICADO_NO_VIGENTE", "Su certificado será válido desde el " + FECHA.format(cert.getNotBefore().toInstant()) + ". Use un certificado vigente.");
    }
  }
  private static ErrorNegocio error(String codigo, String mensaje) {
    return new ErrorNegocio(HttpStatus.UNPROCESSABLE_ENTITY, codigo, mensaje);
  }
}
