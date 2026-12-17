# Seguridad del certificado `.p12`

## Cómo se firma
1. El firmante elige su `.p12` y escribe la clave. El navegador lo abre en su memoria.
2. El navegador envía solo los **certificados públicos**.
3. El servidor comprueba que el certificado esté vigente y devuelve el resumen SHA-256 que se debe firmar.
4. El navegador firma ese resumen con la llave privada y envía **solo el resultado**.
5. El servidor comprueba que la firma corresponda al certificado y al documento. Si no coincide, la rechaza.

El ingreso del administrador funciona igual: firma un desafío en su navegador.

## Qué protege
| Riesgo | Protección |
|---|---|
| Roban la base de datos o los archivos | No contienen ningún `.p12`, clave ni llave privada |
| Interceptan la comunicación | Viaja por HTTPS y, además, esos datos no se envían |
| Alguien usa un certificado ajeno que copió de un PDF | Sin la llave privada, la firma se rechaza |
| Reutilizan una firma en otro documento | La firma solo vale para ese documento y ese momento |
| Reutilizan el enlace del correo | Es de un solo uso y vence |

## Qué no cubre
- **Servidor tomado por un atacante:** podría cambiar el código de la página para robar el archivo. Por eso hay que proteger el servidor y quién puede publicar cambios.
- **Equipo del firmante con virus:** ninguna página web puede evitarlo.
- **Identidad del titular:** se acepta cualquier certificado RSA vigente, incluso uno autofirmado, y no se exige que el nombre coincida con el del firmante.
- **Revocación:** no se consulta. Compruébela en FirmaEC.

## Antes de publicar
- Usar un dominio con certificado HTTPS válido, no el autofirmado.
- Generar secretos nuevos y no subir `.env`, `secrets/` ni `certificados-prueba/`.
- Autorizar el certificado real del administrador y cambiar su contraseña.
- Poner `MODO_DEMO=false`.
- Aceptar solo certificados emitidos por entidades acreditadas en Ecuador.
- Restringir quién puede entrar al servidor y publicar cambios.
