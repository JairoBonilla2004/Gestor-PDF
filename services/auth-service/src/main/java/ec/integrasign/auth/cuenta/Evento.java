package ec.integrasign.auth.cuenta;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

/** Bitácora de cuentas. */
@Entity
@Table(name = "evento_cuenta")
public class Evento {
  @Id public UUID id = UUID.randomUUID();
  public UUID cuentaId;
  public String actor;
  public String accion;
  public String detalle;
  public Instant fecha = Instant.now();

  protected Evento() {}
  public Evento(UUID cuentaId, String actor, String accion, String detalle) {
    this.cuentaId = cuentaId;
    this.actor = actor;
    this.accion = accion;
    this.detalle = detalle;
  }
}
