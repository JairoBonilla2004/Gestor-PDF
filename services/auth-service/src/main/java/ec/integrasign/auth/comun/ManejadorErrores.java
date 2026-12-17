package ec.integrasign.auth.comun;

import java.util.Map;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

@RestControllerAdvice
public class ManejadorErrores {
  private static final Logger log = LoggerFactory.getLogger(ManejadorErrores.class);

  private ResponseEntity<Map<String, String>> cuerpo(HttpStatus estado, String codigo, String mensaje) {
    return ResponseEntity.status(estado).body(Map.of("codigo", codigo, "mensaje", mensaje));
  }
  @ExceptionHandler
  ResponseEntity<Map<String, String>> negocio(ErrorNegocio e) { return cuerpo(e.estado(), e.codigo(), e.getMessage()); }

  @ExceptionHandler
  ResponseEntity<Map<String, String>> validacion(MethodArgumentNotValidException e) {
    String m = e.getFieldErrors().stream().map(f -> f.getDefaultMessage()).distinct().collect(Collectors.joining(". "));
    return cuerpo(HttpStatus.BAD_REQUEST, "DATOS_INVALIDOS", m);
  }
  @ExceptionHandler
  ResponseEntity<Map<String, String>> ilegible(HttpMessageNotReadableException e) {
    return cuerpo(HttpStatus.BAD_REQUEST, "DATOS_INVALIDOS", "La petición no tiene un formato válido");
  }
  @ExceptionHandler
  ResponseEntity<Map<String, String>> duplicado(DataIntegrityViolationException e) {
    return cuerpo(HttpStatus.CONFLICT, "DUPLICADO", "El correo o la cédula ya están registrados");
  }
  @ExceptionHandler
  ResponseEntity<Map<String, String>> grande(MaxUploadSizeExceededException e) {
    return cuerpo(HttpStatus.PAYLOAD_TOO_LARGE, "ARCHIVO_GRANDE", "El certificado supera el tamaño admitido");
  }
  @ExceptionHandler
  ResponseEntity<Map<String, String>> otros(Exception e) {
    if (e instanceof ErrorResponse r)
      return cuerpo(HttpStatus.valueOf(r.getStatusCode().value()), "PETICION_INVALIDA", "No se pudo atender la petición");
    // Solo el tipo: el mensaje podría contener datos de la petición
    log.error("Error no controlado: {}", e.getClass().getName());
    return cuerpo(HttpStatus.INTERNAL_SERVER_ERROR, "ERROR_INTERNO", "Ocurrió un error. Intente de nuevo");
  }
}
