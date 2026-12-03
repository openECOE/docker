# Changelog

> Desde la versión 1.1.0 este fichero lo actualiza un PR automático (`docs(changelog): vX.Y.Z`) tras cada versión publicada; no se edita a mano.

Todos los cambios relevantes de este proyecto se documentan aquí.
El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa [versionado semántico](https://semver.org/lang/es/).

## [Unreleased]

### Added
- Publicación de versiones desde este repo: workflows «Preparar candidata» y «Publicar versión», comprobación del título del PR (Conventional Commits),
  `cliff.toml` y `OPENECOE_VERSION` y etiquetas OCI en la imagen. El tag final `vX.Y.Z` ya no compila: retiqueta por digest la candidata.
- `CONTRIBUTING.md`, `RELEASING.md`, plantilla de PR y este `CHANGELOG.md`.
- Workflow `build-one-for-all.yml`: acepta `workflow_dispatch` con la entrada `version`, espera a que existan las imágenes de la API y la WebUI
  y serializa las ejecuciones por versión.
- Los PR validan los `docker-compose` (`docker compose config -q`) y construyen la imagen sin publicarla.
- `.env.example` y `make env`, que genera `.env` con valores aleatorios (F10).

### Changed
- Etiquetas de la imagen: `main` publica `:develop` y `:sha-<7>`; el tag `vX.Y.Z-rc.N` publica `:X.Y.Z-rc.N` y `:uat`; el tag `vX.Y.Z` publica `:X.Y.Z` y `:latest`.
  `master` y `uat` dejan de publicar.
- Los `docker-compose*.yml` leen contraseñas y claves de `.env` (`${VARIABLE:?…}`); ya no hay valores de ejemplo (F10).
- one-for-all sin root sobre la imagen del API (Python 3.15).
- `/run/openecoe` como enlace a `/tmp/openecoe` y acciones con Node 24.
- El estado de los cronómetros y las exportaciones pasa a `/var/lib/openecoe`.

### Fixed
- La CI de los PR ya no falla por la etiqueta `N/merge`.

[Unreleased]: https://github.com/openECOE/openECOE-release/compare/v1.0...HEAD
