# Resultados de las pruebas de extremo a extremo

Ejecución: 16/12/2026, 7:19:39 p. m.. 26 de 26 casos pasan.

| Caso | Resultado | Tiempo (ms) | Detalle |
|---|---|---|---|
| RF-01/02 Registro, código por correo, activación e ingreso | PASA | 1009 |  |
| RF-01 Rechaza correo repetido, cédula falsa y clave débil | PASA | 74 |  |
| RF-03 Credenciales falsas: mensaje genérico y bloqueo al quinto fallo | PASA | 2646 |  |
| RF-05 Cambio de correo con verificación del nuevo | PASA | 107 |  |
| RNF Kong exige sesión en las rutas privadas y rechaza tokens alterados | PASA | 24 |  |
| RF-04 Administrador: contraseña + certificado .p12 y cambio de clave inicial | PASA | 1254 |  |
| RF-23 Administrador corrige, suspende y reactiva cuentas | PASA | 621 |  |
| RNF-01 Todas las contraseñas están guardadas con bcrypt | PASA | 1291 |  |
| RF-06 Valida el archivo: ni falsos PDF ni más de 20 MB | PASA | 419 |  |
| RF-20 Unir, extraer, comprimir y proteger | PASA | 480 |  |
| RNF-10/16 Admite 20 MB exactos y rechaza archivos renombrados, dañados o con contenido activo | PASA | 1632 |  |
| RF-07 Condiciones: de 1 a 5 firmantes, sin correos repetidos ni inválidos, y borrador corregible | PASA | 2671 |  |
| RF-08/RNF-15 Doble inicio simultáneo, bloqueo del trámite y huella del original | PASA | 1559 |  |
| RF-09/17/19, RNF-13 Cinco firmantes en orden, cierre y bitácora completa | PASA | 11395 |  |
| RF-07/08/09/10/13/15/17/18/26 Tres firmas .p12 por turnos hasta concluir | PASA | 4943 |  |
| RNF-04/05 El servidor rechaza firmas falsas y archivos .p12 | PASA | 2036 |  |
| RF-22 Verificación de integridad: auténtico y alterado | PASA | 25 |  |
| RF-21 Copias derivadas sin tocar el original firmado | PASA | 662 |  |
| RF-16 Firma manuscrita: limpieza, vista previa y estampado | PASA | 1169 |  |
| RF-14/19 Rechazo con motivo, reenvío y cancelación | PASA | 5875 |  |
| RNF-02/06 Accesos ajenos negados y registrados | PASA | 3721 |  |
| RF-25 Supervisión del administrador sin acceso al contenido | PASA | 40 |  |
| RF-11/12/24 Parámetros, recordatorio y vencimiento del enlace | PASA | 122114 |  |
| RNF-08 Veinte operaciones con 20 MB en 30 segundos o menos | PASA | 34476 |  |
| RNF-09 Cinco usuarios a la vez: menos de 3 segundos | PASA | 1699 |  |
| RNF-12 Correo caído: tres intentos, fallo registrado y reenvío al volver | PASA | 36054 |  |
