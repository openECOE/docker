# Selectores pendientes

Elementos de la WebUI que no se pueden localizar con `getByRole`, `getByLabel`,
`getByPlaceholder` o `getByText` (no tienen nombre accesible o es ambiguo). Hoy los tests
usan el mejor selector posible (marcado en el código con `SELECTORES-PENDIENTES`); la WebUI
añadirá los `data-testid` propuestos en una ronda posterior y los tests pasarán a usarlos
(`page.getByTestId(...)`).

| Pantalla | Elemento | Selector actual (frágil) | `data-testid` propuesto |
|---|---|---|---|
| Login | Ojo de mostrar/ocultar contraseña | `.eye-icon` | `login-ver-contrasena` |
| Cabecera | Menú de usuario (enlace con el nombre) | `app-usermenu a` | `menu-usuario` |
| Inicio | «+» de la tarjeta «Crear nueva ECOE» | `nz-card a:has(.anticon-plus)` | `ecoe-crear` |
| Inicio | Botón de entrar en una ECOE (solo icono) | `a[href$="/admin"]` / `getByRole('link')` de la tarjeta | `ecoe-abrir` |
| Inicio | Editar nombre de la ECOE (icono lápiz) | `a:has(.anticon-edit)` | `ecoe-editar` |
| Inicio | Exportar la ECOE (icono descarga) | `a:has(.anticon-download)` | `ecoe-exportar` |
| Inicio | Duplicar la ECOE (icono copia) | `a:has(.anticon-copy)` | `ecoe-duplicar` |
| Inicio | Tarjeta de una ECOE | `nz-card` filtrada por el nombre | `ecoe-tarjeta` (con el nombre en un atributo) |
| Inicio | Cajones «Crear» y «Editar» (mismos textos, ambos en el DOM) | `.ant-drawer-open` | `ecoe-cajon-crear`, `ecoe-cajon-editar` |
| Inicio | Zona de importar ECOE (input de fichero oculto) | `.ant-drawer-open input[type=file]` | `ecoe-importar-fichero` |
| Información de la ECOE | Lápiz de renombrar | `.ant-page-header-heading-title a:has(.anticon-edit)` | `ecoe-renombrar` |
| Información de la ECOE | «Publicar ECOE», «Poner en borrador» y «Archivar ECOE» (son `<a>` sin rol de botón) | `getByText(...)` | `ecoe-publicar`, `ecoe-borrador`, `ecoe-archivar` |
| Información de la ECOE | Título con el nombre | `.ant-page-header-heading-title` | `ecoe-titulo` |
| Inicio (archivadas) | «Restaurar ECOE» (no es un botón) | `getByText('Restaurar ECOE')` | `ecoe-restaurar` |
| Pie | Punto de aviso de caché | `.version-warning-dot` | `version-aviso-cache` |

Otros hallazgos de accesibilidad: los dos cajones (crear y editar) exponen controles con el
mismo nombre accesible («Nombre de la ECOE», «Crear/Aceptar») aunque solo uno esté abierto, y
los cuadros de confirmación no tienen `role="dialog"` en el «popconfirm» de archivar.
