package ec.integrasign.auth.acceso;

import jakarta.validation.constraints.*;

public final class Peticiones {
  private Peticiones() {}
  static final String CLAVE = "La contraseña debe tener entre 8 y 72 caracteres, con mayúscula, minúscula, número y símbolo";
  static final String CORREO = "El correo no es válido";

  /**
   * Correo con forma usuario@dominio.tld: una sola arroba, sin espacios ni &lt; &gt; , ; y un dominio de etiquetas no vacías separadas por puntos.
   * Se recorre el texto en lugar de usar una expresión regular, que con entradas enormes desbordaba la pila.
   */
  static boolean correoValido(String correo) {
    if (correo == null) return true; // @NotNull ya lo reporta
    String c = correo.trim();
    if (c.length() > 254) return false;
    int arroba = c.indexOf('@');
    if (arroba <= 0 || arroba != c.lastIndexOf('@')) return false;
    if (c.chars().anyMatch(Peticiones::esCaracterProhibidoEnCorreo)) return false;
    String dominio = c.substring(arroba + 1);
    return dominio.contains(".") && !dominio.startsWith(".") && !dominio.endsWith(".") && !dominio.contains("..");
  }

  private static boolean esCaracterProhibidoEnCorreo(int x) {
    return Character.isWhitespace(x) || x == '<' || x == '>' || x == ',' || x == ';';
  }

  /**
   * Política de contraseña: de 8 a 72 caracteres con mayúscula, minúscula, número y símbolo.
   * Se comprueba con un recorrido y no con una expresión regular, para que una contraseña enorme no pueda desbordar la pila.
   */
  static boolean claveFuerte(String clave) {
    if (clave == null) return true; // @NotNull ya lo reporta
    long largo = clave.codePointCount(0, clave.length());
    if (largo < 8 || largo > 72) return false;
    return clave.codePoints().noneMatch(Peticiones::esSaltoDeLinea)
        && clave.codePoints().anyMatch(Character::isUpperCase)
        && clave.codePoints().anyMatch(Character::isLowerCase)
        && clave.codePoints().anyMatch(c -> c >= '0' && c <= '9')
        && clave.codePoints().anyMatch(Peticiones::esSimbolo);
  }
  private static boolean esSaltoDeLinea(int c) { return c == '\n' || c == '\r' || c == 0x85 || c == 0x2028 || c == 0x2029; }
  private static boolean esSimbolo(int c) {
    boolean espacio = c == ' ' || c == '\t' || c == 0x0B || c == '\f';
    return !Character.isLetter(c) && !(c >= '0' && c <= '9') && !espacio;
  }

  /** Dígito verificador de la cédula ecuatoriana (módulo 10). El formato ya lo revisa @Pattern. */
  static boolean cedulaReal(String c) {
    if (c == null || !c.matches("\\d{10}")) return true;
    int suma = 0;
    for (int i = 0; i < 9; i++) {
      int v = (c.charAt(i) - '0') * (i % 2 == 0 ? 2 : 1);
      suma += v > 9 ? v - 9 : v;
    }
    return (10 - suma % 10) % 10 == c.charAt(9) - '0';
  }

  public record Registro(
      @NotBlank(message = "Ingrese sus nombres") @Size(max = 80, message = "Nombres demasiado largos") String nombres,
      @NotBlank(message = "Ingrese sus apellidos") @Size(max = 80, message = "Apellidos demasiado largos") String apellidos,
      @NotNull(message = "Ingrese su cédula") @Pattern(regexp = "\\d{10}", message = "La cédula debe tener 10 dígitos") String cedula,
      @NotNull(message = CORREO) @Size(max = 160, message = CORREO) String correo,
      @NotNull(message = CLAVE) String clave) {
    @AssertTrue(message = "La cédula no es válida") public boolean isCedulaReal() { return cedulaReal(cedula); }
    @AssertTrue(message = CORREO) public boolean isCorreoValido() { return correoValido(correo); }
    @AssertTrue(message = CLAVE) public boolean isClaveFuerte() { return claveFuerte(clave); }
  }
  public record Verificacion(@NotBlank(message = "Falta el correo") String correo,
      @NotNull(message = "Escriba el código") @Pattern(regexp = "\\d{6}", message = "El código tiene 6 dígitos") String codigo) {}
  public record SoloCorreo(@NotNull(message = CORREO) @Size(max = 160, message = CORREO) String correo) {
    @AssertTrue(message = CORREO) public boolean isCorreoValido() { return correoValido(correo); }
  }
  public record SoloCodigo(@NotNull(message = "Escriba el código") @Pattern(regexp = "\\d{6}", message = "El código tiene 6 dígitos") String codigo) {}
  public record Login(@NotBlank(message = "Ingrese su correo") String correo, @NotBlank(message = "Ingrese su contraseña") String clave) {}
  public record SegundoFactor(@NotBlank(message = "Vuelva a ingresar su contraseña") @Size(max = 4000, message = "Datos no válidos") String tokenPrevio,
      @NotBlank(message = "Falta el certificado") @Size(max = 12000, message = "Certificado no válido") String certificado,
      @NotBlank(message = "Falta la firma") @Size(max = 1400, message = "Firma no válida") String firma) {}
  public record CambioClave(@NotBlank(message = "Ingrese su contraseña actual") String actual,
      @NotNull(message = CLAVE) String nueva) {
    @AssertTrue(message = CLAVE) public boolean isClaveFuerte() { return claveFuerte(nueva); }
  }
  public record Correccion(
      @NotBlank(message = "Ingrese los nombres") @Size(max = 80, message = "Nombres demasiado largos") String nombres,
      @NotBlank(message = "Ingrese los apellidos") @Size(max = 80, message = "Apellidos demasiado largos") String apellidos,
      @NotNull(message = "Ingrese la cédula") @Pattern(regexp = "\\d{10}", message = "La cédula debe tener 10 dígitos") String cedula,
      @NotNull(message = CORREO) @Size(max = 160, message = CORREO) String correo) {
    @AssertTrue(message = "La cédula no es válida") public boolean isCedulaReal() { return cedulaReal(cedula); }
    @AssertTrue(message = CORREO) public boolean isCorreoValido() { return correoValido(correo); }
  }
}
