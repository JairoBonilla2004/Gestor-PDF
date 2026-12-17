package ec.integrasign.auth.correo;

import ec.integrasign.auth.comun.Ajustes;
import ec.integrasign.auth.cuenta.Evento;
import ec.integrasign.auth.cuenta.EventoRepositorio;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.web.util.HtmlUtils;

/** Envía los códigos en segundo plano, con hasta 3 intentos, y registra el resultado sin el código. */
@Service
public class CorreoServicio {
  private static final Logger log = LoggerFactory.getLogger(CorreoServicio.class);
  private static final int INTENTOS = 3;
  private final JavaMailSender smtp;
  private final Ajustes ajustes;
  private final EventoRepositorio eventos;

  public CorreoServicio(JavaMailSender smtp, Ajustes ajustes, EventoRepositorio eventos) {
    this.smtp = smtp;
    this.ajustes = ajustes;
    this.eventos = eventos;
  }

  @Async
  public void enviarCodigo(String destino, String nombre, String codigo) {
    for (int i = 1; i <= INTENTOS; i++) {
      try {
        var mensaje = smtp.createMimeMessage();
        var m = new MimeMessageHelper(mensaje, "UTF-8");
        m.setFrom(ajustes.correoRemitente());
        m.setTo(destino);
        m.setSubject("Código de verificación de IntegraSign");
        m.setText("""
            <div style="font-family:Arial,sans-serif;color:#123;max-width:520px">
            <h2 style="color:#0f6e6d">IntegraSign</h2><p>Hola, %s:</p>
            <p>Su código de verificación es:</p>
            <p style="font-size:30px;letter-spacing:8px"><strong>%s</strong></p>
            <p>Vence en 10 minutos. No lo comparta con nadie.</p>
            <p style="color:#678;font-size:12px">Si usted no pidió este código, ignore este mensaje.</p></div>
            """.formatted(HtmlUtils.htmlEscape(nombre), codigo), true);
        smtp.send(mensaje);
        eventos.save(new Evento(null, destino, "CORREO_ENVIADO", "Código de verificación, intento " + i));
        return;
      } catch (Exception e) {
        log.warn("Fallo al enviar código (intento {} de {}): {}", i, INTENTOS, e.getClass().getSimpleName());
        if (i < INTENTOS) {
          try {
            Thread.sleep(2000L * i);
          } catch (InterruptedException x) {
            Thread.currentThread().interrupt();
            return;
          }
        }
      }
    }
    eventos.save(new Evento(null, destino, "CORREO_FALLIDO", "Código de verificación, " + INTENTOS + " intentos"));
  }
}
