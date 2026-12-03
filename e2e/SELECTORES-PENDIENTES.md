# Selectores pendientes

Los elementos de la WebUI sin nombre accesible ya se localizan con `page.getByTestId(...)`
(los `data-testid` los añadió el change f18). Solo quedan los **overlays** (desplegables,
cuadros de confirmación), que no llevan `data-testid`, y algún selector sin identificador.
Los tests los localizan con rol y texto, o con el mejor selector posible, marcado en el
código con `SELECTORES-PENDIENTES`.

| Pantalla | Elemento | Selector actual | `data-testid` propuesto |
|---|---|---|---|
| Panel de control | Opciones de roles (`nz-select`) | `.ant-select-dropdown` + texto | `rol-opcion-<nombre>` |
| Formulario de pregunta | Opciones de área y de tipo (`nz-option-item`) | `.ant-select-dropdown` + texto | `pregunta-area-opcion`, `pregunta-tipo-opcion` |
| Estaciones | Desplegable «Estación padre» del cajón «Añadir estación» y sus opciones | `nz-select` del cajón + `.ant-select-dropdown` + texto (el input interno tapa el marcador) | `estacion-padre`, `estacion-padre-opcion` |
| Información de la ECOE | Cajón de renombrar (sin `data-testid`; el de la lista sí lo lleva) | `.ant-drawer-open` | `ecoe-cajon-renombrar` |
| Cabecera | Opciones del menú de usuario («Ajustes», «Cerrar sesión»; `<li>` sin rol) | `getByText` | `menu-usuario-ajustes`, `menu-usuario-cerrar-sesion` |
| Tablas de configuración | Cuadro de confirmación de borrado (popconfirm) | `getByRole('button', { name: 'Aceptar' })` | `confirmar-borrado` |

Otros hallazgos de accesibilidad: los cuadros de confirmación no tienen `role="dialog"` en el
«popconfirm» de archivar y de borrar fila; las opciones de los `nz-select` no tienen rol `option`.

Sin cubrir por un fallo de la WebUI (fuera de f18): al editar el nombre desde la tarjeta de la lista
(`ecoe-editar` → `ecoe-cajon-editar` → «Aceptar») el cajón no se cierra, la tarjeta conserva el nombre antiguo
y la consola registra un 404. Cuando se corrija, añadir el test.
