package ec.integrasign.auth.apoyo;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;

/** Genera el par RSA que usan los JWT en las pruebas, en archivos PEM temporales. */
public final class Llaves {
  public final Path privada;
  public final Path publica;
  public final KeyPair par;

  private Llaves(Path privada, Path publica, KeyPair par) {
    this.privada = privada;
    this.publica = publica;
    this.par = par;
  }

  public static KeyPair nuevoPar() {
    try {
      KeyPairGenerator g = KeyPairGenerator.getInstance("RSA");
      g.initialize(2048);
      return g.generateKeyPair();
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  public static Llaves enDirectorio(Path dir) throws IOException {
    KeyPair par = nuevoPar();
    Path priv = dir.resolve("jwt-privada.pem");
    Path pub = dir.resolve("jwt-publica.pem");
    Files.writeString(priv, pem("PRIVATE KEY", par.getPrivate().getEncoded()), StandardCharsets.US_ASCII);
    Files.writeString(pub, pem("PUBLIC KEY", par.getPublic().getEncoded()), StandardCharsets.US_ASCII);
    return new Llaves(priv, pub, par);
  }

  private static String pem(String tipo, byte[] der) {
    String cuerpo = Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.US_ASCII)).encodeToString(der);
    return "-----BEGIN " + tipo + "-----\n" + cuerpo + "\n-----END " + tipo + "-----\n";
  }
}
