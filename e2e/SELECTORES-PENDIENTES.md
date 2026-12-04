# Selectores pendientes

La batería localiza con `getByTestId(...)` todo lo que la WebUI de f19 identifica. Solo queda lo
que no se ha podido resolver, con el motivo.

| Pantalla | Elemento | Cómo se localiza hoy | Motivo |
|---|---|---|---|
| Tablas de configuración (áreas, estaciones, estudiantes, cronograma, usuarios…) | Confirmación de borrado (popconfirm) y la de borrado múltiple de estudiantes | `getByRole('button', { name: 'Aceptar' })` / `.ant-popover` + rol | El popconfirm de ng-zorro 11.4 solo admite texto o plantilla en el título: no admite atributos en el popover ni en sus botones (`confirmar-borrado`, `fase-confirmar-borrado`) |
| Archivar ECOE y borrar fila | `role="dialog"` accesible del popconfirm | — | Misma limitación de ng-zorro 11.4 |
| Cronómetro | Confirmación de «Detener» (popconfirm) | `.ant-popover` + botón «Detener» | Misma limitación |
| Informes (Jodit) | Lista de etiquetas («Insertar etiqueta») y sus entradas; botones «Subir docx» e «Insertar etiqueta» | `.jodit-popup` + texto; `[aria-label=…]` | Las entradas de Jodit no admiten atributos propios |
| Evaluación | `opcion-<id>` en las preguntas de rango | `nz-radio-group` nth + texto | Sus opciones no tienen id en la plantilla |
| Evaluación | `opcion-<id>` en la cuadrícula | último texto con ese nombre | Hay dos grupos renderizados (vertical y horizontal), así que el testid sale duplicado |
| Evaluación | Respuestas única, múltiple y cuadrícula por `opcion-<id>` | por posición y texto | Los tests no conocen el id de la opción; se mantienen por texto. Pendiente de decidir si se leen por la API |
| Estudiantes | Cabeceras de ordenación | `getByRole('columnheader', { name })` | La tabla no define un nombre para ellas |
| Panel de control | Selector de roles del cajón de usuario (`nz-select`, el desplegable se localiza por `rol-opcion-<nombre>`) | `d.locator('nz-select')` | El selector en sí no lleva `data-testid` |
| Planificador | Cabeceras de turno y ronda | `getByRole('heading', { name })` | Solo llevan `data-testid` las celdas (`planificador-celda-<turno>-<ronda>`) |
| Planificador | Opciones y desplegable del selector múltiple de estudiantes | `.ant-select-item-option` + texto | `selector-estudiantes` está en el selector, pero las opciones no llevan `data-testid` |
| Planificador | Panel del calendario y de la hora (`.ant-picker-dropdown`) | `.ant-picker-cell-in-view`, `.ant-picker-time-panel-column` | Overlay de ng-zorro; solo los campos llevan `turno-fecha` y `turno-hora` |
| Cronómetro | Aviso de sonido: la X de la notificación | `aviso-sonido-cerrar` (botón «Activar sonido») | La X de ng-zorro no admite atributos |
| Permisos | Selector de organización (`cambiar-organizacion`) solo existe para el superadministrador | `toHaveCount(0)` | Si no existe, `locator.evaluate` espera hasta agotar el tiempo |

Otros hallazgos de accesibilidad: las opciones de los `nz-select` no tienen rol `option`.

Los trabajos de la API se identifican por la descripción (`Generación de Notas ECOE = <nombre>`).
