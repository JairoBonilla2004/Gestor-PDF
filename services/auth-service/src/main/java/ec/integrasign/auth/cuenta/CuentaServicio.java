package ec.integrasign.auth.cuenta;

import ec.integrasign.auth.acceso.AccesoServicio;
import ec.integrasign.auth.acceso.Peticiones;
import ec.integrasign.auth.comun.Ajustes;
import ec.integrasign.auth.comun.ErrorNegocio;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CuentaServicio implements ApplicationRunner {
  private final CuentaRepositorio cuentas;
  private final EventoRepositorio eventos;
  private final PasswordEncoder claves;
  private final Ajustes ajustes;

  public CuentaServicio(CuentaRepositorio cuentas, EventoRepositorio eventos, PasswordEncoder claves, Ajustes ajustes) {
    this.cuentas = cuentas;
    this.eventos = eventos;
    this.claves = claves;
    this.ajustes = ajustes;
  }

  /** Crea el Administrador inicial; si ya existe, solo actualiza el certificado autorizado. */
  @Override
  @Transactional
  public void run(ApplicationArguments args) {
    String correo = AccesoServicio.normalizar(ajustes.adminCorreo());
    Cuenta a = cuentas.findByCorreo(correo).orElseGet(() -> {
      Cuenta n = new Cuenta();
      n.nombres = "Administrador";
      n.apellidos = "IntegraSign";
      n.correo = correo;
      n.claveHash = claves.encode(ajustes.adminClaveInicial());
      n.rol = Cuenta.Rol.ADMIN;
      n.estado = Cuenta.Estado.ACTIVA;
      n.correoVerificado = true;
      n.debeCambiarClave = true;
      return n;
    });
    if (a.rol != Cuenta.Rol.ADMIN) throw new IllegalStateException("ADMIN_CORREO pertenece a una cuenta de usuario");
    a.certificadoSha256 = ajustes.adminCertSha256();
    cuentas.save(a);
  }

  @Transactional(readOnly = true)
  public List<CuentaDto> listar() {
    return cuentas.findByRolOrderByCreadaEnDesc(Cuenta.Rol.USUARIO).stream().map(CuentaDto::de).toList();
  }
  @Transactional(readOnly = true)
  public Map<String, Long> resumen() {
    var u = Cuenta.Rol.USUARIO;
    return Map.of("activas", cuentas.countByRolAndEstado(u, Cuenta.Estado.ACTIVA),
        "suspendidas", cuentas.countByRolAndEstado(u, Cuenta.Estado.SUSPENDIDA),
        "sinVerificar", cuentas.countByRolAndEstado(u, Cuenta.Estado.INACTIVA));
  }

  @Transactional
  public CuentaDto corregir(UUID id, Peticiones.Correccion p, String actor) {
    Cuenta c = usuario(id);
    String correo = AccesoServicio.normalizar(p.correo());
    if (!correo.equals(c.correo) && cuentas.existsByCorreo(correo))
      throw new ErrorNegocio(HttpStatus.CONFLICT, "CORREO_REGISTRADO", "Ya existe una cuenta con ese correo");
    if (!p.cedula().equals(c.cedula) && cuentas.existsByCedula(p.cedula()))
      throw new ErrorNegocio(HttpStatus.CONFLICT, "CEDULA_REGISTRADA", "Ya existe una cuenta con esa cédula");
    c.nombres = p.nombres().trim();
    c.apellidos = p.apellidos().trim();
    c.cedula = p.cedula();
    c.correo = correo;
    eventos.save(new Evento(c.id, actor, "CUENTA_CORREGIDA", null));
    return CuentaDto.de(c);
  }
  @Transactional
  public CuentaDto suspender(UUID id, String actor) {
    Cuenta c = usuario(id);
    c.estado = Cuenta.Estado.SUSPENDIDA;
    eventos.save(new Evento(c.id, actor, "CUENTA_SUSPENDIDA", null));
    return CuentaDto.de(c);
  }
  /** Quien nunca verificó su correo vuelve a INACTIVA: reactivar no sustituye la verificación (RN-01). */
  @Transactional
  public CuentaDto reactivar(UUID id, String actor) {
    Cuenta c = usuario(id);
    c.estado = c.correoVerificado ? Cuenta.Estado.ACTIVA : Cuenta.Estado.INACTIVA;
    eventos.save(new Evento(c.id, actor, "CUENTA_REACTIVADA", null));
    return CuentaDto.de(c);
  }
  private Cuenta usuario(UUID id) {
    return cuentas.bloquearPorId(id).filter(c -> c.rol == Cuenta.Rol.USUARIO)
        .orElseThrow(() -> new ErrorNegocio(HttpStatus.NOT_FOUND, "NO_EXISTE", "La cuenta no existe"));
  }
}
