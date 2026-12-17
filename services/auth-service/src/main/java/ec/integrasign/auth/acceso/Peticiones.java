package ec.integrasign.auth.acceso;

import jakarta.validation.constraints.*;

public final class Peticiones {
  private Peticiones() {}
  static final String CLAVE = "La contraseña debe tener entre 8 y 72 caracteres, con mayúscula, minúscula, número y símbolo";
  static final String CLAVE_REGEX = "^(?=.*\\p{Lu})(?=.*\\p{Ll})(?=.*\\d)(?=.*[^\\p{L}\\d\\s]).{8,72}$";
  static final String CORREO = "El correo no es válido";
  static final String CORREO_REGEX = "^\\s*[^@\\s<>,;]+@[^@\\s<>,;]+\\.[^@\\s<>,;]+\\s*$";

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
      @NotNull(message = CORREO) @Pattern(regexp = CORREO_REGEX, message = CORREO) @Size(max = 160, message = CORREO) String correo,
      @NotNull(message = CLAVE) @Pattern(regexp = CLAVE_REGEX, message = CLAVE) String clave) {
    @AssertTrue(message = "La cédula no es válida") public boolean isCedulaReal() { return cedulaReal(cedula); }
  }
  public record Verificacion(@NotBlank(message = "Falta el correo") String correo,
      @NotNull(message = "Escriba el código") @Pattern(regexp = "\\d{6}", message = "El código tiene 6 dígitos") String codigo) {}
  public record SoloCorreo(@NotNull(message = CORREO) @Pattern(regexp = CORREO_REGEX, message = CORREO) @Size(max = 160, message = CORREO) String correo) {}
  public record SoloCodigo(@NotNull(message = "Escriba el código") @Pattern(regexp = "\\d{6}", message = "El código tiene 6 dígitos") String codigo) {}
  public record Login(@NotBlank(message = "Ingrese su correo") String correo, @NotBlank(message = "Ingrese su contraseña") String clave) {}
  public record SegundoFactor(@NotBlank(message = "Vuelva a ingresar su contraseña") @Size(max = 4000, message = "Datos no válidos") String tokenPrevio,
      @NotBlank(message = "Falta el certificado") @Size(max = 12000, message = "Certificado no válido") String certificado,
      @NotBlank(message = "Falta la firma") @Size(max = 1400, message = "Firma no válida") String firma) {}
  public record CambioClave(@NotBlank(message = "Ingrese su contraseña actual") String actual,
      @NotNull(message = CLAVE) @Pattern(regexp = CLAVE_REGEX, message = CLAVE) String nueva) {}
  public record Correccion(
      @NotBlank(message = "Ingrese los nombres") @Size(max = 80, message = "Nombres demasiado largos") String nombres,
      @NotBlank(message = "Ingrese los apellidos") @Size(max = 80, message = "Apellidos demasiado largos") String apellidos,
      @NotNull(message = "Ingrese la cédula") @Pattern(regexp = "\\d{10}", message = "La cédula debe tener 10 dígitos") String cedula,
      @NotNull(message = CORREO) @Pattern(regexp = CORREO_REGEX, message = CORREO) @Size(max = 160, message = CORREO) String correo) {
    @AssertTrue(message = "La cédula no es válida") public boolean isCedulaReal() { return cedulaReal(cedula); }
  }
}
