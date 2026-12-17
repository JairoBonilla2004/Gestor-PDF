package ec.integrasign.auth.comun;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("integrasign")
public record Ajustes(String correoRemitente, String otpPepper, String jwtPrivada, String jwtPublica,
                      String adminCorreo, String adminClaveInicial, String adminCertSha256) {}
