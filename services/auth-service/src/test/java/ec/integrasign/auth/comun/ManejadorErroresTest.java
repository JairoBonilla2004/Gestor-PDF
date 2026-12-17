package ec.integrasign.auth.comun;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.converter.HttpMessageNotReadableException;

class ManejadorErroresTest {
  private final ManejadorErrores manejador = new ManejadorErrores();

  @Test
  void unErrorDeNegocioConservaSuEstadoCodigoYMensaje() {
    var r = manejador.negocio(new ErrorNegocio(HttpStatus.CONFLICT, "X", "mensaje para la persona"));
    assertThat(r.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
    assertThat(r.getBody()).containsEntry("codigo", "X").containsEntry("mensaje", "mensaje para la persona");
  }

  @Test
  void unDuplicadoNoRevelaCualCampoChoco() {
    var r = manejador.duplicado(new DataIntegrityViolationException("duplicate key value violates unique constraint cuenta_correo_key"));
    assertThat(r.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
    assertThat(r.getBody().toString()).doesNotContain("cuenta_correo_key");
  }

  @Test
  void unErrorInesperadoNoFiltraSuMensajeAlCliente() {
    var r = manejador.otros(new IllegalStateException("password=secreta jdbc:postgresql://interno"));
    assertThat(r.getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
    assertThat(r.getBody()).containsEntry("codigo", "ERROR_INTERNO");
    assertThat(r.getBody().toString()).doesNotContain("secreta").doesNotContain("jdbc");
  }

  @Test
  void unCuerpoIlegibleEsUnaPeticionInvalida() {
    var r = manejador.ilegible(new HttpMessageNotReadableException("json roto", (org.springframework.http.HttpInputMessage) null));
    assertThat(r.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    assertThat(r.getBody()).containsEntry("codigo", "DATOS_INVALIDOS");
  }
}
