# Publicar una versión

La versión es **común a los tres repos** (`api`, `webui` y `docker`). La próxima es `v1.1.0`.
Los tags `vX.Y.Z` se crean sobre `main` (durante la transición, sobre `develop`) y publican las imágenes en Docker Hub.
La API y la WebUI lanzan después este workflow con la misma versión, que espera a que existan sus imágenes antes de construir.

| Evento | Etiquetas publicadas |
|---|---|
| push a `main` | `:develop` y `:sha-<7>` |
| tag `vX.Y.Z-rc.N` | `:X.Y.Z-rc.N` y `:uat` |
| tag `vX.Y.Z` | `:X.Y.Z` y `:latest` |

## 1. Candidata a UAT

En **cada uno de los tres repos**, sobre el commit de `main` que se quiere probar:

```bash
git switch main && git pull
git tag -a v1.1.0-rc.1 -m "v1.1.0-rc.1"
git push origin v1.1.0-rc.1
```

Comprueba en Actions que los tres workflows terminan y que existen `openecoe/api:1.1.0-rc.1`, `openecoe/webui:1.1.0-rc.1`
y `openecoe/one-for-all:1.1.0-rc.1`, y que `:uat` apunta a ellas:

```bash
docker buildx imagetools inspect openecoe/one-for-all:uat
```

Si UAT encuentra fallos, corrige en `main` y crea `v1.1.0-rc.2`.

## 2. Producción

Con la candidata validada, etiqueta **el mismo commit** (sin rebuild de código nuevo) en los tres repos:

```bash
git tag -a v1.1.0 -m "v1.1.0" v1.1.0-rc.1^{}
git push origin v1.1.0
```

Se publican `:1.1.0` y se mueve `:latest`. Actualiza `CHANGELOG.md` (renombra `[Unreleased]` a `[1.1.0] - AAAA-MM-DD`) antes de etiquetar la candidata.

## 3. Corrección urgente

Si hace falta corregir una versión ya publicada mientras `main` avanza:

```bash
git switch -c release/1.1 v1.1.0
# aplica la corrección (cherry-pick desde main si ya está allí) y abre PR contra release/1.1
git tag -a v1.1.1-rc.1 -m "v1.1.1-rc.1" && git push origin v1.1.1-rc.1
# validada en UAT:
git tag -a v1.1.1 -m "v1.1.1" && git push origin v1.1.1
```

Repite en los repos afectados y lleva la corrección también a `main`.
