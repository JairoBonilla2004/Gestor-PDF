package ec.integrasign.auth.seguridad;

import ec.integrasign.auth.cuenta.Evento;
import ec.integrasign.auth.cuenta.EventoRepositorio;
import java.util.List;
import java.util.UUID;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
public class SeguridadConfig {
  private static final String USUARIO = "USUARIO";
  private static final String ADMIN = "ADMIN";

  @Bean PasswordEncoder claves() { return new BCryptPasswordEncoder(12); }
  @Bean JwtDecoder lectorSesion(Tokens tokens) { return tokens.lector(Tokens.EMISOR); }

  @Bean
  SecurityFilterChain filtros(HttpSecurity http, EventoRepositorio eventos) throws Exception {
    var conversor = new JwtAuthenticationConverter();
    conversor.setJwtGrantedAuthoritiesConverter(jwt -> List.of(new SimpleGrantedAuthority("ROLE_" + jwt.getClaimAsString("rol"))));
    return http
        // API sin cookies: el token va en una cabecera, por eso no aplica CSRF
        .csrf(c -> c.disable()) // NOSONAR: sin cookies ni sesión; el token va en Authorization, no hay nada que falsificar
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(a -> a
            .requestMatchers("/api/auth/**", "/error").permitAll()
            .requestMatchers(HttpMethod.POST, "/api/cuentas/yo/clave").hasAnyRole(USUARIO, ADMIN, "ADMIN_INICIAL")
            .requestMatchers("/api/cuentas/yo/correo/**").hasRole(USUARIO)
            .requestMatchers("/api/cuentas/yo/**").hasAnyRole(USUARIO, ADMIN)
            .requestMatchers("/api/cuentas/**").hasRole(ADMIN)
            .anyRequest().denyAll())
        .oauth2ResourceServer(o -> o.jwt(j -> j.jwtAuthenticationConverter(conversor)))
        .exceptionHandling(e -> e.accessDeniedHandler((req, res, ex) -> {
          if (req.getUserPrincipal() instanceof JwtAuthenticationToken t)
            eventos.save(new Evento(UUID.fromString(t.getName()), t.getToken().getClaimAsString("correo"), "ACCESO_DENEGADO", req.getMethod() + " " + req.getRequestURI()));
          res.setStatus(403);
          res.setContentType("application/json;charset=UTF-8");
          res.getWriter().write("{\"codigo\":\"ACCESO_DENEGADO\",\"mensaje\":\"No tiene permiso para esta función\"}");
        }))
        .build();
  }
}
