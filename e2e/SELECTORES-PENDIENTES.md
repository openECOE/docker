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
| Cronograma | Flechas de subir y bajar fase (botones sin nombre accesible) | `button:has(.anticon-caret-down)` | `fase-subir`, `fase-bajar` |
| Cronograma | Duración de la fase (`nz-statistic`) y confirmación de «Eliminar» fase (popconfirm con botón «Eliminar») | `.ant-statistic` y `.ant-popover` + rol | `fase-duracion`, `fase-confirmar-borrado` |
| Cronograma | Desplegable de sonido del evento y campo de texto de la fila en edición (sin placeholder) | `nz-select` del modal + `.ant-select-dropdown` + texto; `getByRole('textbox').last()` | `evento-sonido`, `evento-sonido-opcion`, `evento-texto` |
| Estudiantes | «+» de la cabecera de la tabla (no lleva `tabla-anadir`) | `button:has(.anticon-plus-circle)` | `tabla-anadir` |
| Estudiantes | Campos de la fila en edición (DNI, apellidos, nombre) y cabeceras de ordenación | `getByRole('textbox')` por posición; `getByRole('columnheader')` | `estudiante-dni`, `estudiante-apellidos`, `estudiante-nombre` |
| Estudiantes | Botón «Eliminar» de selección múltiple y su confirmación | `getByRole('button', { name: 'Eliminar' })` + `Aceptar`/`Eliminar` | `estudiantes-borrar-seleccion` (existe en usuarios) |
| Planificador | Botones «Exportar»/«Importar» y la entrada de fichero Excel (`input[type=file]` oculto) | `getByRole('button', { name: 'Exportar' })`; `input[type=file][accept*="spreadsheetml"]` | `planificador-exportar`, `planificador-importar`, `planificador-importar-fichero` |
| Planificador | Celda ronda × turno (`app-planner-selector`, contador «n / capacidad» y lápiz) y cabeceras de ronda y turno | `locator('app-planner-selector')`, `getByRole('heading')` | `planificador-celda-<turno>-<ronda>` |
| Planificador | Aviso fijo «Quedan N estudiantes sin asignar» (el mismo texto sale también en un mensaje emergente) | `getByRole('heading', { name })` | `planificador-sin-asignar` |
| Planificador | Selector de criterio del modal de autoasignación y sus opciones; selector múltiple de estudiantes y botón «Eliminar» de cada estudiante asignado | `nz-select` del modal + `.ant-select-item-option` + texto | `autoasignacion-criterio`, `autoasignacion-criterio-<AZ\|ZA\|DNI\|RANDOM>`, `selector-estudiantes`, `selector-quitar-<dni>` |
| Planificador | Selectores de fecha y hora del modal de turno (calendario y panel de hora) | `getByPlaceholder` + `.ant-picker-cell-in-view` + `.ant-picker-time-panel-column` | `turno-fecha`, `turno-hora` |
| Planificador | Cajón de errores de importación de Excel (un mensaje por fila) | `.ant-drawer-open` con texto «Errores» | `planificador-errores-importacion` |
| Evaluadores | «+» de la cabecera de la tabla (no lleva `tabla-anadir`) | `button:has(.anticon-plus-circle)` | `tabla-anadir` |
| Evaluadores | Selector de usuario (correo) y selector múltiple de estaciones del modal «Añadir evaluador» y sus opciones | `nz-select` por posición + `.ant-select-item-option` + texto | `evaluador-correo`, `evaluador-estaciones`, `evaluador-opcion-<texto>` |
| Evaluadores | Cajón de errores de importación (un mensaje por fila) | `.ant-drawer-open` con texto «Errores» | `importar-errores` |
| Cronómetro | Botones «Iniciar», «Pausar todo»/«Continuar todo», «Detener», «Activar bucle» y «Pausar»/«Continuar» de la tarjeta de ronda (el nombre accesible de «Detener» no lo encuentra `getByRole`) | `getByRole('button', { name })`; `getByText('Detener')` | `crono-iniciar`, `crono-pausar-todo`, `crono-detener`, `crono-bucle`, `crono-ronda-pausar-<idRonda>` |
| Cronómetro | Cuenta atrás de la ronda (también en la pantalla externa y en la evaluación) y «Vuelta n/m» | `getByText(/^\d\d:\d\d Fase corta/)`, `getByText('(Vuelta 1/2)')` | `crono-cuenta-atras`, `crono-vuelta` |
| Cronómetro | Aviso «Sonido desactivado» (notificación): tapa el enlace «Poner en borrador» de la cabecera hasta que se cierra | `.ant-notification-notice-close` | `aviso-sonido`, `aviso-sonido-cerrar` |
| Cronómetro | Enlace «Poner en borrador» de la pantalla del cronómetro y cuadro de error de cambio de estado (modal de confirmación) | `getByText('Poner en borrador')`; `getByRole('dialog')` | `crono-borrador`, `error-estado-ecoe` |
| Pantalla externa | Lista de cronómetros activos: fila de la ECOE y botón de cada ronda | `locator('nz-list-item').filter({ hasText })` + `getByText('Ronda uno')` | `outside-ecoe-<id>`, `outside-ronda-<id>` |

Otros hallazgos de accesibilidad: los cuadros de confirmación no tienen `role="dialog"` en el
«popconfirm» de archivar y de borrar fila; las opciones de los `nz-select` no tienen rol `option`.

Sin cubrir por un fallo de la WebUI (fuera de f18): al editar el nombre desde la tarjeta de la lista
(`ecoe-editar` → `ecoe-cajon-editar` → «Aceptar») el cajón no se cierra, la tarjeta conserva el nombre antiguo
y la consola registra un 404. Cuando se corrija, añadir el test.

Planificador: con una ronda recién creada en la misma sesión, Playwright ve el modal «Añadir turno» tapando el
calendario de fecha (el clic en un día se reintenta hasta agotar el tiempo), aunque a la vista se ve bien. El test crea
primero el turno y después la ronda; conviene revisar el apilado (`z-index`) del calendario en el modal.

Cronómetro: tras archivar o pasar a borrador una ECOE cuyo hilo de ronda sigue vivo (por ejemplo, justo después de abortar o de terminar la
ronda), el cronómetro no puede borrar su configuración (409 que la API solo registra) y la ECOE sigue apareciendo en la lista de la
pantalla externa (`/outside`, «Crónometros activos»), aunque esté archivada. La batería espera 1,5 s tras abortar antes de archivar.

Evaluación (`/ecoe/<id>/eval`): el selector de fecha/ronda/turno son `<h3>` clicables sin `data-testid` (`eval-fecha`,
`eval-ronda`, `eval-turno`). En la pantalla de evaluar no hay identificadores por pregunta: las respuestas se localizan por
posición (`nz-radio-group` nth 0 y 1 para única y rango), por el botón con el nombre de la opción (múltiple) y por
«el último texto con ese nombre» (cuadrícula, que no usa `nz-radio-group`). Hacen falta `data-testid="pregunta-<orden>"`
con `opcion-<id>` en cada opción, y `alumno-anterior` / `alumno-siguiente` (hoy se buscan por los iconos `.anticon-left` y
`.anticon-right`). La cabecera del cronómetro se localiza por su texto («mm:ss Fase corta»): conviene `evaluacion-cronometro`.

Resultados (`/ecoe/<id>/results…`): los botones «Generar»/«Descargar» (informes y datos de la ECOE) y «Comprobar» (notas e
ítems) se localizan por texto y posición (`first`/`last`); hacen falta `data-testid` (`resultados-generar-informes`,
`resultados-descargar-informes`, `resultados-generar-datos`, `resultados-descargar-datos`, `resultados-comprobar-notas`,
`resultados-comprobar-items`). Las tablas de notas, notas por área e ítems se localizan por orden de `nz-table`
(`tabla-notas`, `tabla-notas-area`, `tabla-items`). La barra de progreso está en 0 % aunque el trabajo haya terminado.

Informes (`…/results/generate-reports`): el editor (Jodit) está en un `iframe` y sus botones se localizan por `aria-label`
(«Subir docx», «Insertar etiqueta»); hacen falta `informes-editor`, `informes-guardar`, `informes-generar` y un
identificador de la lista de etiquetas. Los trabajos de la API se identifican por la descripción
(`Generación de Notas ECOE = <nombre>`).

Permisos: el selector de organización (`cambiar-organizacion`) solo existe para el superadministrador; si no existe el
elemento, `locator.evaluate` espera hasta agotar el tiempo (usar `toHaveCount(0)`).
