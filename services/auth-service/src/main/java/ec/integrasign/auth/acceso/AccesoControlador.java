package ec.integrasign.auth.acceso;

import ec.integrasign.auth.comun.ErrorNegocio;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AccesoControlador {
  private static final String MENSAJE = "mensaje";
  private final AccesoServicio servicio;
  public AccesoControlador(AccesoServicio servicio) { this.servicio = servicio; }

  @GetMapping("/salud") Map<String, String> salud() { return Map.of("estado", "ok"); }

  @PostMapping("/registro")
  @ResponseStatus(HttpStatus.CREATED)
  Map<String, String> registro(@Valid @RequestBody Peticiones.Registro r) {
    servicio.registrar(r);
    return Map.of(MENSAJE, "Cuenta creada. Revise su correo para activarla");
  }

  @PostMapping("/verificar")
  Map<String, String> verificar(@Valid @RequestBody Peticiones.Verificacion v) {
    if (!servicio.verificar(v.correo(), v.codigo()))
      throw new ErrorNegocio(HttpStatus.UNPROCESSABLE_ENTITY, "CODIGO_INVALIDO", "El código es incorrecto o venció. Puede pedir uno nuevo");
    return Map.of(MENSAJE, "Cuenta activada");
  }

  @PostMapping("/reenviar")
  Map<String, String> reenviar(@Valid @RequestBody Peticiones.SoloCorreo s) {
    servicio.reenviar(s.correo());
    return Map.of(MENSAJE, "Si la cuenta está pendiente, recibirá un código nuevo");
  }

  @PostMapping("/login")
  Map<String, Object> login(@Valid @RequestBody Peticiones.Login l) { return servicio.ingresar(l.correo(), l.clave()); }

  @PostMapping("/certificado")
  Map<String, Object> certificado(@Valid @RequestBody Peticiones.SegundoFactor s) {
    return servicio.segundoFactor(s.tokenPrevio(), s.certificado(), s.firma());
  }
}
