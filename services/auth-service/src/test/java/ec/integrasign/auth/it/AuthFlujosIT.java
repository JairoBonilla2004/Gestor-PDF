package ec.integrasign.auth.it;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;

import ec.integrasign.auth.apoyo.Certificados;
import ec.integrasign.auth.apoyo.Llaves;
import ec.integrasign.auth.correo.CorreoServicio;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Integración del servicio completo: filtros de seguridad, controladores, JPA y PostgreSQL reales (Testcontainers).
 * Solo el envío de correo está simulado, para poder leer los códigos.
 */
@Testcontainers
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class AuthFlujosIT {
  static final String CLAVE = "Segura2026*";
  static final String ADMIN_CORREO = "admin@integrasign.ec";
  static final String ADMIN_CLAVE = "Inicial2026*";
  static final Certificados CERT_ADMIN = Certificados.vigente();
  static Llaves llaves;
  static final AtomicInteger contador = new AtomicInteger();

  @Container
  static final PostgreSQLContainer<?> BD = new PostgreSQLContainer<>("postgres:17-alpine");

  @BeforeAll
  static void llaves() throws IOException {
    Path dir = Files.createTempDirectory("llaves-it");
    llaves = Llaves.enDirectorio(dir);
  }

  @DynamicPropertySource
  static void propiedades(DynamicPropertyRegistry r) throws IOException {
    if (llaves == null) llaves();
    r.add("DB_URL", BD::getJdbcUrl);
    r.add("DB_USER", BD::getUsername);
    r.add("DB_PASSWORD", BD::getPassword);
    r.add("SMTP_HOST", () -> "localhost");
    r.add("SMTP_PORT", () -> "2525");
    r.add("SMTP_FROM", () -> "IntegraSign <no-responder@integrasign.local>");
    r.add("OTP_PEPPER", () -> "pepper-de-integracion");
    r.add("ADMIN_CORREO", () -> ADMIN_CORREO);
    r.add("ADMIN_CLAVE_INICIAL", () -> ADMIN_CLAVE);
    r.add("ADMIN_CERT_SHA256", CERT_ADMIN::huella);
    r.add("JWT_PRIVADA", llaves.privada::toString);
    r.add("JWT_PUBLICA", llaves.publica::toString);
  }

  @Autowired TestRestTemplate http;
  @Autowired JdbcTemplate bd;
  @MockitoBean CorreoServicio servicioCorreo;

  static String hashClaveInicialAdmin;

  /** Las pruebas del administrador cambian su clave: se guarda el estado inicial y se restaura después de cada una. */
  @BeforeEach
  void guardarEstadoDelAdmin() {
    if (hashClaveInicialAdmin == null)
      hashClaveInicialAdmin = bd.queryForObject("select clave_hash from cuenta where correo = ?", String.class, ADMIN_CORREO);
  }
  @AfterEach
  void restaurarAlAdmin() {
    bd.update("update cuenta set clave_hash = ?, debe_cambiar_clave = true, intentos_fallidos = 0, bloqueada_hasta = null where correo = ?", hashClaveInicialAdmin, ADMIN_CORREO);
  }

  // --- utilidades ---

  @SuppressWarnings({"unchecked", "rawtypes"})
  private ResponseEntity<Map<String, Object>> pedir(HttpMethod metodo, String ruta, Object cuerpo, String token) {
    HttpHeaders h = new HttpHeaders();
    h.setContentType(org.springframework.http.MediaType.APPLICATION_JSON);
    if (token != null) h.setBearerAuth(token);
    return (ResponseEntity) http.exchange(ruta, metodo, new HttpEntity<>(cuerpo, h), Map.class);
  }
  private ResponseEntity<Map<String, Object>> post(String ruta, Object cuerpo) { return pedir(HttpMethod.POST, ruta, cuerpo, null); }

  /** Una cédula con dígito verificador correcto y distinta en cada llamada. */
  private static String cedulaNueva() {
    int n = 100000 + contador.incrementAndGet();
    String base = "17" + (n % 6) + String.format("%06d", n);
    int s = 0;
    for (int i = 0; i < 9; i++) { int v = (base.charAt(i) - '0') * (i % 2 == 0 ? 2 : 1); s += v > 9 ? v - 9 : v; }
    return base + (10 - s % 10) % 10;
  }
  private static String correoNuevo() { return "usuario" + System.nanoTime() + "@correo.ec"; }

  private Map<String, Object> datosRegistro(String correo, String cedula, String clave) {
    return Map.of("nombres", "Ana", "apellidos", "Prueba", "cedula", cedula, "correo", correo, "clave", clave);
  }
  /** El código que el servicio "envió" por correo a esa dirección. */
  private String codigoEnviadoA(String destino) {
    var c = ArgumentCaptor.forClass(String.class);
    verify(servicioCorreo, atLeastOnce()).enviarCodigo(eq(destino), anyString(), c.capture());
    List<String> todos = c.getAllValues();
    return todos.get(todos.size() - 1);
  }
  private String registrarYActivar(String correo) {
    assertThat(post("/api/auth/registro", datosRegistro(correo, cedulaNueva(), CLAVE)).getStatusCode()).isEqualTo(HttpStatus.CREATED);
    var v = post("/api/auth/verificar", Map.of("correo", correo, "codigo", codigoEnviadoA(correo)));
    assertThat(v.getStatusCode()).isEqualTo(HttpStatus.OK);
    return correo;
  }
  private String tokenDeUsuario(String correo) {
    var r = post("/api/auth/login", Map.of("correo", correo, "clave", CLAVE));
    assertThat(r.getStatusCode()).isEqualTo(HttpStatus.OK);
    return (String) r.getBody().get("token");
  }
  private String tokenAdminInicial() {
    var p1 = post("/api/auth/login", Map.of("correo", ADMIN_CORREO, "clave", ADMIN_CLAVE));
    assertThat(p1.getBody()).containsEntry("requiere", "CERTIFICADO");
    String previo = (String) p1.getBody().get("tokenPrevio");
    var p2 = post("/api/auth/certificado", Map.of("tokenPrevio", previo, "certificado", CERT_ADMIN.enBase64(), "firma", CERT_ADMIN.firmar("integrasign-acceso:" + previo)));
    assertThat(p2.getStatusCode()).isEqualTo(HttpStatus.OK);
    return (String) p2.getBody().get("token");
  }

  // --- pruebas ---

  @Test
  void laSaludRespondeSinSesion() {
    var r = pedir(HttpMethod.GET, "/api/auth/salud", null, null);
    assertThat(r.getStatusCode()).isEqualTo(HttpStatus.OK);
    assertThat(r.getBody()).containsEntry("estado", "ok");
  }

  @Test
  @SuppressWarnings("unchecked")
  void registroActivacionEIngresoDeUnUsuario() {
    String correo = correoNuevo();
    registrarYActivar(correo);
    String token = tokenDeUsuario(correo);
    var renovada = pedir(HttpMethod.POST, "/api/cuentas/yo/renovar", null, token);
    assertThat(renovada.getStatusCode()).isEqualTo(HttpStatus.OK);
    Map<String, Object> cuenta = (Map<String, Object>) renovada.getBody().get("cuenta");
    assertThat(cuenta).containsEntry("correo", correo).containsEntry("rol", "USUARIO").doesNotContainKey("claveHash");
  }

  @Test
  void unaCuentaSinVerificarNoPuedeIngresar() {
    String correo = correoNuevo();
    post("/api/auth/registro", datosRegistro(correo, cedulaNueva(), CLAVE));
    var r = post("/api/auth/login", Map.of("correo", correo, "clave", CLAVE));
    assertThat(r.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    assertThat(r.getBody()).containsEntry("codigo", "CORREO_SIN_VERIFICAR");
  }

  @Test
  void laContraseñaSeGuardaConBcryptYElCodigoComoResumen() {
    String correo = correoNuevo();
    registrarYActivar(correo);
    String hash = bd.queryForObject("select clave_hash from cuenta where correo = ?", String.class, correo);
    assertThat(hash).startsWith("$2a$12$").doesNotContain(CLAVE);
    List<String> codigos = bd.queryForList("select codigo_hash from codigo_verificacion where correo_destino = ?", String.class, correo);
    assertThat(codigos).isNotEmpty().allSatisfy(c -> assertThat(c).matches("[0-9a-f]{64}"));
  }

  @Test
  void rechazaCorreoRepetidoCedulaInvalidaYClaveDebil() {
    String correo = correoNuevo();
    registrarYActivar(correo);
    var repetido = post("/api/auth/registro", datosRegistro(correo, cedulaNueva(), CLAVE));
    assertThat(repetido.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
    assertThat(repetido.getBody()).containsEntry("codigo", "CORREO_REGISTRADO");

    var cedulaMala = post("/api/auth/registro", datosRegistro(correoNuevo(), "1710034066", CLAVE));
    assertThat(cedulaMala.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    assertThat(cedulaMala.getBody()).containsEntry("codigo", "DATOS_INVALIDOS");
    assertThat(String.valueOf(cedulaMala.getBody().get("mensaje"))).contains("La cédula no es válida");

    var debil = post("/api/auth/registro", datosRegistro(correoNuevo(), cedulaNueva(), "debil"));
    assertThat(debil.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    assertThat(debil.getBody()).containsEntry("codigo", "DATOS_INVALIDOS");
  }

  @Test
  void cincoCodigosIncorrectosInutilizanElCodigoVerdadero() {
    String correo = correoNuevo();
    post("/api/auth/registro", datosRegistro(correo, cedulaNueva(), CLAVE));
    String bueno = codigoEnviadoA(correo);
    String malo = bueno.equals("000000") ? "111111" : "000000";
    for (int i = 0; i < 5; i++)
      assertThat(post("/api/auth/verificar", Map.of("correo", correo, "codigo", malo)).getStatusCode()).isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
    assertThat(post("/api/auth/verificar", Map.of("correo", correo, "codigo", bueno)).getStatusCode()).isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
  }

  @Test
  void cincoFallosBloqueanLaCuentaIncluidaLaClaveCorrecta() {
    String correo = registrarYActivar(correoNuevo());
    for (int i = 0; i < 5; i++)
      assertThat(post("/api/auth/login", Map.of("correo", correo, "clave", "Mala2026*")).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    var bloqueada = post("/api/auth/login", Map.of("correo", correo, "clave", CLAVE));
    assertThat(bloqueada.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
    assertThat(bloqueada.getBody()).containsEntry("codigo", "BLOQUEO_TEMPORAL");
  }

  @Test
  void elMensajeEsIgualParaCuentaInexistenteYClaveIncorrecta() {
    String correo = registrarYActivar(correoNuevo());
    var a = post("/api/auth/login", Map.of("correo", "no-existe@correo.ec", "clave", CLAVE));
    var b = post("/api/auth/login", Map.of("correo", correo, "clave", "Mala2026*"));
    assertThat(a.getStatusCode()).isEqualTo(b.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    assertThat(a.getBody()).isEqualTo(b.getBody());
  }

  @Test
  void lasRutasPrivadasExigenUnaSesionValida() {
    assertThat(pedir(HttpMethod.GET, "/api/cuentas", null, null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    assertThat(pedir(HttpMethod.GET, "/api/cuentas", null, "esto.no.es-un-token").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
  }

  @Test
  void unTokenFirmadoConOtraLlaveSeRechaza() {
    String correo = registrarYActivar(correoNuevo());
    String valido = tokenDeUsuario(correo);
    String[] partes = valido.split("\\.");
    // Se conserva el contenido y se cambia la firma por una hecha con otra llave
    String firmaAjena = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(
        java.util.Base64.getDecoder().decode(Certificados.firmar(partes[0] + "." + partes[1], Llaves.nuevoPar().getPrivate())));
    String falso = partes[0] + "." + partes[1] + "." + firmaAjena;
    assertThat(pedir(HttpMethod.POST, "/api/cuentas/yo/renovar", null, falso).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
  }

  @Test
  void elTokenPrevioDelAdminNoSirveComoSesion() {
    var p1 = post("/api/auth/login", Map.of("correo", ADMIN_CORREO, "clave", ADMIN_CLAVE));
    String previo = (String) p1.getBody().get("tokenPrevio");
    assertThat(pedir(HttpMethod.GET, "/api/cuentas", null, previo).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
  }

  @Test
  void unUsuarioNoPuedeUsarLasFuncionesDelAdminYQuedaRegistrado() {
    String correo = registrarYActivar(correoNuevo());
    var r = pedir(HttpMethod.GET, "/api/cuentas", null, tokenDeUsuario(correo));
    assertThat(r.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    assertThat(r.getBody()).containsEntry("codigo", "ACCESO_DENEGADO");
    Integer registros = bd.queryForObject("select count(*) from evento_cuenta where accion = 'ACCESO_DENEGADO' and actor = ?", Integer.class, correo);
    assertThat(registros).isEqualTo(1);
  }

  @Test
  void elAdministradorEntraConContraseñaYCertificadoYDebeCambiarLaClaveInicial() {
    String token = tokenAdminInicial();
    // Con la clave inicial solo puede cambiarla: el resto está vedado
    assertThat(pedir(HttpMethod.GET, "/api/cuentas", null, token).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    var cambio = pedir(HttpMethod.POST, "/api/cuentas/yo/clave", Map.of("actual", ADMIN_CLAVE, "nueva", "Definitiva2026*"), token);
    assertThat(cambio.getStatusCode()).isEqualTo(HttpStatus.OK);
    String sesion = (String) cambio.getBody().get("token");
    HttpHeaders h = new HttpHeaders();
    h.setBearerAuth(sesion);
    var lista = http.exchange("/api/cuentas", HttpMethod.GET, new HttpEntity<>(h), List.class);
    assertThat(lista.getStatusCode()).isEqualTo(HttpStatus.OK);
    assertThat(lista.getBody()).isNotNull(); // lista de usuarios; el admin no figura en ella
  }

  @Test
  void unCertificadoDeOtraPersonaNoAbreLaCuentaDelAdmin() {
    var p1 = post("/api/auth/login", Map.of("correo", ADMIN_CORREO, "clave", ADMIN_CLAVE));
    String previo = (String) p1.getBody().get("tokenPrevio");
    Certificados ajeno = Certificados.vigente();
    var r = post("/api/auth/certificado", Map.of("tokenPrevio", previo, "certificado", ajeno.enBase64(), "firma", ajeno.firmar("integrasign-acceso:" + previo)));
    assertThat(r.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    assertThat(r.getBody()).containsEntry("codigo", "CERTIFICADO_NO_AUTORIZADO");
  }

  @Test
  void unCertificadoVencidoOLaFirmaDeOtroDesafioSeRechazan() {
    var p1 = post("/api/auth/login", Map.of("correo", ADMIN_CORREO, "clave", ADMIN_CLAVE));
    String previo = (String) p1.getBody().get("tokenPrevio");
    Certificados vencido = Certificados.vencido();
    var a = post("/api/auth/certificado", Map.of("tokenPrevio", previo, "certificado", vencido.enBase64(), "firma", vencido.firmar("integrasign-acceso:" + previo)));
    assertThat(a.getStatusCode()).isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
    assertThat(a.getBody()).containsEntry("codigo", "CERTIFICADO_VENCIDO");
    var b = post("/api/auth/certificado", Map.of("tokenPrevio", previo, "certificado", CERT_ADMIN.enBase64(), "firma", CERT_ADMIN.firmar("otro desafio")));
    assertThat(b.getBody()).containsEntry("codigo", "CERTIFICADO_INVALIDO");
  }

  @Test
  void elAdministradorSeCreaUnaSolaVezYConElCertificadoAutorizado() {
    assertThat(bd.queryForObject("select count(*) from cuenta where rol = 'ADMIN'", Integer.class)).isEqualTo(1);
    assertThat(bd.queryForObject("select certificado_sha256 from cuenta where correo = ?", String.class, ADMIN_CORREO)).isEqualTo(CERT_ADMIN.huella());
  }

  /** El administrador con sesión completa: entra con la clave inicial y la cambia. Cada prueba restaura su estado al terminar. */
  private String sesionAdmin() {
    String inicial = tokenAdminInicial();
    var cambio = pedir(HttpMethod.POST, "/api/cuentas/yo/clave", Map.of("actual", ADMIN_CLAVE, "nueva", "Definitiva2026*"), inicial);
    assertThat(cambio.getStatusCode()).isEqualTo(HttpStatus.OK);
    return (String) cambio.getBody().get("token");
  }
  private String idDe(String correo) { return bd.queryForObject("select id::text from cuenta where correo = ?", String.class, correo); }

  @Test
  void elAdminCorrigeSuspendeYReactivaUnaCuentaYTodoQuedaRegistrado() {
    String correo = registrarYActivar(correoNuevo());
    String admin = sesionAdmin(), id = idDe(correo);

    var suspendida = pedir(HttpMethod.POST, "/api/cuentas/" + id + "/suspender", null, admin);
    assertThat(suspendida.getBody()).containsEntry("estado", "SUSPENDIDA");
    assertThat(post("/api/auth/login", Map.of("correo", correo, "clave", CLAVE)).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);

    var reactivada = pedir(HttpMethod.POST, "/api/cuentas/" + id + "/reactivar", null, admin);
    assertThat(reactivada.getBody()).containsEntry("estado", "ACTIVA");
    assertThat(post("/api/auth/login", Map.of("correo", correo, "clave", CLAVE)).getStatusCode()).isEqualTo(HttpStatus.OK);

    var corregida = pedir(HttpMethod.PUT, "/api/cuentas/" + id, Map.of("nombres", "Ana María", "apellidos", "Corregida", "cedula", cedulaNueva(), "correo", correo), admin);
    assertThat(corregida.getStatusCode()).isEqualTo(HttpStatus.OK);
    assertThat(corregida.getBody()).containsEntry("nombres", "Ana María");

    List<String> acciones = bd.queryForList("select accion from evento_cuenta where cuenta_id = ?::uuid and accion like 'CUENTA_%'", String.class, id);
    assertThat(acciones).contains("CUENTA_SUSPENDIDA", "CUENTA_REACTIVADA", "CUENTA_CORREGIDA");
  }

  @Test
  void elAdminNoPuedeSuspenderAOtroAdminNiUnaCuentaInexistente() {
    String admin = sesionAdmin();
    var otroAdmin = pedir(HttpMethod.POST, "/api/cuentas/" + idDe(ADMIN_CORREO) + "/suspender", null, admin);
    assertThat(otroAdmin.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    var inexistente = pedir(HttpMethod.POST, "/api/cuentas/" + java.util.UUID.randomUUID() + "/suspender", null, admin);
    assertThat(inexistente.getBody()).containsEntry("codigo", "NO_EXISTE");
  }

  @Test
  void elResumenDelAdminCuentaLasCuentasPorEstado() {
    registrarYActivar(correoNuevo());
    var r = pedir(HttpMethod.GET, "/api/cuentas/resumen", null, sesionAdmin());
    assertThat(r.getStatusCode()).isEqualTo(HttpStatus.OK);
    assertThat(((Number) r.getBody().get("activas")).longValue()).isGreaterThanOrEqualTo(1);
  }

  @Test
  void cambiarElCorreoExigeConfirmarConUnCodigoEnviadoAlNuevo() {
    String actual = registrarYActivar(correoNuevo()), nuevo = correoNuevo();
    String token = tokenDeUsuario(actual);
    assertThat(pedir(HttpMethod.POST, "/api/cuentas/yo/correo", Map.of("correo", nuevo), token).getStatusCode()).isEqualTo(HttpStatus.OK);
    // Hasta confirmar se conserva el correo anterior
    assertThat(bd.queryForObject("select count(*) from cuenta where correo = ?", Integer.class, actual)).isEqualTo(1);

    var mal = pedir(HttpMethod.POST, "/api/cuentas/yo/correo/confirmar", Map.of("codigo", "000000".equals(codigoEnviadoA(nuevo)) ? "111111" : "000000"), token);
    assertThat(mal.getBody()).containsEntry("codigo", "CODIGO_INVALIDO");
    var bien = pedir(HttpMethod.POST, "/api/cuentas/yo/correo/confirmar", Map.of("codigo", codigoEnviadoA(nuevo)), token);
    assertThat(bien.getStatusCode()).isEqualTo(HttpStatus.OK);
    assertThat(bd.queryForObject("select count(*) from cuenta where correo = ?", Integer.class, nuevo)).isEqualTo(1);
    assertThat(post("/api/auth/login", Map.of("correo", nuevo, "clave", CLAVE)).getStatusCode()).isEqualTo(HttpStatus.OK);
  }

  @Test
  void noSePuedeCambiarElCorreoAUnoYaRegistrado() {
    String a = registrarYActivar(correoNuevo()), b = registrarYActivar(correoNuevo());
    var r = pedir(HttpMethod.POST, "/api/cuentas/yo/correo", Map.of("correo", b), tokenDeUsuario(a));
    assertThat(r.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
  }
}
