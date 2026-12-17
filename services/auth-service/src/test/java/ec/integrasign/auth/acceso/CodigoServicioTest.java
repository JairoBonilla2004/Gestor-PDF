package ec.integrasign.auth.acceso;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import ec.integrasign.auth.comun.Ajustes;
import ec.integrasign.auth.comun.ErrorNegocio;
import ec.integrasign.auth.correo.CorreoServicio;
import ec.integrasign.auth.cuenta.Cuenta;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

class CodigoServicioTest {
  CodigoRepositorio repo = mock(CodigoRepositorio.class);
  CorreoServicio correo = mock(CorreoServicio.class);
  CodigoServicio servicio;
  Cuenta cuenta = new Cuenta();

  @BeforeEach
  void preparar() {
    servicio = new CodigoServicio(repo, correo, new Ajustes("x", "pepper-de-prueba", "x", "x", "x", "x", "x"));
    cuenta.nombres = "Ana";
    TransactionSynchronizationManager.initSynchronization();
  }
  @AfterEach
  void limpiar() { TransactionSynchronizationManager.clear(); }

  private Codigo guardado() {
    var c = ArgumentCaptor.forClass(Codigo.class);
    verify(repo).save(c.capture());
    return c.getValue();
  }
  private Codigo codigoConHash(String valor) {
    Codigo c = new Codigo();
    c.cuentaId = cuenta.id;
    c.codigoHash = servicio.resumen(valor);
    c.correoDestino = "ana@correo.ec";
    c.venceEn = Instant.now().plusSeconds(600);
    return c;
  }

  @Test
  void emitirGuardaSoloElResumenYNoElCodigo() {
    servicio.emitir(cuenta, Codigo.Proposito.REGISTRO, "ana@correo.ec");
    TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);
    var enviado = ArgumentCaptor.forClass(String.class);
    verify(correo).enviarCodigo(eq("ana@correo.ec"), eq("Ana"), enviado.capture());
    Codigo c = guardado();
    assertThat(enviado.getValue()).matches("\\d{6}");
    assertThat(c.codigoHash).isNotEqualTo(enviado.getValue()).isEqualTo(servicio.resumen(enviado.getValue())).hasSize(64);
    assertThat(c.venceEn).isBetween(Instant.now().plusSeconds(590), Instant.now().plusSeconds(610));
    verify(repo).anularAnteriores(cuenta.id, Codigo.Proposito.REGISTRO);
  }

  @Test
  void elCorreoSoloSaleSiLaTransaccionSeConfirma() {
    servicio.emitir(cuenta, Codigo.Proposito.REGISTRO, "ana@correo.ec");
    verify(correo, never()).enviarCodigo(anyString(), anyString(), anyString());
  }

  @Test
  void noPermitePedirOtroCodigoAntesDe45Segundos() {
    Codigo reciente = codigoConHash("111111");
    when(repo.findFirstByCuentaIdAndPropositoOrderByCreadoEnDesc(cuenta.id, Codigo.Proposito.REGISTRO)).thenReturn(Optional.of(reciente));
    assertThatThrownBy(() -> servicio.emitir(cuenta, Codigo.Proposito.REGISTRO, "ana@correo.ec"))
        .isInstanceOfSatisfying(ErrorNegocio.class, e -> {
          assertThat(e.codigo()).isEqualTo("ESPERE");
          assertThat(e.estado()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        });
    verify(repo, never()).save(any());
  }

  @Test
  void permitePedirOtroCodigoPasadaLaEspera() {
    Codigo viejo = codigoConHash("111111");
    viejo.creadoEn = Instant.now().minusSeconds(46);
    when(repo.findFirstByCuentaIdAndPropositoOrderByCreadoEnDesc(cuenta.id, Codigo.Proposito.REGISTRO)).thenReturn(Optional.of(viejo));
    servicio.emitir(cuenta, Codigo.Proposito.REGISTRO, "ana@correo.ec");
    assertThat(guardado()).isNotSameAs(viejo);
  }

  @Test
  void consumirConElCodigoCorrectoDevuelveElCorreoYLoMarcaUsado() {
    Codigo c = codigoConHash("123456");
    when(repo.findFirstByCuentaIdAndPropositoOrderByCreadoEnDesc(cuenta.id, Codigo.Proposito.REGISTRO)).thenReturn(Optional.of(c));
    assertThat(servicio.consumir(cuenta, Codigo.Proposito.REGISTRO, "123456")).isEqualTo("ana@correo.ec");
    assertThat(c.usado).isTrue();
  }

  @Test
  void consumirConUnCodigoIncorrectoSumaUnIntento() {
    Codigo c = codigoConHash("123456");
    when(repo.findFirstByCuentaIdAndPropositoOrderByCreadoEnDesc(cuenta.id, Codigo.Proposito.REGISTRO)).thenReturn(Optional.of(c));
    assertThat(servicio.consumir(cuenta, Codigo.Proposito.REGISTRO, "000000")).isNull();
    assertThat(c.intentos).isEqualTo(1);
    assertThat(c.usado).isFalse();
    verify(repo).save(c);
  }

  @Test
  void trasCincoIntentosYaNoSirveNiElCodigoCorrecto() {
    Codigo c = codigoConHash("123456");
    c.intentos = CodigoServicio.MAX_INTENTOS;
    when(repo.findFirstByCuentaIdAndPropositoOrderByCreadoEnDesc(cuenta.id, Codigo.Proposito.REGISTRO)).thenReturn(Optional.of(c));
    assertThat(servicio.consumir(cuenta, Codigo.Proposito.REGISTRO, "123456")).isNull();
    assertThat(c.usado).isFalse();
  }

  @Test
  void unCodigoVencidoNoSirve() {
    Codigo c = codigoConHash("123456");
    c.venceEn = Instant.now().minusSeconds(1);
    when(repo.findFirstByCuentaIdAndPropositoOrderByCreadoEnDesc(cuenta.id, Codigo.Proposito.REGISTRO)).thenReturn(Optional.of(c));
    assertThat(servicio.consumir(cuenta, Codigo.Proposito.REGISTRO, "123456")).isNull();
  }

  @Test
  void unCodigoYaUsadoNoSirveDeNuevo() {
    Codigo c = codigoConHash("123456");
    c.usado = true;
    when(repo.findFirstByCuentaIdAndPropositoOrderByCreadoEnDesc(cuenta.id, Codigo.Proposito.REGISTRO)).thenReturn(Optional.of(c));
    assertThat(servicio.consumir(cuenta, Codigo.Proposito.REGISTRO, "123456")).isNull();
  }

  @Test
  void sinCodigoEmitidoNoSePuedeConsumir() {
    when(repo.findFirstByCuentaIdAndPropositoOrderByCreadoEnDesc(any(), any())).thenReturn(Optional.empty());
    assertThat(servicio.consumir(cuenta, Codigo.Proposito.REGISTRO, "123456")).isNull();
  }

  @Test
  void elResumenDependeDelPepper() {
    var otro = new CodigoServicio(repo, correo, new Ajustes("x", "otro-pepper", "x", "x", "x", "x", "x"));
    assertThat(servicio.resumen("123456")).isEqualTo(servicio.resumen("123456")).isNotEqualTo(otro.resumen("123456"));
  }
}
