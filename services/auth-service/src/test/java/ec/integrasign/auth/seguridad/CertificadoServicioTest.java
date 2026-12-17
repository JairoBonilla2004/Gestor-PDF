package ec.integrasign.auth.seguridad;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ec.integrasign.auth.apoyo.Certificados;
import ec.integrasign.auth.apoyo.Llaves;
import ec.integrasign.auth.comun.ErrorNegocio;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

class CertificadoServicioTest {
  private final CertificadoServicio servicio = new CertificadoServicio();
  private static final String TEXTO = "integrasign-acceso:token-de-prueba";
  private static final byte[] DESAFIO = TEXTO.getBytes(StandardCharsets.UTF_8);

  private static void esperaError(Throwable t, String codigo) {
    assertThat(t).isInstanceOf(ErrorNegocio.class);
    ErrorNegocio e = (ErrorNegocio) t;
    assertThat(e.codigo()).isEqualTo(codigo);
    assertThat(e.estado()).isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
  }

  @Test
  void aceptaUnaFirmaCorrectaYDevuelveLaHuellaDelCertificado() {
    var c = Certificados.vigente();
    assertThat(servicio.comprobarDesafio(c.enBase64(), c.firmar(TEXTO), DESAFIO)).isEqualTo(c.huella());
  }

  @Test
  void rechazaUnCertificadoVencido() {
    var c = Certificados.vencido();
    assertThatThrownBy(() -> servicio.comprobarDesafio(c.enBase64(), c.firmar(TEXTO), DESAFIO))
        .satisfies(t -> esperaError(t, "CERTIFICADO_VENCIDO"))
        .hasMessageContaining("venció");
  }

  @Test
  void rechazaUnCertificadoQueAunNoEsValido() {
    var c = Certificados.futuro();
    assertThatThrownBy(() -> servicio.comprobarDesafio(c.enBase64(), c.firmar(TEXTO), DESAFIO))
        .satisfies(t -> esperaError(t, "CERTIFICADO_NO_VIGENTE"));
  }

  @Test
  void rechazaUnaFirmaHechaConLaLlaveDeOtraPersona() {
    var titular = Certificados.vigente();
    String ajena = Certificados.firmar(TEXTO, Llaves.nuevoPar().getPrivate());
    assertThatThrownBy(() -> servicio.comprobarDesafio(titular.enBase64(), ajena, DESAFIO))
        .satisfies(t -> esperaError(t, "CERTIFICADO_INVALIDO"));
  }

  @Test
  void rechazaUnaFirmaDeOtroDesafio() {
    var c = Certificados.vigente();
    assertThatThrownBy(() -> servicio.comprobarDesafio(c.enBase64(), c.firmar("otro texto"), DESAFIO))
        .satisfies(t -> esperaError(t, "CERTIFICADO_INVALIDO"));
  }

  @Test
  void rechazaBasuraEnLugarDeCertificado() {
    var c = Certificados.vigente();
    assertThatThrownBy(() -> servicio.comprobarDesafio("no-es-base64!!", c.firmar(TEXTO), DESAFIO))
        .satisfies(t -> esperaError(t, "CERTIFICADO_INVALIDO"));
    assertThatThrownBy(() -> servicio.comprobarDesafio("AAAA", c.firmar(TEXTO), DESAFIO))
        .satisfies(t -> esperaError(t, "CERTIFICADO_INVALIDO"));
  }

  @Test
  void rechazaUnaFirmaQueNoEsBase64() {
    var c = Certificados.vigente();
    assertThatThrownBy(() -> servicio.comprobarDesafio(c.enBase64(), "###", DESAFIO))
        .satisfies(t -> esperaError(t, "CERTIFICADO_INVALIDO"));
  }
}
