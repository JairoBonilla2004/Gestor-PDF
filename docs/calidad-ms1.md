# Calidad del Microservicio 1 (`auth-service`)

Pipeline: [.github/workflows/ms1-auth-service.yml](../.github/workflows/ms1-auth-service.yml). Proyecto en SonarCloud: `JairoBonilla2004_Gestor-PDF_auth-service`.

## Flujo de ramas

```
desarrollo ──PR──> pruebas ──PR──> master
```

Nada se sube directo a `pruebas` ni a `master`: se promueve con un Pull Request. Por ahora las tres ramas pasan por el mismo pipeline básico.

| # | Etapa (job) | Qué comprueba |
|---|---|---|
| 1 | Unitarias | 126 pruebas JUnit 5 + Mockito, sin base de datos: reglas de sesión, bloqueo, códigos, JWT, certificados X.509 y validaciones |
| 2 | Integración y cobertura | 21 pruebas con el servicio completo y PostgreSQL real (Testcontainers): registro, activación, bloqueo, administrador con `.p12`, permisos por rol. Exige **80 %** de líneas cubiertas |
| 3 | Análisis estático | SpotBugs + Find Security Bugs. Cero hallazgos sin justificar ([spotbugs-exclude.xml](../services/auth-service/spotbugs-exclude.xml)) |
| 4 | SonarCloud | Bugs, vulnerabilidades, hotspots, duplicación, cobertura del código nuevo y Quality Gate. En el plan gratuito analiza `desarrollo` y los Pull Requests |

Las pruebas de extremo a extremo del sistema completo (`pruebas/e2e.mjs`, 26 casos) y la de restauración siguen en el repositorio y se corren a mano (ver el README); todavía no forman parte del pipeline.

## Evidencia

Cada ejecución produce, en la pestaña *Actions* de GitHub:

- **Resumen de la ejecución** con tablas de pruebas, cobertura y SpotBugs.
- **Artefactos descargables:** informes de Surefire y Failsafe (XML), informe de cobertura JaCoCo (HTML) y el informe de SpotBugs.
- **Evidencia consolidada** (`ms1-evidencia-resumen`): una tabla con el resultado de cada etapa y el commit analizado.

SonarCloud guarda además su propio historial.

## Qué debe configurar una persona (una sola vez)

1. **Secreto `SONAR_TOKEN`** en GitHub: *Settings → Secrets and variables → Actions → New repository secret*. Sin él, la etapa 4 falla con un mensaje claro.
2. **Protección de ramas** (*Settings → Branches*) para `pruebas` y `master`: exigir Pull Request y que las etapas 1 a 4 estén en verde. Sin esto, el pipeline informa pero no impide.
3. **Rama principal de SonarCloud:** ya es `desarrollo`. El plan gratuito solo analiza esa rama y los Pull Requests, por eso `pruebas` y `master` se analizan al abrir el PR.

## Cómo correrlo en el equipo propio

```bash
cd services/auth-service
mvn test                          # unitarias
mvn verify                        # + integración (necesita Docker) + exigencia de cobertura
mvn compile spotbugs:check        # análisis estático
SONAR_TOKEN=... SONAR_ORGANIZATION=jairobonilla2004 \
SONAR_PROJECT_KEY=JairoBonilla2004_Gestor-PDF_auth-service \
  mvn verify spotbugs:check sonar:sonar -Dsonar.branch.name=desarrollo -Dsonar.qualitygate.wait=true
```

Con Docker 29 o superior, la integración necesita la API 1.43; el `pom.xml` ya la fija.

## Qué se encontró al construir este pipeline

- **Dos expresiones regulares se desbordaban** con textos enormes (el correo y la contraseña): un correo de 100 000 caracteres producía `StackOverflowError`. Se reemplazaron por validación en código, con pruebas que comprueban que el veredicto es el mismo que el anterior.
- **SonarCloud marcaba el CSRF desactivado** como vulnerabilidad. Es intencional (la API no usa cookies) y quedó justificado en el código.
- El resto fueron mejoras de legibilidad (constantes, nombres, complejidad).

## Otras pruebas recomendadas (aún no incluidas)

| Prueba | Qué aporta | Dónde iría |
|---|---|---|
| **Sistema completo (e2e) y restauración** | Ya existen en `pruebas/`; falta sumarlas al pipeline | pruebas |
| **Imagen Docker y dependencias (Trivy), secretos (gitleaks)** | Vulnerabilidades conocidas y secretos filtrados | pruebas |
| **Mutación (PIT)** | Comprueba que las pruebas realmente fallan si se rompe la lógica, algo que la cobertura no demuestra | pruebas |
| **DAST (OWASP ZAP baseline)** | Ataca el sistema en marcha y revisa cabeceras, cookies y errores | pruebas |
| **Contrato (Pact o Spring Cloud Contract)** | Evita que un cambio en `auth-service` rompa a Kong o a los otros servicios sin avisar | pruebas |
| **Carga (k6)** | Mide el tiempo de respuesta del inicio de sesión con muchos usuarios; el costo de bcrypt (12) es el límite esperado | pruebas |
| **Arquitectura (ArchUnit)** | Impide, por ejemplo, que un controlador acceda directo a un repositorio | desarrollo |
| **Licencias de dependencias** | Evita incorporar librerías con licencias incompatibles | pruebas |
| **Caos** (detener PostgreSQL o el SMTP en medio de una operación) | Verifica los reintentos y los mensajes de error | pruebas |
