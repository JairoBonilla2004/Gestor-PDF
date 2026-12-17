package ec.integrasign.auth.seguridad;

import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import ec.integrasign.auth.comun.Ajustes;
import ec.integrasign.auth.cuenta.Cuenta;
import java.io.FileInputStream;
import java.io.IOException;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.springframework.security.converter.RsaKeyConverters;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Component;

/**
 * Emite y valida los JWT (RS256).
 * El token previo al segundo factor usa otro emisor, así que Kong y los demás servicios lo rechazan.
 */
@Component
public class Tokens {
  public static final String EMISOR = "integrasign-auth";
  static final String EMISOR_PREVIO = "integrasign-previo";
  /** Sin actividad durante este tiempo la sesión expira; la web la renueva mientras se usa. */
  static final Duration SESION = Duration.ofMinutes(20);

  private final JwtEncoder codificador;
  private final RSAPublicKey publica;
  private final JwtDecoder lectorPrevio;

  public Tokens(Ajustes ajustes) throws IOException {
    try (var priv = new FileInputStream(ajustes.jwtPrivada()); var pub = new FileInputStream(ajustes.jwtPublica())) {
      RSAPrivateKey privada = RsaKeyConverters.pkcs8().convert(priv);
      publica = RsaKeyConverters.x509().convert(pub);
      codificador = new NimbusJwtEncoder(new ImmutableJWKSet<>(new JWKSet(new RSAKey.Builder(publica).privateKey(privada).build())));
    }
    lectorPrevio = lector(EMISOR_PREVIO);
  }

  public JwtDecoder lector(String emisorEsperado) {
    var d = NimbusJwtDecoder.withPublicKey(publica).signatureAlgorithm(SignatureAlgorithm.RS256).build();
    d.setJwtValidator(JwtValidators.createDefaultWithIssuer(emisorEsperado));
    return d;
  }

  public String sesion(Cuenta c) {
    String rol = c.rol == Cuenta.Rol.ADMIN && c.debeCambiarClave ? "ADMIN_INICIAL" : c.rol.name();
    return firmar(EMISOR, c, rol, SESION);
  }

  public String previoSegundoFactor(Cuenta c) { return firmar(EMISOR_PREVIO, c, "PREVIO", Duration.ofMinutes(5)); }

  public Jwt leerPrevio(String token) { return lectorPrevio.decode(token); }

  private String firmar(String iss, Cuenta c, String rol, Duration duracion) {
    Instant ahora = Instant.now();
    var claims = JwtClaimsSet.builder().issuer(iss).subject(c.id.toString()).id(UUID.randomUUID().toString())
        .issuedAt(ahora).expiresAt(ahora.plus(duracion))
        .claim("rol", rol).claim("nombre", c.nombreCompleto()).claim("correo", c.correo).build();
    return codificador.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims)).getTokenValue();
  }
}
