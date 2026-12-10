# Pruebas de pantalla de openECOE (`e2e/`)

Batería de [Playwright Test](https://playwright.dev/docs/intro) (TypeScript) que prueba la
one-for-all completa (WebUI + API) como la usaría una persona. Diseño y alcance:
change `f17-pruebas-pantalla`.

## Requisitos y preparación

```
cd e2e
npm ci
npx playwright install chromium
cp .env.example .env     # y rellenar los valores
```

### Variables (`e2e/.env`, nunca se commitea)

| Variable | Para qué |
|---|---|
| `E2E_BASE_URL` | URL de la aplicación (por ejemplo, la one-for-all local) |
| `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` | Administrador con el que se entra (y con el que se crean datos por la API) |
| `E2E_PERMITIR_ESCRITURA` | `1` para permitir secciones que crean datos fuera de localhost (ver abajo) |

## Secciones (un proyecto de Playwright cada una)

| Proyecto | Carpeta | Estado |
|---|---|---|
| `setup` | `tests/setup/` | Guarda la sesión del administrador en `.auth/`, archiva las ECOE `E2E-` activas que queden y borra definitivamente las archivadas (hasta 200 por pasada) |
| `humo` | `tests/00-humo/` | Hecha. Solo lectura: apta para UAT |
| `autenticacion` | `tests/01-autenticacion/` | Hecha. No usa la sesión guardada |
| `ecoe-ciclo-de-vida` | `tests/03-ecoe-ciclo-de-vida/` | Hecha |
| `version-y-cache` | `tests/16-version-y-cache/` | Hecha |
| `panel-de-control` | `tests/02-panel-de-control/` | Hecha (contraseña propia con usuario propio, usuarios, organizaciones, cambio de organización) |
| `areas`, `estaciones`, `preguntas` | `tests/04-areas/`, `05-estaciones/`, `06-preguntas/` | Hechas |
| resto (07–15, 99) | — | Pendientes: dejados comentados en `playwright.config.ts` |

## Entorno desechable (base de datos nueva por ejecución)

Contra una API sin el borrado definitivo (F27) las ECOE solo se archivan y se acumulan, por lo que conviene probar contra una base nueva.
`docker-compose.yml` (proyecto `openecoe-e2e`) levanta MySQL 8.4, Redis (valkey) y la one-for-all
`openecoe/one-for-all:${E2E_IMAGEN:-uat}` en `https://localhost:${E2E_PUERTO:-8445}`, sin tocar
otros contenedores ni puertos. Los secretos se generan al azar en `.env.entorno` (ignorado por git).

```
npm run entorno:arrancar   # genera .env.entorno si no existe, levanta y espera a /backend/status/
npm run entorno:parar      # baja y borra los volúmenes (down -v)
npm run e2e:limpio         # arranca, ejecuta toda la batería y para, aunque falle
```

Para lanzar secciones sueltas contra ese entorno: `set -a; . ./.env.entorno; set +a` y
`E2E_BASE_URL=https://localhost:8445 npm run e2e -- --project=areas`.

## Órdenes

```
npm run e2e -- --project=ecoe-ciclo-de-vida   # una sección
npm run e2e:todo                              # todas las secciones
npm run e2e:humo                              # solo humo (rápido, apta para UAT)
npm run informe                               # abre el informe HTML (playwright-report/)
```

Cada fallo deja captura y, en el reintento (1 en CI, 0 en local), traza en `test-results/`.

## Contra un entorno con datos (UAT)

La batería puede pasarse contra un entorno que ya tiene datos (decenas de usuarios y ECOE, otra organización, HTTP/2),
con las credenciales de `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`. Los tests no dependen del número de usuarios o ECOE
previos (las tablas paginadas se recorren con `filaEnTabla`) ni del nombre de la organización.

- **Superadministrador:** se ejecuta todo, incluida `15-permisos`.
- **Administrador de organización:** se saltan, con su motivo, los 3 tests de organizaciones de `02-panel-de-control`
  (crear, borrar y cambiar de organización, que son del superadministrador). `15-permisos` solo tiene sentido con el superadministrador.

## Regla de UAT

Si `E2E_BASE_URL` **no** apunta a `localhost`/`127.0.0.1` y `E2E_PERMITIR_ESCRITURA` no vale `1`,
solo se puede lanzar el proyecto `humo`; cualquier otro (o lanzar todo) termina con un error
claro. Las secciones que escriben crean datos `E2E-…` y los limpian, pero solo deben lanzarse en
UAT de forma explícita.

## Cómo funcionan los tests

- **Datos propios:** cada test crea lo que necesita por la API (accesorio `api`) y usa
  `nombre('seccion')` → `E2E-<AAAAMMDD-HHMMSS>-<seccion>-<aleatorio>`.
- **Limpieza automática:** lo creado se deshace al terminar, en orden inverso y aunque el test
  falle. Las ECOE se **archivan y se borran definitivamente** (`DELETE /ecoes/archive/<id>`); si la
  API no tiene F27 (404/405) se quedan archivadas, sin fallar. Lo que quede de una ejecución rota
  se archiva y se borra (hasta 200 archivadas) en el `setup` de la siguiente.
  El `setup` solo toca la organización de la sesión y los nombres con el formato de la batería
  (`E2E-AAAAMMDD-HHMMSS-…`); un fallo en una ECOE se avisa y se sigue, y no reintenta los 409.
  Los tests de `borrado-definitivo.spec.ts` se saltan solos si la API no tiene F27 (el `DELETE
  /ecoes/archive/<id>` da 404/405 sobre una archivada que existe).
- **Vigilancia de la página (automática en todos los tests):** el test falla si hay errores de
  consola, excepciones de la página o respuestas 5xx. Lista blanca global y documentada
  (`fixtures/index.ts`): solo `NotAllowedError: play() failed` (sonido sin interacción). Un caso
  puntual se tolera con `permitirConsola(/patrón/)` dentro del test, con su motivo.
- **Restos que la API no deja limpiar:** las ECOE solo se archivan contra una API sin F27, y la organización auxiliar
  `E2E-Org-auxiliar` del cambio de organización se reutiliza entre ejecuciones (no se puede borrar una
  organización que ha tenido ECOE). Cambiar de organización se guarda en el servidor: el test devuelve al
  administrador a la suya al terminar. Por eso conviene el entorno desechable (`npm run e2e:limpio`).
- **Fallos reales de la aplicación:** se marcan con `test.fixme` y el motivo; no se ocultan. Hoy no hay ninguno
  (los 4 de F17 se corrigieron en f18). Para comprobar que los tests los detectan, `E2E_IMAGEN=uat npm run e2e:limpio`
  (imagen sin corregir) debe fallar en ellos; `E2E_IMAGEN=f18` (imagen corregida) debe pasar todo.
- **Selectores:** `getByRole`, `getByLabel`, `getByPlaceholder` o `getByText` con nombres
  visibles, o `getByTestId` donde la WebUI tiene `data-testid`. Nada de `#cdk-overlay-N` ni posiciones. Lo que no se pueda localizar así se anota en
  `SELECTORES-PENDIENTES.md` con el `data-testid` propuesto.

## Añadir un test

1. Crear `tests/NN-seccion/algo.spec.ts` e importar `test`/`expect` de `../../fixtures`
   (no de `@playwright/test`, para tener `api`, `nombre` y la vigilancia).
2. Crear los datos con `api.crearEcoe(nombre('seccion'))` (o registrar lo creado desde la
   pantalla con `api.limpiarEcoe(nombre)`); para otros recursos, `api.registrar(...)`.
3. Terminar siempre con `expect` del resultado en pantalla y, si aplica, en la API.
4. Si es una sección nueva, descomentar o añadir su proyecto en `playwright.config.ts`.

## CI

El workflow `.github/workflows/e2e.yml` levanta el entorno desechable (`scripts/entorno.sh arrancar`, que genera contraseñas
aleatorias: no hace falta ningún secreto), ejecuta la batería con Chromium y lo para siempre (`if: always()`). Hay un reintento por
test en CI (`retries: process.env.CI ? 1 : 0`). Disparadores:

- **Candidata:** `push` de una etiqueta `vX.Y.Z-rc.N`. Espera (cada 30 s, hasta 40 min) a que la CI de build publique la imagen y prueba `openecoe/one-for-all:X.Y.Z-rc.N` o, si no, la
  etiqueta tal cual (`vX.Y.Z-rc.N`, que es como la publica `build-one-for-all.yml`). Sin imagen de reserva: si no aparece, el job falla.
  Adjunta el informe comprimido (`informe-e2e.tar.gz`) a la Release de la etiqueta (`gh release upload --clobber`); si la Release aún
  no existe no falla: el informe queda en el artefacto y se avisa en el resumen de la ejecución.
- **Nocturna:** cada noche (02:30 UTC) contra `:develop`.
- **Manual (`workflow_dispatch`):** entradas `seccion` (`todo`, `humo` o un proyecto) e `imagen` (etiqueta, por defecto `develop`).

El informe HTML y `test-results/` (capturas y trazas) se suben siempre como artefacto. Permisos: `contents: read`; solo el job
`release` (candidatas) tiene `contents: write`.
