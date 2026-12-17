package ec.integrasign.auth.cuenta;

import ec.integrasign.auth.acceso.AccesoServicio;
import ec.integrasign.auth.acceso.Peticiones;
import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/cuentas")
public class CuentaControlador {
  private final AccesoServicio acceso;
  private final CuentaServicio servicio;
  public CuentaControlador(AccesoServicio acceso, CuentaServicio servicio) {
    this.acceso = acceso;
    this.servicio = servicio;
  }
  private static UUID id(Jwt jwt) { return UUID.fromString(jwt.getSubject()); }
  private static String actor(Jwt jwt) { return jwt.getClaimAsString("correo"); }

  @PostMapping("/yo/renovar") Map<String, Object> renovar(@AuthenticationPrincipal Jwt jwt) { return acceso.renovar(id(jwt)); }

  @PostMapping("/yo/clave")
  Map<String, Object> clave(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Peticiones.CambioClave p) {
    return acceso.cambiarClave(id(jwt), p.actual(), p.nueva());
  }
  @PostMapping("/yo/correo")
  Map<String, String> correo(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Peticiones.SoloCorreo p) {
    acceso.pedirCambioCorreo(id(jwt), p.correo());
    return Map.of("mensaje", "Enviamos un código a la nueva dirección");
  }
  @PostMapping("/yo/correo/confirmar")
  Map<String, Object> confirmar(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Peticiones.SoloCodigo p) {
    return acceso.confirmarCambioCorreo(id(jwt), p.codigo());
  }

  // --- Solo Administrador (ver SeguridadConfig) ---
  @GetMapping List<CuentaDto> listar() { return servicio.listar(); }
  @GetMapping("/resumen") Map<String, Long> resumen() { return servicio.resumen(); }

  @PutMapping("/{id}")
  CuentaDto corregir(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") UUID id, @Valid @RequestBody Peticiones.Correccion p) {
    return servicio.corregir(id, p, actor(jwt));
  }
  @PostMapping("/{id}/suspender")
  CuentaDto suspender(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") UUID id) { return servicio.suspender(id, actor(jwt)); }
  @PostMapping("/{id}/reactivar")
  CuentaDto reactivar(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") UUID id) { return servicio.reactivar(id, actor(jwt)); }
}
