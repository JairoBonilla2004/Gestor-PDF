package ec.integrasign.auth.seguridad;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ec.integrasign.auth.apoyo.Llaves;
import ec.integrasign.auth.comun.Ajustes;
import ec.integrasign.auth.cuenta.Cuenta;
import java.nio.file.Path;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;

class TokensTest {
  @TempDir Path dir;
  Tokens tokens;
  Cuenta usuario;

  @BeforeEach
  void preparar() throws Exception {
    Llaves llaves = Llaves.enDirectorio(dir);
    tokens = new Tokens(new Ajustes("x", "pepper", llaves.privada.toString(), llaves.publica.toString(), "a@b.ec", "x", "x"));
    usuario = new Cuenta();
    usuario.nombres = "Ana";
    usuario.apellidos = "Pérez";
    usuario.correo = "ana@correo.ec";
  }

  @Test
  void laSesionLlevaEmisorRolYDatosDeLaCuenta() {
    Jwt jwt = tokens.lector(Tokens.EMISOR).decode(tokens.sesion(usuario));
    assertThat(jwt.<String>getClaim("iss")).isEqualTo("integrasign-auth");
    assertThat(jwt.getSubject()).isEqualTo(usuario.id.toString());
    assertThat(jwt.<String>getClaim("rol")).isEqualTo("USUARIO");
    assertThat(jwt.<String>getClaim("correo")).isEqualTo("ana@correo.ec");
    assertThat(jwt.<String>getClaim("nombre")).isEqualTo("Ana Pérez");
  }

  @Test
  void laSesionDura20Minutos() {
    Jwt jwt = tokens.lector(Tokens.EMISOR).decode(tokens.sesion(usuario));
    assertThat(java.time.Duration.between(jwt.getIssuedAt(), jwt.getExpiresAt())).isEqualTo(Tokens.SESION);
  }

  @Test
  void elAdministradorConClaveInicialSoloRecibeRolRestringido() {
    usuario.rol = Cuenta.Rol.ADMIN;
    usuario.debeCambiarClave = true;
    assertThat(tokens.lector(Tokens.EMISOR).decode(tokens.sesion(usuario)).<String>getClaim("rol")).isEqualTo("ADMIN_INICIAL");
    usuario.debeCambiarClave = false;
    assertThat(tokens.lector(Tokens.EMISOR).decode(tokens.sesion(usuario)).<String>getClaim("rol")).isEqualTo("ADMIN");
  }

  @Test
  void elTokenPrevioSeLeeComoPrevioPeroNoComoSesion() {
    String previo = tokens.previoSegundoFactor(usuario);
    var comoSesion = tokens.lector(Tokens.EMISOR);
    assertThat(tokens.leerPrevio(previo).<String>getClaim("rol")).isEqualTo("PREVIO");
    assertThatThrownBy(() -> comoSesion.decode(previo)).isInstanceOf(JwtException.class);
  }

  @Test
  void unaSesionNoSirveComoTokenPrevio() {
    String sesion = tokens.sesion(usuario);
    assertThatThrownBy(() -> tokens.leerPrevio(sesion)).isInstanceOf(JwtException.class);
  }

  @Test
  void rechazaUnTokenAlterado() {
    String t = tokens.sesion(usuario);
    String alterado = t.substring(0, t.length() - 4) + (t.endsWith("AAAA") ? "BBBB" : "AAAA");
    var lector = tokens.lector(Tokens.EMISOR);
    assertThatThrownBy(() -> lector.decode(alterado)).isInstanceOf(JwtException.class);
  }

  @Test
  void rechazaUnTokenFirmadoConOtraLlave(@TempDir Path otro) throws Exception {
    Llaves ajena = Llaves.enDirectorio(otro);
    Tokens falso = new Tokens(new Ajustes("x", "p", ajena.privada.toString(), ajena.publica.toString(), "a", "x", "x"));
    String t = falso.sesion(usuario);
    var lector = tokens.lector(Tokens.EMISOR);
    assertThatThrownBy(() -> lector.decode(t)).isInstanceOf(JwtException.class);
  }

  @Test
  void cadaTokenTieneIdentificadorPropio() {
    var lector = tokens.lector(Tokens.EMISOR);
    assertThat(lector.decode(tokens.sesion(usuario)).getId()).isNotEqualTo(lector.decode(tokens.sesion(usuario)).getId());
  }
}
