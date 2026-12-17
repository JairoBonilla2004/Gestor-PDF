package ec.integrasign.auth.acceso;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class PeticionesTest {
  private static final Validator validador = Validation.buildDefaultValidatorFactory().getValidator();
  private static final String CEDULA_VALIDA = "1710034065";

  private static Set<String> mensajes(Object o) {
    return validador.validate(o).stream().map(v -> v.getMessage()).collect(Collectors.toSet());
  }
  private static Peticiones.Registro registro(String cedula, String correo, String clave) {
    return new Peticiones.Registro("Ana", "Pérez", cedula, correo, clave);
  }

  @Test
  void unRegistroCorrectoNoTieneErrores() {
    assertThat(mensajes(registro(CEDULA_VALIDA, "ana@correo.ec", "Segura2026*"))).isEmpty();
  }

  @ParameterizedTest
  @ValueSource(strings = {"1710034065", "0102030400", "0926687856", "1700000001"})
  void aceptaCedulasConDigitoVerificadorCorrecto(String cedula) {
    assertThat(Peticiones.cedulaReal(cedula)).isTrue();
  }

  @ParameterizedTest
  @ValueSource(strings = {"1710034066", "1710034060", "1234567890", "0000000001"})
  void rechazaCedulasConDigitoVerificadorIncorrecto(String cedula) {
    assertThat(Peticiones.cedulaReal(cedula)).isFalse();
    assertThat(mensajes(registro(cedula, "ana@correo.ec", "Segura2026*"))).contains("La cédula no es válida");
  }

  @ParameterizedTest
  @ValueSource(strings = {"171003406", "17100340655", "17100340ab", ""})
  void rechazaCedulasConFormatoIncorrecto(String cedula) {
    assertThat(mensajes(registro(cedula, "ana@correo.ec", "Segura2026*"))).contains("La cédula debe tener 10 dígitos");
  }

  @ParameterizedTest
  @CsvSource({"abcdef1!,sin mayúscula", "ABCDEF1!,sin minúscula", "Abcdefg!,sin número", "Abcdef12,sin símbolo", "Ab1!,muy corta"})
  void rechazaContraseñasQueNoCumplenLaPolitica(String clave, String motivo) {
    assertThat(mensajes(registro(CEDULA_VALIDA, "ana@correo.ec", clave))).as(motivo).anyMatch(m -> m.startsWith("La contraseña debe tener"));
  }

  /** La política era una expresión regular; la validación actual debe dar siempre el mismo veredicto. */
  private static final java.util.regex.Pattern POLITICA_ANTERIOR =
      java.util.regex.Pattern.compile("^(?=.*\\p{Lu})(?=.*\\p{Ll})(?=.*\\d)(?=.*[^\\p{L}\\d\\s]).{8,72}$");

  @ParameterizedTest
  @ValueSource(strings = {"Segura2026*", "segura2026*", "SEGURA2026*", "Segura*****", "Segura20260", "Ñandú2026*", "ñandú2026*Ñ", "Abc 1234!x", "Abc 12345 x",
      "Ab1!Ab1!", "Ab1!Ab1", "Contraseña#1", "ÁÉÍÓÚ-áéíóú-9", "Línea\n2026*Ab", "Tab\t2026*Abc", "Emoji😀2026Ab", "12345678!A", "abcdefgh!A"})
  void laValidacionPorCodigoEquivaleALaExpresionRegularAnterior(String clave) {
    assertThat(Peticiones.claveFuerte(clave)).as(clave).isEqualTo(POLITICA_ANTERIOR.matcher(clave).matches());
  }

  @Test
  void unaContraseñaEnormeSeRechazaSinDesbordarLaPila() {
    String enorme = "Aa1!" + "x".repeat(2_000_000);
    assertThat(Peticiones.claveFuerte(enorme)).isFalse();
    assertThat(mensajes(registro(CEDULA_VALIDA, "ana@correo.ec", enorme))).anyMatch(m -> m.startsWith("La contraseña debe tener"));
  }

  @Test
  void unCorreoEnormeYMaliciosoSeRechazaRapido() {
    String ataque = "a@" + "a.".repeat(50_000) + "!";
    long t = System.nanoTime();
    mensajes(new Peticiones.SoloCorreo(ataque));
    assertThat((System.nanoTime() - t) / 1_000_000).as("milisegundos").isLessThan(2000);
  }

  @Test
  void rechazaContraseñasDeMasDe72Caracteres() {
    String larga = "Aa1!" + "x".repeat(69);
    assertThat(larga).hasSize(73);
    assertThat(mensajes(registro(CEDULA_VALIDA, "ana@correo.ec", larga))).anyMatch(m -> m.startsWith("La contraseña debe tener"));
    assertThat(mensajes(registro(CEDULA_VALIDA, "ana@correo.ec", "Aa1!" + "x".repeat(68)))).isEmpty();
  }

  @ParameterizedTest
  @ValueSource(strings = {"sin-arroba", "a@b", "a b@c.ec", "a@@c.ec", "a@b..ec", "a@.ec", "<x>@c.ec", "a,b@c.ec"})
  void rechazaCorreosMalFormados(String correo) {
    assertThat(mensajes(registro(CEDULA_VALIDA, correo, "Segura2026*"))).contains("El correo no es válido");
  }

  /** La regla era una expresión regular; el recorrido actual debe coincidir con ella en los casos normales. */
  private static final java.util.regex.Pattern CORREO_ANTERIOR = java.util.regex.Pattern.compile("^\\s*[^@\\s<>,;]+@[^@\\s<>,;.]+(?:\\.[^@\\s<>,;.]+)+\\s*$");

  @ParameterizedTest
  @ValueSource(strings = {"ana@correo.ec", "  ana@correo.ec  ", "a.b+c@sub.dominio.com.ec", "ana@correo", "@correo.ec", "ana@", "a@@b.ec", "a b@c.ec",
      "a@b..ec", "a@.ec", "a@b.", "a@b.c.d", "<x>@c.ec", "a,b@c.ec", "a;b@c.ec", "ñandú@correo.ec", "", "solo-texto"})
  void laValidacionDeCorreoPorCodigoEquivaleALaExpresionAnterior(String correo) {
    assertThat(Peticiones.correoValido(correo)).as(correo).isEqualTo(CORREO_ANTERIOR.matcher(correo).matches());
  }

  @Test
  void rechazaCamposVacios() {
    var m = mensajes(new Peticiones.Registro("", " ", null, null, null));
    assertThat(m).contains("Ingrese sus nombres", "Ingrese sus apellidos", "Ingrese su cédula");
  }

  @Test
  void elCodigoTieneExactamenteSeisDigitos() {
    assertThat(mensajes(new Peticiones.SoloCodigo("123456"))).isEmpty();
    assertThat(mensajes(new Peticiones.SoloCodigo("12345"))).contains("El código tiene 6 dígitos");
    assertThat(mensajes(new Peticiones.SoloCodigo("12345a"))).contains("El código tiene 6 dígitos");
  }

  @Test
  void elCambioDeClaveExigeLaMismaPoliticaParaLaNueva() {
    assertThat(mensajes(new Peticiones.CambioClave("actual", "Nueva2026*"))).isEmpty();
    assertThat(mensajes(new Peticiones.CambioClave("actual", "débil"))).anyMatch(m -> m.startsWith("La contraseña debe tener"));
    assertThat(mensajes(new Peticiones.CambioClave("", "Nueva2026*"))).contains("Ingrese su contraseña actual");
  }

  @Test
  void elLoginExigeCorreoYContraseña() {
    assertThat(mensajes(new Peticiones.Login("", ""))).contains("Ingrese su correo", "Ingrese su contraseña");
  }
}
