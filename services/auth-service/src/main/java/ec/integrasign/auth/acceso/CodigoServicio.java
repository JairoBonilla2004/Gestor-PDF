package ec.integrasign.auth.acceso;

import ec.integrasign.auth.comun.Ajustes;
import ec.integrasign.auth.comun.ErrorNegocio;
import ec.integrasign.auth.correo.CorreoServicio;
import ec.integrasign.auth.cuenta.Cuenta;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Códigos de seis dígitos: se guarda solo su HMAC, vencen en 10 minutos y admiten 5 intentos. */
@Service
public class CodigoServicio {
  static final Duration VIGENCIA = Duration.ofMinutes(10);
  static final Duration ESPERA_REENVIO = Duration.ofSeconds(45);
  static final int MAX_INTENTOS = 5;

  private final CodigoRepositorio codigos;
  private final CorreoServicio correo;
  private final byte[] pepper;
  private final SecureRandom azar = new SecureRandom();

  public CodigoServicio(CodigoRepositorio codigos, CorreoServicio correo, Ajustes ajustes) {
    this.codigos = codigos;
    this.correo = correo;
    this.pepper = ajustes.otpPepper().getBytes(StandardCharsets.UTF_8);
  }

  /** Debe llamarse dentro de una transacción; el correo sale solo si esta se confirma. */
  public void emitir(Cuenta cuenta, Codigo.Proposito proposito, String destino) {
    codigos.findFirstByCuentaIdAndPropositoOrderByCreadoEnDesc(cuenta.id, proposito)
        .filter(c -> !c.usado && c.creadoEn.plus(ESPERA_REENVIO).isAfter(Instant.now()))
        .ifPresent(c -> {
          throw new ErrorNegocio(HttpStatus.TOO_MANY_REQUESTS, "ESPERE", "Espere unos segundos antes de pedir otro código");
        });
    codigos.anularAnteriores(cuenta.id, proposito);
    String valor = String.format("%06d", azar.nextInt(1_000_000));
    Codigo c = new Codigo();
    c.cuentaId = cuenta.id;
    c.proposito = proposito;
    c.correoDestino = destino;
    c.codigoHash = resumen(valor);
    c.venceEn = Instant.now().plus(VIGENCIA);
    codigos.save(c);
    String nombre = cuenta.nombres;
    TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
      @Override public void afterCommit() { correo.enviarCodigo(destino, nombre, valor); }
    });
  }

  /** Devuelve el correo confirmado, o null si el código no sirve. No lanza: el intento fallido debe guardarse. */
  public String consumir(Cuenta cuenta, Codigo.Proposito proposito, String valor) {
    Codigo c = codigos.findFirstByCuentaIdAndPropositoOrderByCreadoEnDesc(cuenta.id, proposito).orElse(null);
    if (c == null || c.usado || c.intentos >= MAX_INTENTOS || c.venceEn.isBefore(Instant.now())) return null;
    boolean igual = MessageDigest.isEqual(resumen(valor).getBytes(StandardCharsets.US_ASCII),
        c.codigoHash.getBytes(StandardCharsets.US_ASCII));
    if (igual) {
      c.usado = true;
    } else {
      c.intentos++;
    }
    codigos.save(c);
    return igual ? c.correoDestino : null;
  }

  String resumen(String valor) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(pepper, "HmacSHA256"));
      return HexFormat.of().formatHex(mac.doFinal(valor.getBytes(StandardCharsets.UTF_8)));
    } catch (java.security.GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }
}
