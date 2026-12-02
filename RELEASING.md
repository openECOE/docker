# Publicar una versión de openECOE

La versión es **común a los tres repos** (`openECOE-API`, `openECOE-WebUI-ng` y `openECOE-release`) y se prepara y publica **desde este repo**
con dos workflows manuales (pestaña *Actions*): «Preparar candidata» y «Publicar versión».

| Evento | Qué ocurre |
|---|---|
| push a `main` | publica `:develop` y `:sha-<7>` de la imagen del repo |
| tag `vX.Y.Z-rc.N` | compila y publica `:X.Y.Z-rc.N` y mueve `:uat` |
| tag `vX.Y.Z` | **no compila**: ya existe, lo crea «Publicar versión» |
| «Publicar versión» | retiqueta por digest las imágenes de la candidata como `:X.Y.Z` y `:latest` |

Las imágenes finales son, por tanto, **exactamente las mismas** (mismo digest) que se validaron en UAT.
Cada imagen lleva `org.opencontainers.image.version` y `org.opencontainers.image.revision` y la variable `OPENECOE_VERSION`.

## 1. Preparar la candidata

*Actions → Preparar candidata → Run workflow*. Entradas opcionales: `version` (X.Y.Z) y `rama` (por defecto `main`).

El workflow:

1. calcula la versión (ver abajo) y el número `N` de candidata (1 + el mayor `-rc` existente de esa versión en cualquiera de los tres repos);
2. crea el tag anotado `vX.Y.Z-rc.N` en la punta de `rama` de los tres repos y lo empuja con el token de la GitHub App (así se lanzan sus workflows);
3. crea en este repo una *prerelease* «openECOE vX.Y.Z-rc.N» con las notas de API, WebUI e imagen.

**Cálculo de la versión.** Con `git-cliff` se mira, en cada repo, los commits convencionales desde la última versión final (`vX.Y.Z`; las `-rc` no cuentan)
y se toma la mayor de las tres propuestas. Ejemplo: última versión `1.1.0`; en API hay un `fix` y en WebUI un `feat` → API propone `1.1.1`, WebUI `1.2.0`,
se publica `1.2.0`. Si ningún repo tiene `feat`, `fix`, `perf` ni cambios incompatibles desde la última final, el workflow falla con un mensaje claro.

**Forzar la versión.** Indica `version` (por ejemplo `2.0.0`): se valida `X.Y.Z` y se usa tal cual.

**Primera versión (`1.1.0`).** Aún no hay tags finales con historial convencional, así que no hay nada que calcular: se lanza **a mano** con `version = 1.1.0`.
Sus notas no salen de los commits, sino del apartado `[Unreleased]` del `CHANGELOG.md` de cada repo: tras la candidata, edita las notas de la prerelease
y de la release final con ese contenido. A partir de `1.1.0` las notas y el `CHANGELOG.md` se generan solos.

## 2. Validar en UAT

Comprueba que los tres workflows de los tags terminan y que existen `openecoe/api:X.Y.Z-rc.N`, `openecoe/webui:X.Y.Z-rc.N` y `openecoe/one-for-all:X.Y.Z-rc.N`
(y que `:uat` apunta a ellas):

```bash
docker buildx imagetools inspect openecoe/one-for-all:uat
```

Despliega `:uat` y prueba.

## 3. Si falla: nueva candidata

Corrige en `main` con un PR normal y vuelve a lanzar «Preparar candidata»: saldrá `vX.Y.Z-rc.(N+1)` sobre la nueva punta de `main`.

## 4. Publicar la versión

*Actions → Publicar versión → Run workflow*. Entrada opcional `candidata` (`vX.Y.Z-rc.N`); si falta, se usa la última prerelease de este repo.

El job usa el *environment* `production`: **espera una aprobación** antes de ejecutarse. Por ahora solo Alberto Moreno puede aprobar, y puede aprobar lo que él mismo lanza.

El workflow, sin compilar nada:

1. valida la candidata y que el tag existe en los tres repos;
2. retiqueta `openecoe/api`, `openecoe/webui` y `openecoe/one-for-all` (`:X.Y.Z-rc.N` → `:X.Y.Z` y `:latest`, por digest) y comprueba el digest;
3. crea `vX.Y.Z` en los tres repos sobre **el mismo commit** que `vX.Y.Z-rc.N`;
4. publica las Releases (API, WebUI y «openECOE vX.Y.Z», esta marcada como *latest*);
5. abre en cada repo un PR `docs(changelog): vX.Y.Z` que añade la sección al `CHANGELOG.md`, con commit firmado por el bot (DCO). **Hay que fusionar esos tres PR.**

## 5. Corrección urgente

Para corregir una versión ya publicada mientras `main` avanza:

```bash
git switch -c release/1.1 v1.1.0
git push origin release/1.1          # en cada repo afectado (si no, el workflow no encuentra la rama)
```

1. Abre un PR contra `release/1.1` con la corrección (título `fix(...)`) y fusiónalo.
2. *Preparar candidata* con `rama = release/1.1` (la versión sale como `1.1.1`, o fuérzala con `version`). La rama debe existir en los tres repos; si no
   cambia nada en uno, créala igualmente desde el mismo tag.
3. Valida en UAT y lanza *Publicar versión*.
4. **Lleva la corrección también a `main`** (PR con cherry-pick o el mismo cambio) para que no se pierda en la siguiente versión.

## 6. Requisitos de configuración

- **GitHub App «Tokens openECOE Bot»** de la organización `openECOE`, instalada solo en `openECOE-API`, `openECOE-WebUI-ng` y `openECOE-release`, con permisos de
  repositorio: *Actions: read & write*, *Contents: read & write* (tags y ramas) y *Pull requests: read & write* (PR del changelog). La app debe poder empujar tags
  aunque haya reglas de protección (se añade como excepción en los *rulesets*).
- **Secretos de la organización**: `APP_ID` y `APP_PRIVATE_KEY` (clave privada de la app, en PEM), disponibles para `openECOE-API`, `openECOE-WebUI-ng` y
  `openECOE-release`. No se usan tokens personales.
- **Environment `production`** en este repo (*Settings → Environments*), con aprobadores obligatorios (hoy, solo Alberto Moreno).
- **Docker Hub**: secretos `DOCKERHUB_USERNAME` y `DOCKERHUB_TOKEN` en los tres repos (con permiso de escritura en `openecoe/api`, `openecoe/webui` y `openecoe/one-for-all`).
- Los repos usan fusión solo con squash y la app de DCO; el título del PR lo valida `pr-title.yml`.
