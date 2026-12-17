# IntegraSign

Plataforma web para firmar documentos PDF por turnos, con certificado electrónico `.p12` o con firma manuscrita digitalizada.

| Componente | Tecnología | Función |
|---|---|---|
| `services/auth-service` | Spring Boot 3, Java 17 | Cuentas, códigos por correo, sesiones JWT y segundo factor del administrador |
| `services/tramites-service` | NestJS, Node 22 | Trámites, turnos, enlaces de un solo uso, correos, vencimientos y bitácora |
| `services/documentos-service` | NestJS, Node 22 | Almacenamiento, herramientas PDF, firma y verificación |
| `frontend` | HTML, CSS y JavaScript sobre Nginx | Pantallas |
| `kong` | Kong 3.9 sin base de datos | Única entrada: HTTPS, validación de sesión y límites |
| `postgres` | PostgreSQL 17 | Una base y un usuario por servicio |

```
Navegador ──HTTPS──> Kong ──┬─> web
                            ├─> auth-service ───────> auth_db
                            ├─> tramites-service ───> tramites_db
                            └─> documentos-service ─> documentos_db + repositorio de archivos
```

## Instalación

Requisito: Docker con Compose v2. No hace falta instalar Node.js ni Java. Puertos por defecto: 80 y 443 (8025 si usa Mailpit) (se cambian en `.env` con `HTTP_PORT`, `HTTPS_PORT` y `MAILPIT_PORT`).

```bash
docker compose run --rm preparar     # solo la primera vez: crea .env, secretos y certificados
docker compose up -d --build --wait  # levanta infraestructura y aplicación
```

Luego abra https://localhost y acepte el certificado local. `preparar` no reemplaza lo que ya existe.

Si su usuario de Linux no es el 1000 (`id -u`), anteponga `env UID=$(id -u) GID=$(id -g)` al primer comando para que los archivos queden a su nombre.

Solo la infraestructura (PostgreSQL, Mailpit y Kong): `docker compose -f compose.infra.yml up -d`

- `compose.infra.yml`: infraestructura. `docker-compose.yml`: la incluye y añade los servicios, el frontend y el mantenimiento.

- **Administrador:** correo `ADMIN_CORREO` y contraseña `ADMIN_CLAVE_INICIAL` del archivo `.env`, con `certificados-prueba/admin.p12` (clave `clave123`). La primera vez se pide cambiar la contraseña.
- **Correos de prueba (opcional):** con `COMPOSE_PROFILES=mailpit` en `.env` (y `SMTP_HOST=mailpit`, `SMTP_PORT=1025`) arranca Mailpit en http://localhost:8025. Con un SMTP real, como Gmail, no se levanta.
- **Detener:** `docker compose stop`. Los datos se conservan.

## Correo real con Gmail

1. Active la verificación en dos pasos en la cuenta de Google.
2. Cree una contraseña de aplicación en https://myaccount.google.com/apppasswords
3. Complete `.env`:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=su-correo@gmail.com
SMTP_PASS=las16letrasSinEspacios
SMTP_FROM=su-correo@gmail.com
```

4. Aplique los cambios con `docker compose up -d`.

## Repositorio documental en Supabase

Sin configurar nada, los archivos se guardan en un volumen de Docker. Para usar Supabase, cree un proyecto y un bucket **privado**, y complete `STORAGE_DRIVER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` y `SUPABASE_BUCKET`. Haga el cambio antes de cargar documentos: los ya guardados no se trasladan.

## Firmar desde otro equipo de la red

Cambie `PUBLIC_URL` en `.env` por `https://IP-DE-SU-PC` y ejecute `docker compose up -d`. Los enlaces de los correos nuevos usarán esa dirección.

## Usar otro servidor Kong

`kong/kong.yml` contiene toda la configuración. Cambie los valores `url` de los servicios por direcciones accesibles desde ese servidor y cárguelo allí. Los servicios no necesitan cambios.

## Pruebas

```bash
export COMPOSE_PROJECT_NAME=integrasign-pruebas COMPOSE_FILE=docker-compose.yml:pruebas/docker-compose.pruebas.yml
npm install --prefix pruebas && docker compose up -d --build --wait && node pruebas/e2e.mjs
docker compose down -v; unset COMPOSE_PROJECT_NAME COMPOSE_FILE
```

Corren en una copia aislada, en el puerto 8443, con correo de prueba. No tocan los datos ni el correo de la instalación normal. El resultado queda en `pruebas/resultados.md`.

Con esa copia encendida, `node pruebas/restauracion.mjs` respalda y restaura en un sistema vacío para comprobar la recuperación.

## Respaldo y disponibilidad

El servicio `mantenimiento` guarda un respaldo en `respaldos/` cada 24 horas y anota cada minuto si el sistema responde. Solo trabaja mientras Docker está encendido, y no borra respaldos antiguos.

```bash
docker compose run --rm --no-deps mantenimiento sh /mantenimiento.sh respaldar   # respaldar ahora
docker compose run --rm --no-deps mantenimiento sh /mantenimiento.sh informe     # disponibilidad registrada

# Restaurar (reemplaza los datos actuales)
docker compose stop auth-service tramites-service documentos-service
docker compose run --rm --no-deps mantenimiento sh /mantenimiento.sh restaurar AAAAMMDD-HHMMSS
docker compose start auth-service tramites-service documentos-service
```

Incluye las tres bases y el volumen local de documentos, no los archivos que estén en Supabase. Guarde aparte `.env` y `secrets/`.

## Calidad y ramas

Las ramas son `desarrollo` → `pruebas` → `master`, y cada paso se hace con un Pull Request. El pipeline del Microservicio 1 (`auth-service`) y sus etapas por rama están en `docs/calidad-ms1.md`.

## Documentación
- `docs/calidad-ms1.md`: pipeline, pruebas por rama y evidencia.
- `docs/cumplimiento.md`: estado de cada requisito.
- `docs/documentacion-tecnica.md`: módulos, estados y registros.
- `docs/manual-usuario.md`: uso de la plataforma.
- `docs/ajustes-al-documento.md`: diferencias con el documento de requisitos.
