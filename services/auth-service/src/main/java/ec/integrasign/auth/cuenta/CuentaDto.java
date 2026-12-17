package ec.integrasign.auth.cuenta;

import java.time.Instant;
import java.util.UUID;

/** Vista de una cuenta: nunca incluye la contraseña ni la huella del certificado. */
public record CuentaDto(UUID id, String nombres, String apellidos, String cedula, String correo, String rol,
                        String estado, boolean debeCambiarClave, Instant ultimoIngreso) {
  public static CuentaDto de(Cuenta c) {
    return new CuentaDto(c.id, c.nombres, c.apellidos, c.cedula, c.correo, c.rol.name(), c.estado.name(),
        c.debeCambiarClave, c.ultimoIngreso);
  }
}
