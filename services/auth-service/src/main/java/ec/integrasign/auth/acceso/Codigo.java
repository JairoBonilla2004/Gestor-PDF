package ec.integrasign.auth.acceso;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "codigo_verificacion")
public class Codigo {
  public enum Proposito { REGISTRO, CAMBIO_CORREO }

  @Id public UUID id = UUID.randomUUID();
  public UUID cuentaId;
  @Enumerated(EnumType.STRING) public Proposito proposito;
  public String correoDestino;
  public String codigoHash;
  public Instant venceEn;
  public int intentos;
  public boolean usado;
  public Instant creadoEn = Instant.now();
}
