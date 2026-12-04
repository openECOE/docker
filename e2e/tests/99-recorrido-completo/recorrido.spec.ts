import fs from 'fs';
import JSZip from 'jszip';
import { test, expect } from '../../fixtures';
import { abrirCrearEcoe, cajon, cajonCrearEcoe, fila, irAInicio, iniciarSesion, tarjetaEcoe } from '../../fixtures/pantalla';
import type { Page } from '@playwright/test';

// Sección 99 · recorrido completo, de principio a fin y solo desde la pantalla: la API únicamente comprueba y limpia.
// Datos del recorrido (máximo 8 puntos: única 3 + rango 5):
//   Ana Alonso: única «Opción 2» (3) + rango 4 → 7 puntos · Beto Bravo: única «Opción 1» (0) + rango 2 → 2 puntos.

const RAIZ = '/backend/api/v1';
const CLAVE = 'E2e-Recorrido-1Aa';
const SIN_SESION = { cookies: [], origins: [] };
const PLACEHOLDER_NOMBRE = 'Introduzca el nombre...';
/** Modal abierto con ese título (sin título, cualquiera): así no se confunde con uno que se está cerrando con su animación. */
const modal = (page: Page, titulo?: string | RegExp) =>
  titulo ? page.locator('.ant-modal').filter({ has: page.locator('.ant-modal-title', { hasText: titulo }) }) : page.locator('.ant-modal');

/** Elige una opción de un `nz-select` abierto (las opciones no tienen rol accesible; ver SELECTORES-PENDIENTES.md). */
const elegirOpcion = (page: Page, texto: string) => page.locator('.ant-select-dropdown').getByText(texto, { exact: true }).click();

/** Rellena el formulario de pregunta del cajón abierto. `puntos` son los de cada opción (o el de «Puntos» en rango). */
async function rellenarPregunta(
  page: Page,
  d: { referencia: string; descripcion: string; rango?: number; puntos: number[] },
): Promise<void> {
  const c = cajon(page);
  await c.getByPlaceholder('Referencia').fill(d.referencia);
  await c.getByTestId('pregunta-area').click();
  await elegirOpcion(page, 'Anamnesis');
  if (d.rango) {
    await c.getByTestId('pregunta-tipo').click();
    await elegirOpcion(page, 'Rango de valores');
  }
  await c.getByPlaceholder('Descripción...').first().fill(d.descripcion);
  if (d.rango) await c.getByRole('textbox', { name: 'Número de divisiones' }).fill(String(d.rango));
  for (let i = 0; i < d.puntos.length; i++) {
    if (!d.rango) {
      if (i > 0) await c.getByRole('button', { name: 'Añadir opción' }).click();
      await c.getByPlaceholder('Descripción...').nth(i + 1).fill(`Opción ${i + 1}`);
    }
    await c.getByPlaceholder('Puntos').nth(i).fill(String(d.puntos[i]));
  }
}

/** Elige día y hora en el modal de turno (escribir la fecha no actualiza el formulario; ver la sección 09). */
async function elegirFechaHora(page: Page, dia: string, hora: string, minutos: string): Promise<void> {
  const m = modal(page, 'Añadir turno');
  const panel = page.locator('.ant-picker-dropdown:not(.ant-picker-dropdown-hidden)');
  const campoFecha = m.getByPlaceholder('Seleccionar fecha...');
  // El calendario a veces se cierra al abrirse o el modal intercepta el clic (ver SELECTORES-PENDIENTES.md): se repite
  // hasta que el campo de fecha tiene valor.
  await expect(async () => {
    await campoFecha.click();
    await panel.locator('.ant-picker-cell-in-view').getByText(dia, { exact: true }).click({ force: true, timeout: 2000 });
    await expect(campoFecha).not.toHaveValue('', { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await m.getByPlaceholder('Elegir hora...').click();
  await panel.locator('.ant-picker-time-panel-column').nth(0).getByText(hora, { exact: true }).click();
  await panel.locator('.ant-picker-time-panel-column').nth(1).getByText(minutos, { exact: true }).click();
  await panel.getByRole('button', { name: 'Aceptar' }).click();
}

const idDe = (r: { $uri: string }) => Number(String(r.$uri).split('/').pop());

test('recorrido completo: de crear la ECOE a generar el informe, solo desde la pantalla', async ({ page, browser, baseURL, api, nombre }) => {
  test.setTimeout(290_000);
  const nombreEcoe = nombre('recorrido');
  const emailEvaluador = `${nombre('recorrido').toLowerCase()}-ev@e2e.test`;
  // Limpieza (en orden inverso): usuario ← permisos ← cronómetro ← archivar la ECOE.
  api.limpiarEcoe(nombreEcoe);
  api.limpiarUsuario(emailEvaluador);
  let ecoeId = 0;

  await test.step('1. crear la ECOE', async () => {
    await irAInicio(page);
    const campo = await abrirCrearEcoe(page);
    await campo.fill(nombreEcoe);
    await cajonCrearEcoe(page).getByRole('button', { name: 'Crear' }).click();
    await expect(tarjetaEcoe(page, nombreEcoe)).toBeVisible();
    await expect.poll(() => api.estadoEcoe(nombreEcoe)).toBe('DRAFT');
    const ecoe = (await api.ecoePorNombre(nombreEcoe))!;
    ecoeId = ecoe.id;
    api.abortarCronometroAlTerminar(ecoe);
  });
  const admin = (ruta: string) => `/ecoe/${ecoeId}/admin${ruta}`;

  await test.step('2. área, estaciones y un bloque con preguntas de respuesta única y de rango', async () => {
    await page.goto(admin('/areas'));
    await page.getByTestId('tabla-anadir').click();
    await cajon(page).getByPlaceholder(PLACEHOLDER_NOMBRE).first().fill('Anamnesis');
    await cajon(page).getByPlaceholder('Introduzca el código...').first().fill('1');
    await cajon(page).getByRole('button', { name: 'Guardar' }).click();
    await expect(fila(page, 'Anamnesis')).toContainText('1');

    await page.goto(admin('/stations'));
    await page.getByTestId('tabla-anadir').click();
    const c = cajon(page);
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).first().fill('Estación uno');
    await c.getByRole('button', { name: 'Añadir estación' }).click();
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).last().fill('Estación dos');
    await c.getByRole('button', { name: 'Guardar' }).click();
    await expect(fila(page, 'Estación dos')).toContainText('2');

    await expect.poll(async () => (await api.listarRecurso('stations', { ecoe: ecoeId })).length).toBe(2);
    const estaciones = await api.listarRecurso('stations', { ecoe: ecoeId });
    const uno = estaciones.find((e) => e.name === 'Estación uno');
    const urlUno = admin(`/stations/${idDe(uno)}`);
    await page.goto(urlUno);
    await page.getByRole('button', { name: 'Añadir bloque' }).click();
    await cajon(page).getByRole('textbox', { name: PLACEHOLDER_NOMBRE }).fill('Bloque uno');
    await cajon(page).getByRole('button', { name: 'Siguiente' }).click();
    await rellenarPregunta(page, { referencia: 'U1', descripcion: 'Pregunta única', puntos: [0, 3] });
    await cajon(page).getByRole('button', { name: 'Continuar' }).click();
    await cajon(page).getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Bloque uno', { exact: true })).toBeVisible();
    await expect.poll(async () => (await api.listarRecurso('questions', { station: idDe(uno) })).length).toBe(1);

    // La segunda pregunta (rango) se añade al bloque; se recarga para que reciba su orden.
    await page.goto(urlUno);
    await page.getByText('Bloque uno', { exact: true }).click();
    await page.getByRole('button', { name: 'Añadir pregunta' }).first().click();
    await rellenarPregunta(page, { referencia: 'G1', descripcion: 'Pregunta de rango', rango: 5, puntos: [5] });
    await cajon(page).getByRole('button', { name: 'Guardar' }).click();
    await expect
      .poll(async () => (await api.listarRecurso('questions', { station: idDe(uno) })).map((q) => JSON.parse(q.question_schema).type).sort())
      .toEqual(['radio', 'range']);
    await expect
      .poll(async () => (await api.listarRecurso('questions', { station: idDe(uno) })).map((q) => q.max_points).sort())
      .toEqual([3, 5]);
  });

  await test.step('3. cronograma con una fase y un evento', async () => {
    await page.goto(admin('/schedule'));
    await page.getByRole('button', { name: 'Añadir Fase' }).click();
    await modal(page, 'Añadir Fase').getByPlaceholder(PLACEHOLDER_NOMBRE).fill('Fase corta');
    await modal(page, 'Añadir Fase').getByPlaceholder('minutos').fill('3');
    await modal(page, 'Añadir Fase').getByPlaceholder('segundos').fill('0');
    await modal(page, 'Añadir Fase').getByRole('button', { name: 'Guardar' }).click();
    await expect(modal(page, 'Añadir Fase')).toBeHidden();
    await expect(page.getByRole('tab', { name: 'Fase corta' })).toBeVisible();

    await page.getByRole('button', { name: 'Añadir Evento' }).click();
    await modal(page, 'Añadir Evento').getByPlaceholder('minutos').fill('1');
    await modal(page, 'Añadir Evento').getByPlaceholder('Introduzca el texto...').fill('Aviso');
    await modal(page, 'Añadir Evento').getByRole('button', { name: 'Guardar' }).click();
    await expect(modal(page, 'Añadir Evento')).toBeHidden();
    await expect(page.getByRole('row', { name: /01:00.*Aviso/ })).toBeVisible();

    await expect.poll(async () => (await api.listarRecurso('stages', { ecoe: ecoeId })).map((f) => [f.name, f.duration])).toEqual([['Fase corta', 180]]);
    const [fase] = await api.listarRecurso('stages', { ecoe: ecoeId });
    const [horario] = await api.listarRecurso('schedules', { stage: idDe(fase) });
    await expect
      .poll(async () => (await api.listarRecurso('events', { schedule: idDe(horario) })).map((e) => [e.time, e.text]).sort((a, b) => a[0] - b[0]))
      .toEqual([[0, 'Iniciar'], [60, 'Aviso'], [180, 'Fin']]);
  });

  await test.step('4. dos estudiantes', async () => {
    await page.goto(admin('/students'));
    await page.locator('button:has(.anticon-plus-circle)').click();
    const c = cajon(page);
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).first().fill('Ana');
    await c.getByPlaceholder('Introduzca los apellidos...').first().fill('Alonso');
    await c.getByPlaceholder('Introduzca el DNI...').first().fill('11000001A');
    await c.getByRole('button', { name: 'Añadir estudiante' }).click();
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).last().fill('Beto');
    await c.getByPlaceholder('Introduzca los apellidos...').last().fill('Bravo');
    await c.getByPlaceholder('Introduzca el DNI...').last().fill('11000002B');
    await c.getByRole('button', { name: 'Guardar' }).click();
    await expect(fila(page, '11000001A')).toContainText('Ana');
    await expect(fila(page, '11000002B')).toContainText('Beto');
    await expect
      .poll(async () => (await api.listarRecurso('students', { ecoe: ecoeId })).map((e) => e.dni).sort())
      .toEqual(['11000001A', '11000002B']);
  });

  await test.step('5. planificador: turno de hoy, ronda y autoasignación', async () => {
    await page.goto(admin('/planner'));
    await page.getByRole('button', { name: 'Añadir turno' }).click();
    await modal(page, 'Añadir turno').getByRole('textbox').first().fill('T1');
    // El día 15 del mes visible es el que usa la sección 09 (los días de la primera fila se quedan tapados por el pie del modal).
    await elegirFechaHora(page, '15', '09', '30');
    await modal(page, 'Añadir turno').getByRole('button', { name: 'Aceptar' }).click();
    await expect(modal(page, 'Añadir turno')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'T1' })).toBeVisible();

    await page.getByRole('button', { name: 'Añadir ronda' }).click();
    await modal(page, 'Añadir ronda').getByRole('textbox').nth(0).fill('R1');
    await modal(page, 'Añadir ronda').getByRole('textbox').nth(1).fill('Ronda uno');
    await modal(page, 'Añadir ronda').getByRole('button', { name: 'Aceptar' }).click();
    await expect(modal(page, 'Añadir ronda')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'R1' })).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Quedan 2 estudiantes sin asignar' })).toBeVisible();
    await page.getByRole('button', { name: 'Autoasignación de Estudiantes' }).click();
    await modal(page, 'Autoasignación').locator('nz-select').click();
    await page.locator('.ant-select-item-option').filter({ hasText: 'Apellidos y nombre (A-Z)' }).click();
    await modal(page, 'Autoasignación').getByRole('button', { name: 'Aceptar' }).click();
    await expect(modal(page, 'Autoasignación')).toBeHidden();
    await expect(page.getByRole('heading', { name: /Quedan \d+ estudiantes? sin asignar/ })).toHaveCount(0);

    await expect
      .poll(async () => (await api.listarRecurso('students', { ecoe: ecoeId })).map((e) => [e.dni, e.planner_order]).sort())
      .toEqual([['11000001A', 1], ['11000002B', 2]]);
  });

  await test.step('6. evaluador asignado a la estación', async () => {
    // El usuario evaluador se crea en el panel de control (rol `evaluator`) y se asigna desde la ECOE.
    await page.goto('/control-panel/users');
    await page.getByTestId('tabla-anadir').click();
    const d = page.getByRole('dialog');
    await d.getByRole('textbox', { name: 'Correo electrónico' }).fill(emailEvaluador);
    await d.getByRole('textbox', { name: 'Contraseña', exact: true }).fill(CLAVE);
    await d.getByRole('textbox', { name: 'Confirme la contraseña' }).fill(CLAVE);
    await d.getByRole('textbox', { name: 'Nombre' }).fill('Evaluadora');
    await d.getByRole('textbox', { name: 'Apellidos' }).fill('Recorrido');
    await d.locator('nz-select').click();
    await elegirOpcion(page, 'evaluator');
    await page.keyboard.press('Escape');
    await d.getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.getByRole('row').filter({ hasText: emailEvaluador })).toContainText('evaluator');
    await expect.poll(async () => (await api.listarRecurso('users')).some((u) => u.email === emailEvaluador)).toBe(true);
    const usuario = (await api.listarRecurso('users')).find((u) => u.email === emailEvaluador)!;
    // Antes de borrar el usuario hay que quitarle sus permisos.
    api.registrar('borrar los permisos del evaluador', async () => {
      for (const p of await api.listarRecurso('permissions', { user: idDe(usuario) })) await api.borrarRecurso(p.$uri);
    });

    await page.goto(admin('/evaluators'));
    await page.locator('button:has(.anticon-plus-circle)').first().click();
    await modal(page, 'valuador').locator('nz-select').nth(0).click();
    await page.locator('.ant-select-item-option').filter({ hasText: emailEvaluador }).click();
    await modal(page, 'valuador').locator('nz-select').nth(1).click();
    await page.locator('.ant-select-item-option').filter({ hasText: 'Estación uno' }).click();
    await page.keyboard.press('Escape');
    await modal(page, 'valuador').getByRole('button', { name: 'Aceptar' }).click();
    await expect(modal(page, 'valuador')).toBeHidden();
    await expect(fila(page, emailEvaluador)).toContainText('Estación uno');

    const estacionUno = (await api.listarRecurso('stations', { ecoe: ecoeId })).find((e) => e.name === 'Estación uno');
    await expect.poll(() => api.estacionesEvaluables(usuario.$uri)).toEqual([idDe(estacionUno)]);
  });

  await test.step('7. publicar y empezar la ronda en el cronómetro', async () => {
    await page.goto(admin(''));
    await page.getByTestId('ecoe-publicar').click();
    await expect(page.getByTestId('ecoe-borrador')).toBeVisible();
    await expect.poll(() => api.estadoEcoe(nombreEcoe)).toBe('PUBLISHED');

    await page.goto(`/ecoe/${ecoeId}/chrono`);
    await expect(page.getByText('RONDA UNO')).toBeVisible();
    // El aviso de sonido no siempre aparece: se cierra solo si está a la vista, sin esperarlo.
    const aviso = page.locator('.ant-notification-notice-close').first();
    if (await aviso.isVisible()) await aviso.click();
    await page.getByRole('button', { name: 'Iniciar' }).click();
    await expect
      .poll(async () => Object.values(await api.estadoRondas(ecoeId)))
      .toEqual(['RUNNING']);
  });

  await test.step('8. como evaluador, evaluar a los dos estudiantes', async () => {
    const contexto = await browser.newContext({ baseURL, ignoreHTTPSErrors: true, storageState: SIN_SESION });
    try {
      const ev = await contexto.newPage();
      await iniciarSesion(ev, emailEvaluador, CLAVE);
      await ev.goto(`/ecoe/${ecoeId}/eval`);
      await ev.getByRole('heading', { name: /^T1 - \d{1,2}:\d\d/ }).click();
      await expect(ev.getByText('Pregunta única')).toBeVisible();
      await expect(ev.getByText('ALONSO, ANA')).toBeVisible();
      // Controles sin `data-testid` (ver SELECTORES-PENDIENTES.md): grupos de botones en el orden de las preguntas.
      const unica = (opcion: string) => ev.locator('nz-radio-group').nth(0).getByText(opcion, { exact: true });
      const rango = (valor: number) => ev.locator('nz-radio-group').nth(1).getByText(String(valor), { exact: true });

      await unica('Opción 2').click();
      await rango(4).click();
      await ev.locator('button:has(.anticon-right)').first().click();
      await expect(ev.getByText('BRAVO, BETO')).toBeVisible();
      await unica('Opción 1').click();
      await rango(2).click();

      const respuestas = async () => {
        const porEstudiante: Record<string, number> = {};
        // Solo las respuestas de los estudiantes de esta ECOE (el DNI se repite en otras ECOE del entorno).
        for (const est of await api.listarRecurso('students', { ecoe: ecoeId })) {
          const respuestas = await api.listarRecurso('answers', { student: idDe(est) });
          porEstudiante[est.dni] = respuestas.reduce((t, r) => t + r.points, 0);
        }
        return porEstudiante;
      };
      await expect.poll(respuestas).toEqual({ '11000001A': 7, '11000002B': 2 });
    } finally {
      await contexto.close();
    }
  });

  await test.step('9. como administrador, generar los resultados y comprobar las notas', async () => {
    await page.goto(`/ecoe/${ecoeId}/results`);
    const generar = page.getByRole('button', { name: 'Generar', exact: true }).last();
    const descargar = page.getByRole('button', { name: 'Descargar', exact: true }).last();
    await generar.click();
    await expect(descargar).toBeEnabled({ timeout: 60_000 });

    await page.goto(`/ecoe/${ecoeId}/results/grades`);
    const tabla = page.locator('nz-table').nth(0);
    await expect(tabla).toBeVisible();
    const filas = async () => {
      const celdas = await tabla.locator('tbody tr').evaluateAll((trs) =>
        trs.map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => (td.textContent ?? '').trim())),
      );
      return celdas.filter((f) => f.some((t) => t !== '')).map((f) => f.slice(1));
    };
    // Aciertos, puntos, nota absoluta (puntos / 8 · 10) y relativa (puntos / mejor puntuación · 10); se reintenta hasta que cargan.
    await expect.poll(filas).toEqual([
      ['Alonso', 'Ana', '11000001A', '87.50%', '7 / 8', '8.75', '10.00'],
      ['Bravo', 'Beto', '11000002B', '25.00%', '2 / 8', '2.50', '2.86'],
    ]);
    const datos = await (await api.peticiones.get(`${RAIZ}/ecoes/${ecoeId}/results`)).json();
    // La API no garantiza el orden de la lista: se ordena por posición.
    expect(datos.map((d: any) => [d.dni, d.points, d.max_points, d.pos]).sort((a: any, b: any) => a[3] - b[3])).toEqual([
      ['11000001A', 7, 8, 1],
      ['11000002B', 2, 8, 2],
    ]);
  });

  await test.step('10. plantilla de informe y generación del ZIP', async () => {
    await page.goto(`/ecoe/${ecoeId}/results/generate-reports`);
    const editor = page.frameLocator('iframe').locator('body');
    await editor.click();
    await page.keyboard.type('Informe de {{ name }} {{ surnames }}');
    await page.getByRole('button', { name: 'Guardar plantilla' }).click();
    await expect(page.getByText('Plantilla guardada correctamente')).toBeVisible();
    await expect
      .poll(async () => (await api.listarRecurso('templates', { ecoe: ecoeId }))[0]?.html ?? '')
      .toContain('Informe de {{ name }} {{ surnames }}');

    await page.getByRole('button', { name: 'Generar', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/ecoe/${ecoeId}/results$`));
    // La pantalla no habilita «Descargar» sola (fixme de la sección 14): se espera al trabajo en la API (hasta 120 s)
    // y se recarga la pantalla.
    const trabajos = async () =>
      (await api.listarRecurso('jobs')).filter((j) => String(j.description).includes(`Generación de Notas ECOE = ${nombreEcoe}`));
    await expect.poll(async () => (await trabajos()).map((j) => [j.complete, j.progress]), { timeout: 120_000 }).toEqual([[true, 100]]);
    await page.reload();
    const descargar = page.getByRole('button', { name: 'Descargar', exact: true }).first();
    await expect(descargar).toBeEnabled({ timeout: 30_000 });
    const [descarga] = await Promise.all([page.waitForEvent('download'), descargar.click()]);
    const zip = await JSZip.loadAsync(fs.readFileSync(await descarga.path()));
    expect(Object.keys(zip.files).sort()).toEqual(['grades-T1_R1_1.pdf', 'grades-T1_R1_2.pdf']);
    for (const nombreFichero of Object.keys(zip.files)) {
      const pdf = await zip.files[nombreFichero].async('nodebuffer');
      expect(pdf.length).toBeGreaterThan(1000);
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    }
  });
});
