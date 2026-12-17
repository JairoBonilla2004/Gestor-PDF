package ec.integrasign.auth.comun;

import org.springframework.http.HttpStatus;

/** Error esperado, con un mensaje que se puede mostrar al usuario. */
public class ErrorNegocio extends RuntimeException {
  private final HttpStatus estado;
  private final String codigo;

  public ErrorNegocio(HttpStatus estado, String codigo, String mensaje) {
    super(mensaje);
    this.estado = estado;
    this.codigo = codigo;
  }
  public HttpStatus estado() { return estado; }
  public String codigo() { return codigo; }
}
