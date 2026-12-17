# Cumplimiento de los requisitos

Comparación del sistema con *Grupo2_Taller2_1.pdf*. Fecha: 16/12/2026.

«Automática» es un caso de `pruebas/e2e.mjs`; el último resultado está en `pruebas/resultados.md`. «Navegador» es un recorrido de las pantallas en Chrome y Edge.

## Requisitos funcionales

| Requisito | Estado | Comprobación |
|---|---|---|
| RF-01 Registro | Cumple | Automática |
| RF-02 Código por correo | Cumple | Automática y correo real de Gmail |
| RF-03 Inicio de sesión y bloqueo | Cumple | Automática. La expiración por inactividad está implementada (20 minutos), sin caso automático |
| RF-04 Segundo factor del Administrador | Cumple | Automática y navegador |
| RF-05 Cambio de correo | Cumple | Automática |
| RF-06 Carga del PDF | Cumple | Automática |
| RF-07 Condiciones y resumen para confirmar | Cumple | Automática y navegador |
| RF-08 Bloqueo y huella | Cumple | Automática |
| RF-09 Firma por turnos | Cumple | Automática con 5 firmantes. Quien no tiene el turno todavía no posee ningún enlace |
| RF-10 Aviso de turno | Cumple | Automática |
| RF-11 Vencimiento | Cumple | Automática, con un plazo de 2 minutos |
| RF-12 Recordatorio | Cumple | Automática, con un plazo de 2 minutos. No se esperaron las 48 horas reales |
| RF-13 Revisión del documento | Cumple | Automática y navegador |
| RF-14 Aceptar o rechazar | Cumple | Automática |
| RF-15 Firma con `.p12` | Cumple | Automática, navegador y OpenSSL. Prueba manual del equipo con un certificado real: FirmaEC 5.1.0 marca la firma como válida |
| RF-16 Firma manuscrita | Cumple | Automática y navegador |
| RF-17 Avance y cierre | Cumple | Automática con 3 y 5 firmantes |
| RF-18 Consulta de estado | Cumple | Automática y navegador |
| RF-19 Reenvío o cancelación | Cumple | Automática |
| RF-20 Herramientas PDF | Cumple, con una diferencia | Automática. Un PDF con contraseña no se puede enviar a firmar; ver `ajustes-al-documento.md` |
| RF-21 Copia derivada | Cumple | Automática |
| RF-22 Descarga y verificación | Cumple | Automática con un archivo alterado |
| RF-23 Gestión de cuentas | Cumple | Automática |
| RF-24 Parámetros | Cumple | Automática; los enlaces ya emitidos conservan su vencimiento |
| RF-25 Supervisión por estado | Cumple | Automática y navegador |
| RF-26 Vigencia del certificado | Cumple | Automática con certificados vencidos, futuros y vigentes |

## Requisitos no funcionales

| Requisito | Estado | Comprobación |
|---|---|---|
| RNF-01 Contraseñas con hash | Cumple | Automática: todas usan bcrypt |
| RNF-02 Accesos no autorizados | Cumple | Automática: se niegan y quedan registrados |
| RNF-03 Enlace de un solo uso | Cumple | Automática |
| RNF-04 Sin rastro del `.p12` | Cumple | Captura de tráfico: el archivo y la clave no salen del navegador |
| RNF-05 HTTPS | Cumple | HTTP redirige a HTTPS (código 308) |
| RNF-06 Privacidad | Cumple | Automática: ni otra persona ni el Administrador abren el documento |
| RNF-07 Integridad | Cumple | Automática. Prueba manual del equipo: FirmaEC 5.1.0 detecta como modificada una copia con un solo byte cambiado |
| RNF-08 Herramientas en 30 s | Cumple | Automática: 20 operaciones; la más lenta tardó 3,1 s |
| RNF-09 Pantallas en 3 s | Cumple | Automática con 5 usuarios: respuesta más lenta del servidor, 46 ms |
| RNF-10 20 MB y 5 firmantes | Cumple | Automática: acepta 20 MB exactos, rechaza un byte más y 6 firmantes |
| RNF-11 Disponibilidad del 95 % | **En medición** | El registro comenzó el 16/12/2026. Consulta: `docker compose run --rm --no-deps mantenimiento sh /mantenimiento.sh informe` |
| RNF-12 Reintentos de correo | Cumple | Automática con el servidor de correo apagado |
| RNF-13 Bitácora | Cumple | Automática |
| RNF-14 Usabilidad | **Pendiente** | Requiere 5 personas |
| RNF-15 Concurrencia | Cumple | Automática: inicios y firmas simultáneos |
| RNF-16 Archivos peligrosos | Cumple | Automática: renombrado, dañado y con contenido activo |
| RNF-17 Módulos documentados | Cumple | `documentacion-tecnica.md` |
| RNF-18 Respaldo y restauración | Cumple | Respaldo cada 24 horas. `pruebas/restauracion.mjs` restauró en un sistema vacío todas las filas y archivos |
| RNF-19 Compatibilidad | **Parcial** | Chrome y Edge, y tamaño de celular simulado. Faltan Firefox y un celular real |

## Pendiente del equipo

1. Recorrer el flujo en Firefox y en un celular (RNF-19).
2. Prueba de usabilidad con 5 personas (RNF-14).
3. Calcular la disponibilidad al cierre del periodo de evaluación (RNF-11).
4. Validar el flujo con una persona de una empresa (sección 7.1 del documento).
