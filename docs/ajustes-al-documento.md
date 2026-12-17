# Diferencias entre el documento de requisitos y el sistema

| Punto | Qué dice el documento | Qué hace el sistema | Ajuste propuesto |
|---|---|---|---|
| Repositorio documental | Almacenamiento local, sin conexión con nubes externas | Guarda en local. Supabase es opcional y viene desactivado | Si se usa Supabase, actualizar el alcance y los servicios externos |
| Proteger con contraseña (RF-20) | Herramienta previa a la firma | Crea una copia protegida que no se puede enviar a firmar, porque un PDF cifrado impide agregar las firmas | Aclararlo en RF-20 |
| Cédula | No se detalla su validación | Comprueba el dígito verificador | Agregarlo a RF-01 |
| Uso del `.p12` (RF-04, RF-15, RNF-04) | El servidor usa el archivo y la clave durante la operación y los elimina | El navegador abre el `.p12` y firma. El archivo, la clave y la llave privada no se envían; el servidor recibe solo los certificados públicos y la firma, y la comprueba antes de guardarla | Actualizar el enunciado: es más estricto que lo prometido |
| Vigencia en minutos | Vigencia en horas | En modo demostración acepta minutos | Indicar que es solo para pruebas (`MODO_DEMO`) |

## Por comprobar por el equipo
- Recorrido en Firefox y un celular.
- Prueba de usabilidad con 5 personas.
- Medición de disponibilidad.
- Validación de las hipótesis con una empresa.
