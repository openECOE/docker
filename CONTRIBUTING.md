# Guía de contribución (repo `openECOE-release`)

Este repositorio (antes `docker`) construye la imagen **one-for-all** (`openecoe/one-for-all`), que une la API y la WebUI de openECOE.
Gracias por querer colaborar. Resumen del flujo:

1. Haz un **fork** de `openECOE/openECOE-release` y clónalo.
2. Crea tu rama **desde `main`**: `git switch -c mi-cambio main`.
3. Haz tus cambios, con **tests o validaciones** (ver más abajo).
4. Abre un **PR contra `main`** rellenando la plantilla.

> **Transición:** hasta que `master` pase a llamarse `main`, abre los PR contra `develop`.

## Reglas

- **Un PR por funcionalidad y por repositorio** (ver [Un PR por funcionalidad](#un-pr-por-funcionalidad)): si el cambio afecta también
  a la API o a la WebUI, abre un PR en cada repo y enlaza el del otro repo en la descripción.
- **Título del PR en Conventional Commits y commits firmados (DCO)**: ver las dos secciones siguientes.
- **Sin secretos**: no subas contraseñas, tokens ni claves. Las contraseñas y claves van en `.env` (no se versiona; ver [cómo generarlo con `make env`](README.md#como-usar-esta-imagen) y `.env.example`).
  Ningún fichero versionado lleva valores de ejemplo.
- **Abre una issue antes de algo grande** (cambios de arquitectura, nuevos servicios, cambios en el flujo de publicación) para acordar el enfoque.
- PR pequeños, fáciles de revisar.

## Un PR por funcionalidad

Cada PR trata **una sola funcionalidad o corrección**. Si mezclas varias cosas, el commit que queda en `main` (ver más abajo) no se puede
describir con un único título ni revertir por separado. Si el cambio toca también la API o la WebUI, abre un PR en cada repo y enlázalos.

## Título del PR y commits

Los PR se fusionan **solo con squash**: el **título del PR** pasa a ser el mensaje del commit en `main`, y de él sale el número de versión
y las notas de cada versión. Por eso debe seguir [Conventional Commits](https://www.conventionalcommits.org/es/v1.0.0/):

```
tipo(ámbito opcional): descripción en español
```

Una comprobación automática (`pr-title.yml`) rechaza el PR si el título no encaja; basta con editarlo. Tipos y efecto en la versión:

| Tipo | Uso | Versión |
|---|---|---|
| `feat` | funcionalidad nueva | sube la menor (1.1.0 → 1.2.0) |
| `fix` | corrección de un error | sube el parche (1.1.0 → 1.1.1) |
| `perf` | mejora de rendimiento | sube el parche |
| `refactor`, `docs`, `test`, `build`, `ci`, `chore`, `revert` | sin cambio funcional | no suben la versión por sí solos |

Un cambio incompatible se marca con `!` tras el tipo (`feat(api)!: ...`) o con `BREAKING CHANGE:` en el cuerpo, y sube la mayor.

Ejemplos:

```
feat(planificador): elegir el orden de la autoasignación
fix(cronometro): no perder el estado al reiniciar el worker
docs: explicar cómo generar el .env
```

Dentro de la rama puedes hacer los commits que quieras: el squash los une.

## Firma DCO

Todos los commits llevan la línea `Signed-off-by: Nombre <correo>`, con la que certificas el
[Developer Certificate of Origin](https://developercertificate.org/): que eres autor del cambio o tienes derecho a aportarlo con la licencia
del proyecto. Una app de GitHub lo comprueba en cada PR. Se añade con:

```bash
git commit -s -m "feat(planificador): elegir el orden de la autoasignación"
```

Para firmar commits ya hechos en tu rama (por ejemplo, los últimos tres, o todos los de tu rama respecto a `main`):

```bash
git rebase --signoff HEAD~3        # o: git rebase --signoff main
git push --force-with-lease
```

## Entorno local

Requisitos: Docker y Docker Compose. El `README.md` explica el uso de la imagen y los compose de ejemplo.

```bash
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

Las versiones del producto (API, WebUI e imagen one-for-all) se preparan y publican desde este repo con dos workflows manuales;
consulta [RELEASING.md](RELEASING.md).
