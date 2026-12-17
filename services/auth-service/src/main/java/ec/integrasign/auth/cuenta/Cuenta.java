package ec.integrasign.auth.cuenta;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "cuenta")
public class Cuenta {
  public enum Rol { USUARIO, ADMIN }
  public enum Estado { INACTIVA, ACTIVA, SUSPENDIDA }

  @Id public UUID id = UUID.randomUUID();
  public String nombres;
  public String apellidos;
  public String cedula;
  public String correo;
  public String claveHash;
  @Enumerated(EnumType.STRING) public Rol rol = Rol.USUARIO;
  @Enumerated(EnumType.STRING) public Estado estado = Estado.INACTIVA;
  public boolean correoVerificado;
  public int intentosFallidos;
  public Instant bloqueadaHasta;
  public boolean debeCambiarClave;
  @Column(name = "certificado_sha256") public String certificadoSha256;
  public Instant ultimoIngreso;
  public Instant creadaEn = Instant.now();

  public String nombreCompleto() { return nombres + " " + apellidos; }
}
