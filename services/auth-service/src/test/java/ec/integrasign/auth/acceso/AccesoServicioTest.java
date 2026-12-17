package ec.integrasign.auth.acceso;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import ec.integrasign.auth.comun.ErrorNegocio;
import ec.integrasign.auth.cuenta.Cuenta;
import ec.integrasign.auth.cuenta.CuentaRepositorio;
import ec.integrasign.auth.cuenta.Evento;
import ec.integrasign.auth.cuenta.EventoRepositorio;
import ec.integrasign.auth.seguridad.CertificadoServicio;
import ec.integrasign.auth.seguridad.Tokens;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;

class AccesoServicioTest {
  static final String CLAVE = "Segura2026*";
  CuentaRepositorio cuentas = mock(CuentaRepositorio.class);
  EventoRepositorio eventos = mock(EventoRepositorio.class);
  CodigoServicio codigos = mock(CodigoServicio.class);
  Tokens tokens = mock(Tokens.class);
  CertificadoServicio certificados = mock(CertificadoServicio.class);
  BCryptPasswordEncoder claves = new BCryptPasswordEncoder(4); // costo mínimo: es solo una prueba
  AccesoServicio servicio;
  Cuenta ana;

  @BeforeEach
  void preparar() {
    servicio = new AccesoServicio(cuentas, eventos, codigos, claves, tokens, certificados);
    ana = cuenta("ana@correo.ec", Cuenta.Rol.USUARIO, Cuenta.Estado.ACTIVA);
    when(tokens.sesion(any())).thenReturn("token-sesion");
    when(tokens.previoSegundoFactor(any())).thenReturn("token-previo");
    when(cuentas.bloquearPorCorreo("ana@correo.ec")).thenReturn(Optional.of(ana));
    when(cuentas.bloquearPorId(ana.id)).thenReturn(Optional.of(ana));
    when(cuentas.findById(ana.id)).thenReturn(Optional.of(ana));
  }

  private Cuenta cuenta(String correo, Cuenta.Rol rol, Cuenta.Estado estado) {
    Cuenta c = new Cuenta();
    c.nombres = "Ana";
    c.apellidos = "Pérez";
    c.correo = correo;
    c.claveHash = claves.encode(CLAVE);
    c.rol = rol;
    c.estado = estado;
    return c;
  }
  private static void esperaError(Throwable t, HttpStatus estado, String codigo) {
    assertThat(t).isInstanceOfSatisfying(ErrorNegocio.class, e -> {
      assertThat(e.estado()).isEqualTo(estado);
      assertThat(e.codigo()).isEqualTo(codigo);
    });
  }
  private Evento eventoGuardado() {
    var c = ArgumentCaptor.forClass(Evento.class);
    verify(eventos).save(c.capture());
    return c.getValue();
  }

  // --- Inicio de sesión ---

  @Test
  void normalizaElCorreo() {
    assertThat(AccesoServicio.normalizar("  Ana@CORREO.ec ")).isEqualTo("ana@correo.ec");
  }

  @Test
  void unUsuarioConClaveCorrectaRecibeSuSesion() {
    Map<String, Object> r = servicio.ingresar("  ANA@correo.ec", CLAVE);
    assertThat(r).containsEntry("token", "token-sesion");
    assertThat(ana.ultimoIngreso).isNotNull();
    assertThat(eventoGuardado().accion).isEqualTo("INGRESO");
  }

  @Test
  void unaCuentaInexistenteRecibeElMismoErrorQueUnaClaveIncorrecta() {
    when(cuentas.bloquearPorCorreo("nadie@correo.ec")).thenReturn(Optional.empty());
    assertThatThrownBy(() -> servicio.ingresar("nadie@correo.ec", CLAVE)).satisfies(t -> esperaError(t, HttpStatus.UNAUTHORIZED, "CREDENCIALES_INVALIDAS"));
    assertThatThrownBy(() -> servicio.ingresar("ana@correo.ec", "Otra2026*")).satisfies(t -> esperaError(t, HttpStatus.UNAUTHORIZED, "CREDENCIALES_INVALIDAS"));
  }

  @Test
  void cadaClaveIncorrectaSumaUnFalloYSeRegistra() {
    assertThatThrownBy(() -> servicio.ingresar("ana@correo.ec", "mala")).isInstanceOf(ErrorNegocio.class);
    assertThat(ana.intentosFallidos).isEqualTo(1);
    assertThat(eventoGuardado().accion).isEqualTo("ACCESO_NEGADO");
  }

  @Test
  void elQuintoFalloBloqueaLaCuentaCincoMinutos() {
    ana.intentosFallidos = AccesoServicio.MAX_FALLOS - 1;
    assertThatThrownBy(() -> servicio.ingresar("ana@correo.ec", "mala")).isInstanceOf(ErrorNegocio.class);
    assertThat(ana.bloqueadaHasta).isBetween(Instant.now().plusSeconds(290), Instant.now().plusSeconds(310));
    assertThat(ana.intentosFallidos).isZero();
  }

  @Test
  void unaCuentaBloqueadaRechazaIncluidaLaClaveCorrecta() {
    ana.bloqueadaHasta = Instant.now().plusSeconds(120);
    assertThatThrownBy(() -> servicio.ingresar("ana@correo.ec", CLAVE)).satisfies(t -> esperaError(t, HttpStatus.TOO_MANY_REQUESTS, "BLOQUEO_TEMPORAL"));
    verify(tokens, never()).sesion(any());
  }

  @Test
  void pasadoElBloqueoLaCuentaVuelveAEntrar() {
    ana.bloqueadaHasta = Instant.now().minusSeconds(1);
    ana.intentosFallidos = 3;
    assertThat(servicio.ingresar("ana@correo.ec", CLAVE)).containsKey("token");
    assertThat(ana.bloqueadaHasta).isNull();
    assertThat(ana.intentosFallidos).isZero();
  }

  @Test
  void unaCuentaSuspendidaNoEntraAunqueLaClaveSeaCorrecta() {
    ana.estado = Cuenta.Estado.SUSPENDIDA;
    assertThatThrownBy(() -> servicio.ingresar("ana@correo.ec", CLAVE)).satisfies(t -> esperaError(t, HttpStatus.UNAUTHORIZED, "CREDENCIALES_INVALIDAS"));
  }

  @Test
  void unaCuentaSinVerificarPideVerificarElCorreo() {
    ana.estado = Cuenta.Estado.INACTIVA;
    assertThatThrownBy(() -> servicio.ingresar("ana@correo.ec", CLAVE)).satisfies(t -> esperaError(t, HttpStatus.FORBIDDEN, "CORREO_SIN_VERIFICAR"));
  }

  @Test
  void elAdministradorRecibeUnTokenPrevioYNoUnaSesion() {
    ana.rol = Cuenta.Rol.ADMIN;
    Map<String, Object> r = servicio.ingresar("ana@correo.ec", CLAVE);
    assertThat(r).containsEntry("requiere", "CERTIFICADO").containsEntry("tokenPrevio", "token-previo").doesNotContainKey("token");
    verify(tokens, never()).sesion(any());
  }

  // --- Segundo factor ---

  private Jwt previoDe(Cuenta c) {
    Jwt j = mock(Jwt.class);
    when(j.getSubject()).thenReturn(c.id.toString());
    when(tokens.leerPrevio("token-previo")).thenReturn(j);
    return j;
  }

  @Test
  void unTokenPrevioInvalidoOVencidoPideIngresarOtraVez() {
    when(tokens.leerPrevio("malo")).thenThrow(new JwtException("vencido"));
    assertThatThrownBy(() -> servicio.segundoFactor("malo", "c", "f")).satisfies(t -> esperaError(t, HttpStatus.UNAUTHORIZED, "SESION_EXPIRADA"));
  }

  @Test
  void elSegundoFactorCorrectoEntregaLaSesion() {
    ana.rol = Cuenta.Rol.ADMIN;
    ana.certificadoSha256 = "abc123";
    previoDe(ana);
    when(certificados.comprobarDesafio(anyString(), anyString(), any())).thenReturn("ABC123"); // la comparación ignora mayúsculas
    assertThat(servicio.segundoFactor("token-previo", "cert", "firma")).containsEntry("token", "token-sesion");
  }

  @Test
  void elDesafioFirmadoEsElTokenPrevioConSuPrefijo() {
    ana.rol = Cuenta.Rol.ADMIN;
    ana.certificadoSha256 = "abc";
    previoDe(ana);
    when(certificados.comprobarDesafio(anyString(), anyString(), any())).thenReturn("abc");
    servicio.segundoFactor("token-previo", "cert", "firma");
    verify(certificados).comprobarDesafio("cert", "firma", "integrasign-acceso:token-previo".getBytes(java.nio.charset.StandardCharsets.UTF_8));
  }

  @Test
  void unCertificadoValidoPeroAjenoSeRechazaYSeRegistra() {
    ana.rol = Cuenta.Rol.ADMIN;
    ana.certificadoSha256 = "huella-del-admin";
    previoDe(ana);
    when(certificados.comprobarDesafio(anyString(), anyString(), any())).thenReturn("huella-de-otro");
    assertThatThrownBy(() -> servicio.segundoFactor("token-previo", "cert", "firma")).satisfies(t -> esperaError(t, HttpStatus.FORBIDDEN, "CERTIFICADO_NO_AUTORIZADO"));
    Evento e = eventoGuardado();
    assertThat(e.accion).isEqualTo("SEGUNDO_FACTOR_NEGADO");
    assertThat(e.detalle).isEqualTo("CERTIFICADO_AJENO");
  }

  @Test
  void siElAdminNoTieneCertificadoAutorizadoNadieEntra() {
    ana.rol = Cuenta.Rol.ADMIN;
    ana.certificadoSha256 = null;
    previoDe(ana);
    when(certificados.comprobarDesafio(anyString(), anyString(), any())).thenReturn("cualquiera");
    assertThatThrownBy(() -> servicio.segundoFactor("token-previo", "cert", "firma")).satisfies(t -> esperaError(t, HttpStatus.FORBIDDEN, "CERTIFICADO_NO_AUTORIZADO"));
  }

  @Test
  void unaFirmaInvalidaSeRegistraConSuCodigo() {
    ana.rol = Cuenta.Rol.ADMIN;
    previoDe(ana);
    when(certificados.comprobarDesafio(anyString(), anyString(), any())).thenThrow(new ErrorNegocio(HttpStatus.UNPROCESSABLE_ENTITY, "CERTIFICADO_VENCIDO", "vencido"));
    assertThatThrownBy(() -> servicio.segundoFactor("token-previo", "cert", "firma")).satisfies(t -> esperaError(t, HttpStatus.UNPROCESSABLE_ENTITY, "CERTIFICADO_VENCIDO"));
    assertThat(eventoGuardado().detalle).isEqualTo("CERTIFICADO_VENCIDO");
  }

  @Test
  void unUsuarioNormalNoPuedeUsarElSegundoFactor() {
    previoDe(ana); // rol USUARIO
    assertThatThrownBy(() -> servicio.segundoFactor("token-previo", "cert", "firma")).satisfies(t -> esperaError(t, HttpStatus.FORBIDDEN, "ACCESO_DENEGADO"));
    verify(certificados, never()).comprobarDesafio(any(), any(), any());
  }

  // --- Contraseña y registro ---

  @Test
  void cambiarLaClaveExigeLaActual() {
    assertThatThrownBy(() -> servicio.cambiarClave(ana.id, "incorrecta", "Nueva2026*")).satisfies(t -> esperaError(t, HttpStatus.UNPROCESSABLE_ENTITY, "CLAVE_INCORRECTA"));
  }

  @Test
  void laNuevaClaveDebeSerDistinta() {
    assertThatThrownBy(() -> servicio.cambiarClave(ana.id, CLAVE, CLAVE)).satisfies(t -> esperaError(t, HttpStatus.UNPROCESSABLE_ENTITY, "CLAVE_REPETIDA"));
  }

  @Test
  void cambiarLaClaveGuardaElNuevoHashYQuitaLaObligacion() {
    ana.debeCambiarClave = true;
    servicio.cambiarClave(ana.id, CLAVE, "Nueva2026*");
    assertThat(claves.matches("Nueva2026*", ana.claveHash)).isTrue();
    assertThat(ana.claveHash).doesNotContain("Nueva2026*");
    assertThat(ana.debeCambiarClave).isFalse();
    assertThat(eventoGuardado().accion).isEqualTo("CLAVE_CAMBIADA");
  }

  @Test
  void unaCuentaInactivaNoPuedeCambiarLaClave() {
    ana.estado = Cuenta.Estado.SUSPENDIDA;
    assertThatThrownBy(() -> servicio.cambiarClave(ana.id, CLAVE, "Nueva2026*")).satisfies(t -> esperaError(t, HttpStatus.UNAUTHORIZED, "SESION_EXPIRADA"));
  }

  private static Peticiones.Registro registro() {
    return new Peticiones.Registro(" Luis ", " Mora ", "1710034065", " LUIS@Correo.ec ", CLAVE);
  }

  @Test
  void registrarGuardaLaCuentaInactivaConClaveCifradaYEmiteElCodigo() {
    servicio.registrar(registro());
    var c = ArgumentCaptor.forClass(Cuenta.class);
    verify(cuentas).saveAndFlush(c.capture());
    Cuenta nueva = c.getValue();
    assertThat(nueva.correo).isEqualTo("luis@correo.ec");
    assertThat(nueva.nombres).isEqualTo("Luis");
    assertThat(nueva.estado).isEqualTo(Cuenta.Estado.INACTIVA);
    assertThat(nueva.rol).isEqualTo(Cuenta.Rol.USUARIO);
    assertThat(nueva.claveHash).startsWith("$2").isNotEqualTo(CLAVE);
    verify(codigos).emitir(nueva, Codigo.Proposito.REGISTRO, "luis@correo.ec");
  }

  @Test
  void noSeRegistraUnCorreoNiUnaCedulaRepetidos() {
    when(cuentas.existsByCorreo("luis@correo.ec")).thenReturn(true);
    assertThatThrownBy(() -> servicio.registrar(registro())).satisfies(t -> esperaError(t, HttpStatus.CONFLICT, "CORREO_REGISTRADO"));
    when(cuentas.existsByCorreo("luis@correo.ec")).thenReturn(false);
    when(cuentas.existsByCedula("1710034065")).thenReturn(true);
    assertThatThrownBy(() -> servicio.registrar(registro())).satisfies(t -> esperaError(t, HttpStatus.CONFLICT, "CEDULA_REGISTRADA"));
    verify(cuentas, never()).saveAndFlush(any());
  }

  @Test
  void verificarConElCodigoCorrectoActivaLaCuenta() {
    ana.estado = Cuenta.Estado.INACTIVA;
    when(codigos.consumir(ana, Codigo.Proposito.REGISTRO, "123456")).thenReturn("ana@correo.ec");
    assertThat(servicio.verificar("ana@correo.ec", "123456")).isTrue();
    assertThat(ana.estado).isEqualTo(Cuenta.Estado.ACTIVA);
    assertThat(ana.correoVerificado).isTrue();
  }

  @Test
  void verificarConUnCodigoMaloODeUnaCuentaYaActivaNoHaceNada() {
    ana.estado = Cuenta.Estado.INACTIVA;
    assertThat(servicio.verificar("ana@correo.ec", "000000")).isFalse();
    assertThat(ana.estado).isEqualTo(Cuenta.Estado.INACTIVA);
    ana.estado = Cuenta.Estado.ACTIVA;
    assertThat(servicio.verificar("ana@correo.ec", "123456")).isFalse();
    assertThat(servicio.verificar("nadie@correo.ec", "123456")).isFalse();
  }

  @Test
  void reenviarNuncaRevelaSiLaCuentaExisteNiSiHayQueEsperar() {
    servicio.reenviar("nadie@correo.ec"); // no existe: sin error
    ana.estado = Cuenta.Estado.INACTIVA;
    doThrow(new ErrorNegocio(HttpStatus.TOO_MANY_REQUESTS, "ESPERE", "espere")).when(codigos).emitir(any(), any(), anyString());
    servicio.reenviar("ana@correo.ec"); // debe esperar: sin error
    verify(codigos).emitir(ana, Codigo.Proposito.REGISTRO, "ana@correo.ec"); // lo intentó y absorbió la espera
    verify(eventos, never()).save(any());
  }

  @Test
  void reenviarNoHaceNadaConUnaCuentaYaActiva() {
    servicio.reenviar("ana@correo.ec");
    verify(codigos, never()).emitir(any(), any(), anyString());
  }
}
