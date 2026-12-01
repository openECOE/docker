# Guía de contribución (repo `docker`)

Este repositorio construye la imagen **one-for-all** (`openecoe/one-for-all`), que une la API y la WebUI de openECOE.
Gracias por querer colaborar. Resumen del flujo:

1. Haz un **fork** de `openECOE/docker` y clónalo.
2. Crea tu rama **desde `main`**: `git switch -c mi-cambio main`.
3. Haz tus cambios, con **tests o validaciones** (ver más abajo).
4. Abre un **PR contra `main`** rellenando la plantilla.

> **Transición:** hasta que `master` pase a llamarse `main`, abre los PR contra `develop`.

## Reglas

- **Un PR por funcionalidad y por repositorio.** Si el cambio afecta también a la API o a la WebUI, abre un PR en cada repo y enlaza
  el del otro repo en la descripción.
- **Sin secretos**: no subas contraseñas, tokens ni claves. Usa `.env` (que no se versiona; se genera con `make env` a partir de `.env.template`).
  Los valores de los compose son solo de ejemplo para desarrollo.
- **Abre una issue antes de algo grande** (cambios de arquitectura, nuevos servicios, cambios en el flujo de publicación) para acordar el enfoque.
- Mensajes de commit claros y PR pequeños, fáciles de revisar.

## Entorno local

Requisitos: Docker y Docker Compose. El `README.md` explica el uso de la imagen y los compose de ejemplo.

```bash
make env                 # genera .env desde .env.template (si no existe)
make build               # docker compose up --build -d --remove-orphans
make up / make down      # levantar / parar los servicios
make logs                # ver los logs
```

La imagen se construye sobre `openecoe/api:<versión>` y `openecoe/webui:<versión>` (argumentos `API_VERSION` y `WEBUI_VERSION`;
`bin/build.sh` los admite como opciones).

## Pruebas

Este repo no tiene tests unitarios; la CI de cada PR (contra `main`, sin acceso a secretos) valida:

```bash
docker compose -f docker-compose.yml config -q
docker compose -f docker-compose.distributed.yml config -q
docker build --build-arg API_VERSION=develop --build-arg WEBUI_VERSION=develop -t openecoe/one-for-all:local .
```

Ejecútalos en local antes de abrir el PR.

## Publicación

Las imágenes y las versiones se gestionan con tags; consulta [RELEASING.md](RELEASING.md).
