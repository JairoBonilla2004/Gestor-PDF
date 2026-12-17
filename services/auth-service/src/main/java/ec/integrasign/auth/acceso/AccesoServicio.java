package ec.integrasign.auth.acceso;

import ec.integrasign.auth.comun.ErrorNegocio;
import ec.integrasign.auth.cuenta.*;
import ec.integrasign.auth.seguridad.CertificadoServicio;
import ec.integrasign.auth.seguridad.Tokens;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AccesoServicio {
  static final int MAX_FALLOS = 5;
  static final Duration BLOQUEO = Duration.ofMinutes(5);

  private final CuentaRepositorio cuentas;
  private final EventoRepositorio eventos;
  private final CodigoServicio codigos;
  private final PasswordEncoder claves;
  private final Tokens tokens;
  private final CertificadoServicio certificados;
  private final String hashFicticio;

  public AccesoServicio(CuentaRepositorio cuentas, EventoRepositorio eventos, CodigoServicio codigos,
                        PasswordEncoder claves, Tokens tokens, CertificadoServicio certificados) {
    this.cuentas = cuentas;
    this.eventos = eventos;
    this.codigos = codigos;
    this.claves = claves;
    this.tokens = tokens;
    this.certificados = certificados;
    this.hashFicticio = claves.encode(UUID.randomUUID().toString());
  }

  public static String normalizar(String correo) { return correo.trim().toLowerCase(Locale.ROOT); }

  @Transactional
  public void registrar(Peticiones.Registro r) {
    String correo = normalizar(r.correo());
    if (cuentas.existsByCorreo(correo)) throw new ErrorNegocio(HttpStatus.CONFLICT, "CORREO_REGISTRADO", "Ya existe una cuenta con ese correo");
    if (cuentas.existsByCedula(r.cedula())) throw new ErrorNegocio(HttpStatus.CONFLICT, "CEDULA_REGISTRADA", "Ya existe una cuenta con esa cédula");
    Cuenta c = new Cuenta();
    c.nombres = r.nombres().trim();
    c.apellidos = r.apellidos().trim();
    c.cedula = r.cedula();
    c.correo = correo;
    c.claveHash = claves.encode(r.clave());
    cuentas.saveAndFlush(c);
    codigos.emitir(c, Codigo.Proposito.REGISTRO, correo);
    eventos.save(new Evento(c.id, correo, "REGISTRO", null));
  }

  @Transactional
  public boolean verificar(String correo, String codigo) {
    Cuenta c = cuentas.bloquearPorCorreo(normalizar(correo)).orElse(null);
    if (c == null || c.estado != Cuenta.Estado.INACTIVA || codigos.consumir(c, Codigo.Proposito.REGISTRO, codigo) == null) return false;
    c.estado = Cuenta.Estado.ACTIVA;
    c.correoVerificado = true;
    eventos.save(new Evento(c.id, c.correo, "CUENTA_ACTIVADA", null));
    return true;
  }

  /** La respuesta es la misma exista o no la cuenta, y aunque aún no toque reenviar. */
  @Transactional
  public void reenviar(String correo) {
    Cuenta c = cuentas.bloquearPorCorreo(normalizar(correo)).orElse(null);
    if (c == null || c.estado != Cuenta.Estado.INACTIVA || c.correoVerificado) return;
    try {
      codigos.emitir(c, Codigo.Proposito.REGISTRO, c.correo);
    } catch (ErrorNegocio espera) {
      // El código anterior sigue vigente
    }
  }

  /** noRollbackFor: los intentos fallidos deben quedar guardados aunque se lance el error. */
  @Transactional(noRollbackFor = ErrorNegocio.class)
  public Map<String, Object> ingresar(String correo, String clave) {
    Cuenta c = cuentas.bloquearPorCorreo(normalizar(correo)).orElse(null);
    if (c != null && c.bloqueadaHasta != null && c.bloqueadaHasta.isAfter(Instant.now()))
      throw new ErrorNegocio(HttpStatus.TOO_MANY_REQUESTS, "BLOQUEO_TEMPORAL", "Demasiados intentos fallidos. Intente de nuevo en unos minutos");
    boolean correcta = claves.matches(clave, c == null ? hashFicticio : c.claveHash);
    if (c == null || !correcta || c.estado == Cuenta.Estado.SUSPENDIDA) {
      if (c != null && !correcta && ++c.intentosFallidos >= MAX_FALLOS) {
        c.bloqueadaHasta = Instant.now().plus(BLOQUEO);
        c.intentosFallidos = 0;
      }
      eventos.save(new Evento(c == null ? null : c.id, "anónimo", "ACCESO_NEGADO", null));
      throw new ErrorNegocio(HttpStatus.UNAUTHORIZED, "CREDENCIALES_INVALIDAS", "No se pudo iniciar sesión. Revise sus datos");
    }
    c.intentosFallidos = 0;
    c.bloqueadaHasta = null;
    // Solo llega aquí quien conoce la contraseña, así que no se revela nada a terceros
    if (c.estado == Cuenta.Estado.INACTIVA)
      throw new ErrorNegocio(HttpStatus.FORBIDDEN, "CORREO_SIN_VERIFICAR", "Debe verificar su correo antes de ingresar");
    if (c.rol == Cuenta.Rol.ADMIN)
      return Map.of("requiere", "CERTIFICADO", "tokenPrevio", tokens.previoSegundoFactor(c), "correo", c.correo);
    return sesion(c);
  }

  @Transactional(noRollbackFor = ErrorNegocio.class)
  public Map<String, Object> segundoFactor(String tokenPrevio, String certificado, String firma) {
    Jwt previo;
    try {
      previo = tokens.leerPrevio(tokenPrevio);
    } catch (JwtException e) {
      throw new ErrorNegocio(HttpStatus.UNAUTHORIZED, "SESION_EXPIRADA", "Vuelva a ingresar su contraseña");
    }
    Cuenta c = cuentas.bloquearPorId(UUID.fromString(previo.getSubject())).orElseThrow();
    if (c.estado != Cuenta.Estado.ACTIVA || c.rol != Cuenta.Rol.ADMIN)
      throw new ErrorNegocio(HttpStatus.FORBIDDEN, "ACCESO_DENEGADO", "La cuenta no está habilitada");
    String huella;
    try {
      huella = certificados.comprobarDesafio(certificado, firma, ("integrasign-acceso:" + tokenPrevio).getBytes(StandardCharsets.UTF_8));
    } catch (ErrorNegocio e) {
      eventos.save(new Evento(c.id, c.correo, "SEGUNDO_FACTOR_NEGADO", e.codigo()));
      throw e;
    }
    if (!huella.equalsIgnoreCase(c.certificadoSha256)) {
      eventos.save(new Evento(c.id, c.correo, "SEGUNDO_FACTOR_NEGADO", "CERTIFICADO_AJENO"));
      throw new ErrorNegocio(HttpStatus.FORBIDDEN, "CERTIFICADO_NO_AUTORIZADO", "Ese certificado no está autorizado para esta cuenta");
    }
    return sesion(c);
  }

  /** Renueva la sesión solo si la cuenta sigue activa. */
  @Transactional(readOnly = true)
  public Map<String, Object> renovar(UUID id) { return respuesta(activa(id)); }

  @Transactional
  public Map<String, Object> cambiarClave(UUID id, String actual, String nueva) {
    Cuenta c = activa(id);
    if (!claves.matches(actual, c.claveHash)) throw new ErrorNegocio(HttpStatus.UNPROCESSABLE_ENTITY, "CLAVE_INCORRECTA", "La contraseña actual no es correcta");
    if (claves.matches(nueva, c.claveHash)) throw new ErrorNegocio(HttpStatus.UNPROCESSABLE_ENTITY, "CLAVE_REPETIDA", "La nueva contraseña debe ser distinta");
    c.claveHash = claves.encode(nueva);
    c.debeCambiarClave = false;
    eventos.save(new Evento(c.id, c.correo, "CLAVE_CAMBIADA", null));
    return respuesta(c);
  }

  @Transactional
  public void pedirCambioCorreo(UUID id, String nuevo) {
    Cuenta c = activa(id);
    String correo = normalizar(nuevo);
    if (cuentas.existsByCorreo(correo)) throw new ErrorNegocio(HttpStatus.CONFLICT, "CORREO_REGISTRADO", "Ya existe una cuenta con ese correo");
    codigos.emitir(c, Codigo.Proposito.CAMBIO_CORREO, correo);
  }

  @Transactional(noRollbackFor = ErrorNegocio.class)
  public Map<String, Object> confirmarCambioCorreo(UUID id, String codigo) {
    Cuenta c = cuentas.bloquearPorId(id).orElseThrow();
    String nuevo = codigos.consumir(c, Codigo.Proposito.CAMBIO_CORREO, codigo);
    if (nuevo == null) throw new ErrorNegocio(HttpStatus.UNPROCESSABLE_ENTITY, "CODIGO_INVALIDO", "El código es incorrecto o venció. Se conserva su correo anterior");
    String anterior = c.correo;
    c.correo = nuevo;
    cuentas.saveAndFlush(c);
    eventos.save(new Evento(c.id, nuevo, "CORREO_CAMBIADO", "Antes: " + anterior));
    return respuesta(c);
  }

  private Cuenta activa(UUID id) {
    return cuentas.findById(id).filter(c -> c.estado == Cuenta.Estado.ACTIVA)
        .orElseThrow(() -> new ErrorNegocio(HttpStatus.UNAUTHORIZED, "SESION_EXPIRADA", "La cuenta no está activa"));
  }
  private Map<String, Object> sesion(Cuenta c) {
    c.ultimoIngreso = Instant.now();
    eventos.save(new Evento(c.id, c.correo, "INGRESO", null));
    return respuesta(c);
  }
  private Map<String, Object> respuesta(Cuenta c) { return Map.of("token", tokens.sesion(c), "cuenta", CuentaDto.de(c)); }
}
