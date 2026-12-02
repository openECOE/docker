# AGENTS.md — openECOE-release (antes openECOE-docker)

Empaquetado y despliegue de openECOE: imagen **one-for-all** (`openecoe/one-for-all`) que
une la API (`openecoe/api`) y la web (`openecoe/webui`) detrás de nginx. No contiene código de
aplicación.

## Contenido

- `Dockerfile`: parte de las imágenes `openecoe/webui` y `openecoe/api` (args `WEBUI_VERSION`, `API_VERSION`) y las combina sobre la imagen del API, con nginx y supervisord.
- `docker-compose.yml`: despliegue básico (Redis, MySQL, aplicación; puerto 8081 → 8443, HTTPS autofirmado; volumen `datos`).
- `docker-compose.distributed.yml`: variante distribuida.
- `deploy/`: `nginx.conf`, `supervisord.conf` y `init.d/` (arranque: variables obligatorias, TLS, WebUI, migraciones, primer usuario). `bin/build.sh`: construcción de la imagen.
- `.env.example`: variables de entorno con marcadores. `Makefile`: `make env` (genera `.env` con valores aleatorios) y atajos de docker compose.

## Validación

```
make env
docker compose -f docker-compose.yml config -q
docker compose -f docker-compose.distributed.yml config -q
```

Sin `.env`, `config` falla a propósito indicando la variable que falta. No commitees nunca el `.env`.
El CI (`.github/workflows/build-one-for-all.yml`) construye y publica la imagen con Docker Buildx.
Construir la imagen completa en local (`docker build .`) descarga las imágenes de API y web: hacerlo solo si hace falta.

## Reglas

- Cambios mínimos y comprobables: validar siempre los compose con `config -q` antes de dar algo por terminado.
- Ninguna contraseña ni clave con valor, ni siquiera de ejemplo, en `docker-compose*.yml`, `.env.example`, el `Dockerfile` o la documentación:
  se leen de `.env` con `${VARIABLE:?…}` y `.env.example` solo lleva marcadores.
- Mantener las versiones de imagen coherentes con las que publican `openECOE-API` y `openECOE-WebUI-ng`.
- Documentación en español.

## Git y CI

- La rama de integración es `main` (tras la migración; hasta entonces, `develop`). Los cambios parten de `main` y se integran con PR.
- Fusión solo con squash: el título del PR es el mensaje del commit en `main` y debe seguir Conventional Commits (`tipo(ámbito): descripción en español`;
  lo comprueba `.github/workflows/pr-title.yml`). Commits con `Signed-off-by` (DCO, `git commit -s`; lo comprueba una app).
- Las versiones del producto (común a API, WebUI e imagen) se preparan y publican **desde este repo** (`openECOE/openECOE-release`, antes `docker`) con los
  workflows «Preparar candidata» y «Publicar versión»; ver `RELEASING.md`. Un tag `vX.Y.Z-rc.N` compila; el tag final `vX.Y.Z` no compila (retiqueta por digest).
- Mensajes de commit en español, concisos, en imperativo.
