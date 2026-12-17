# Documentación técnica

La instalación y el diagrama general están en el `README.md`.

## Módulos

| Módulo | Ubicación | Responsabilidad |
|---|---|---|
| Cuentas | `auth-service`: `acceso/`, `cuenta/`, `seguridad/` | Registro, códigos, sesión, segundo factor y gestión de cuentas |
| Correo de códigos | `auth-service`: `correo/` | Envío de códigos con 3 intentos |
| Trámites | `tramites-service`: `tramites/` | Borrador, inicio, turnos, reenvío, cancelación y supervisión |
| Firma (proceso) | `tramites-service`: `firma/` | Enlace de un solo uso, revisión, firma, rechazo, recordatorio y vencimiento |
| Notificaciones | `tramites-service`: `notificaciones/` | Cola de correos con 3 intentos |
| Parámetros | `tramites-service`: `parametros/` | Vigencia, máximo de firmantes y tamaño |
| Documentos | `documentos-service`: `documentos/`, `almacen/` | Versiones, huellas, permisos y archivos |
| Utilidades PDF | `documentos-service`: `pdf/` | Validación, unir, extraer, comprimir, proteger y copia derivada |
| Firma (PDF) | `documentos-service`: `firma/` | Hoja de firmas, firma con certificado, firma manuscrita y verificación |
| Pantallas | `frontend/publico` | `js/app.js` reúne lo común; `js/paginas/NN.js` corresponde a la pantalla `NN-*.html` |

Cada servicio usa su propia base de datos. `tramites-service` pide las operaciones de archivos a `documentos-service` por rutas `/interno`, protegidas con una clave compartida y no publicadas en Kong.

## Estados

- **Trámite:** `BORRADOR` → `EN_CURSO` → `CONCLUIDO`. Desde `EN_CURSO` puede pasar a `RECHAZADO` o `VENCIDO`, y volver con un reenvío. Se puede cancelar antes de concluir.
- **Documento:** `PREPARACION` → `BLOQUEADO` (al iniciar) → `CONCLUIDO`. Las copias posteriores son documentos nuevos en estado `DERIVADA`.

## Firma con `.p12`

1. El navegador abre el `.p12` y envía solo los certificados públicos a `POST /api/firma/preparar`.
2. El servidor comprueba las fechas y devuelve el resumen que se debe firmar.
3. El navegador firma el resumen y lo envía a `POST /api/firma/firmar`.
4. El servidor inserta la firma, la verifica y guarda una versión nueva del PDF. Las firmas anteriores no cambian.

## Concurrencia

Cada operación sobre un trámite bloquea su fila en la base de datos. Dos solicitudes simultáneas se atienden una tras otra, y la segunda encuentra el enlace ya usado.

## Registros

| Qué | Dónde |
|---|---|
| Eventos del trámite | `tramites_db.bitacora`, visible en el estado del trámite |
| Correos e intentos | `tramites_db.correo` |
| Eventos de cuentas | `auth_db.evento_cuenta` |
| Accesos denegados | `acceso_denegado` en `tramites_db` y `documentos_db`; `evento_cuenta` en `auth_db` |
| Disponibilidad | `respaldos/disponibilidad.csv`, una medición por minuto |

Ejemplo para ver los accesos denegados:

```powershell
docker compose exec postgres psql -U postgres -d tramites_db -c "select * from acceso_denegado order by id desc limit 20"
```
