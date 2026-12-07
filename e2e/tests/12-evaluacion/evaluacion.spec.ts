import { test, expect } from '../../fixtures';
import type { ClienteApi } from '../../fixtures/api';
import { crearEcoeCompleta, idDe, type EcoeCompleta } from '../../fixtures/ecoeCompleta';
import { credenciales, EVALUADORES, type Quien } from '../../fixtures/evaluadores';
import type { Page } from '@playwright/test';

// Sección 12 · evaluación. Las sesiones de los evaluadores (sin rol y con rol `evaluator`) las crea el proyecto
// `setup-evaluadores`. La ECOE (2 estaciones; el evaluador solo tiene permiso sobre la 1, con una pregunta de cada
// tipo) se crea por la API, se publica y se pone en marcha la ronda.


/** ECOE completa publicada con la ronda en marcha y el evaluador con permiso solo sobre la estación 1. */
async function preparar(api: ClienteApi, nombre: (s: string) => string, quien: Quien): Promise<EcoeCompleta> {
  const c = await crearEcoeCompleta(api, nombre('evaluacion'), { duracionFase: 60 });
  const permiso = await api.asignarEvaluador(credenciales()[quien].uri, c.estacionIds[0]);
  // Se borra el permiso al terminar: el evaluador es el mismo para todos los tests.
  api.registrar(`borrar el permiso de evaluación ${permiso.$uri}`, () => api.borrarRecurso(permiso.$uri));
  await api.publicarConCronometro(c.ecoe);
  expect((await api.cronometro(c.ecoe.id, 'start')).ok()).toBe(true);
  return c;
}

const urlEvaluacion = (c: EcoeCompleta) => `/ecoe/${c.ecoe.id}/eval`;

/** Pasa por el selector hasta la pantalla de evaluar (si no hay nada que elegir, el selector avanza solo). */
async function abrirEvaluacion(page: Page, c: EcoeCompleta): Promise<void> {
  await page.goto(urlEvaluacion(c));
  await page.getByTestId('eval-turno').filter({ hasText: /T1 - \d{1,2}:\d\d/ }).click();
  await expect(page).toHaveURL(new RegExp(`/eval/station/${c.estacionIds[0]}/shift/\\d+/round/${idDe(c.ronda)}/date/`));
  await expect(page.getByText('Pregunta única')).toBeVisible();
}

// Controles de la pantalla de evaluación (las opciones se localizan por posición y texto; ver SELECTORES-PENDIENTES.md): los grupos de botones
// salen en el orden de las preguntas (única, rango y cuadrícula) y los interruptores son los de la múltiple.
const unica = (page: Page, opcion: string) => page.locator('nz-radio-group').nth(0).getByText(opcion, { exact: true });
const rango = (page: Page, valor: number) => page.locator('nz-radio-group').nth(1).getByText(String(valor), { exact: true });
// La cuadrícula no usa `nz-radio-group`: sus opciones son los últimos textos de la pantalla con ese nombre.
const cuadricula = (page: Page, opcion: string) => page.getByText(opcion, { exact: true }).last();
const multiple = (page: Page, opcion: string) => page.getByRole('button', { name: opcion, exact: true });
const alumnoSiguiente = (page: Page) => page.getByTestId('alumno-siguiente');
const alumnoAnterior = (page: Page) => page.getByTestId('alumno-anterior');

/** Respuestas de la estación 1: `{ <tipo>: { points, schema } }` del estudiante dado. */
async function respuestas(api: ClienteApi, c: EcoeCompleta, estudiante: any) {
  const lista = await api.listarRecurso('answers', { station: c.estacionIds[0], student: idDe(estudiante) });
  const porTipo: Record<string, { points: number; schema: any; uri: string }> = {};
  for (const r of lista) {
    const schema = JSON.parse(r.answer_schema);
    porTipo[schema.type] = { points: r.points, schema, uri: r.$uri };
  }
  return { porTipo, total: lista.length };
}

async function responderTodo(page: Page): Promise<void> {
  await unica(page, 'Opción 2').click();
  await multiple(page, 'Opción 1').click();
  await rango(page, 4).click();
  await cuadricula(page, 'Opción 2').click();
}

test.describe('evaluación · evaluador sin rol', () => {
  test.use({ storageState: EVALUADORES.sinRol.estado });

  test('elegir fecha, ronda y estación: solo ve su estación', async ({ page, api, nombre }) => {
    const c = await preparar(api, nombre, 'sinRol');
    // Un segundo día y una segunda ronda, para que haya algo que elegir.
    const manana = new Date();
    manana.setDate(manana.getDate() + 1);
    manana.setHours(9, 0, 0, 0);
    const t2 = await api.crearTurno(c.ecoe, 'T2', manana);
    const r2 = await api.crearRonda(c.ecoe, 'R2', 'Ronda dos');
    const planner2 = await api.crearPlanificador(r2, t2);
    const extra = await api.crearEstudiante(c.ecoe, 'Cris', 'Cano', '11000003C');
    await api.asignarEstudiante(extra, planner2, 1);

    await page.goto(urlEvaluacion(c));
    // Paso 1: fecha (hoy y mañana). La estación ya sale elegida y es la única a la que tiene permiso.
    await expect(page.getByTestId('eval-fecha').filter({ hasText: /Hoy/ })).toBeVisible();
    await expect(page.getByTestId('eval-fecha').filter({ hasText: /(lun|mar|mié|jue|vie|sáb|dom),/ })).toBeVisible();
    await page.getByTestId('eval-fecha').filter({ hasText: /Hoy/ }).click();
    // Paso 2: ronda (la estación se elige sola: es la única con permiso).
    await page.getByTestId('eval-ronda').filter({ hasText: 'Ronda uno' }).click();
    await expect(page.getByText('Estación uno')).toBeVisible();
    await expect(page.getByText('Estación dos')).toHaveCount(0);
    // Paso 3: turno.
    await page.getByTestId('eval-turno').filter({ hasText: /T1 - \d{1,2}:\d\d/ }).click();

    await expect(page).toHaveURL(new RegExp(`/eval/station/${c.estacionIds[0]}/shift/${idDe(c.turno)}/round/${idDe(c.ronda)}/date/\\d{4}-\\d\\d-\\d\\d$`));
    await expect(page.getByText('Pregunta única')).toBeVisible();
    // Ve las preguntas de su estación y no las de la otra.
    await expect(page.getByText('Pregunta de la otra estación')).toHaveCount(0);
    await expect(page.getByText('ALONSO, ANA')).toBeVisible();
  });

  test('responder cada tipo de pregunta, pasar al estudiante siguiente y volver: respuestas y puntos en la API', async ({
    page,
    api,
    nombre,
  }) => {
    const c = await preparar(api, nombre, 'sinRol');
    const [ana, beto] = c.estudiantes;
    await abrirEvaluacion(page, c);
    await expect(page.getByText('ALONSO, ANA')).toBeVisible();

    await responderTodo(page);

    // Una respuesta por tipo, con sus puntos (única 3, múltiple 2, rango 4, cuadrícula 4).
    await expect.poll(async () => (await respuestas(api, c, ana)).total).toBe(4);
    const a1 = (await respuestas(api, c, ana)).porTipo;
    expect(a1.radio.points).toBe(3);
    expect(a1.radio.schema.selected).toMatchObject({ id_option: 2, points: 3 });
    expect(a1.checkbox.points).toBe(2);
    expect(a1.checkbox.schema.selected).toEqual([{ id_option: 1 }]);
    expect(a1.range.points).toBe(4);
    expect(a1.range.schema.selected).toBe(4);
    expect(a1.grid.points).toBe(4);
    expect(a1.grid.schema.selected).toMatchObject({ id_option: 2, points: 4 });

    // Siguiente estudiante: otra persona, sin respuestas marcadas.
    await alumnoSiguiente(page).click();
    await expect(page.getByText('BRAVO, BETO')).toBeVisible();
    await expect(page.getByText('ALONSO, ANA')).toHaveCount(0);
    await unica(page, 'Opción 1').click();
    await rango(page, 2).click();
    await expect.poll(async () => (await respuestas(api, c, beto)).total).toBe(2);
    const b = (await respuestas(api, c, beto)).porTipo;
    expect([b.radio.points, b.range.points]).toEqual([0, 2]);
    // Las de Ana no han cambiado.
    expect((await respuestas(api, c, ana)).total).toBe(4);

    // Volver al estudiante anterior: sus respuestas siguen marcadas y siguen en la API.
    await alumnoAnterior(page).click();
    await expect(page.getByText('ALONSO, ANA')).toBeVisible();
    await expect(page.locator('nz-radio-group').nth(0).locator('label', { hasText: 'Opción 2' })).toHaveClass(/checked/);
    await expect(page.locator('nz-radio-group').nth(1).locator('label', { hasText: /^\s*4\s*$/ })).toHaveClass(/checked/);
    expect((await respuestas(api, c, ana)).total).toBe(4);
  });

  // f26. Reproduce en local el fallo que en UAT rompe el paso 8 del recorrido completo. Al pulsar «siguiente», el nombre del
  // estudiante nuevo sale al instante pero las respuestas del anterior siguen cargadas hasta que termina `GET /answers`. En
  // local ese hueco dura unos 5 ms; aquí se alarga 1,5 s retrasando esa petición. Si se responde en el hueco, la WebUI
  // hace PATCH sobre las respuestas del estudiante anterior: la nota de Ana queda sobrescrita y Beto se queda sin respuestas.
  // `click` espera a que la opción sea clicable: con la WebUI corregida (preguntas bloqueadas mientras cargan) el clic llega
  // cuando ya se puede responder; con la actual llega en el hueco y el test falla.
  test('responder al estudiante siguiente mientras cargan sus respuestas no toca las del anterior', async ({ page, api, nombre }) => {
    const c = await preparar(api, nombre, 'sinRol');
    const [ana, beto] = c.estudiantes;
    await abrirEvaluacion(page, c);
    await expect(page.getByText('ALONSO, ANA')).toBeVisible();

    await unica(page, 'Opción 2').click();
    await rango(page, 4).click();
    await expect.poll(async () => (await respuestas(api, c, ana)).total).toBe(2);
    const antes = (await respuestas(api, c, ana)).porTipo;
    expect([antes.radio.points, antes.range.points]).toEqual([3, 4]);

    // Latencia solo en las lecturas de respuestas (`GET`); los POST y PATCH de guardado no se tocan.
    let lecturasRetrasadas = 0;
    await page.route(/\/backend\/api\/v1\/answers(\?|$)/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      lecturasRetrasadas++;
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue().catch(() => undefined);
    });

    await alumnoSiguiente(page).click();
    await expect(page.getByText('BRAVO, BETO')).toBeVisible();
    // Se responde sin esperar a que cargue nada.
    await unica(page, 'Opción 1').click();
    await rango(page, 2).click();

    await expect.poll(async () => (await respuestas(api, c, beto)).total, { timeout: 15_000 }).toBe(2);
    expect(lecturasRetrasadas, 'se ha retrasado al menos una lectura de respuestas').toBeGreaterThan(0);

    // Las de Beto son suyas.
    const b = (await respuestas(api, c, beto)).porTipo;
    expect([b.radio.points, b.range.points]).toEqual([0, 2]);
    expect(b.radio.schema.selected).toMatchObject({ id_option: 1 });
    expect(b.range.schema.selected).toBe(2);
    // Las de Ana no han cambiado: mismos puntos, mismas opciones y mismas respuestas (sin PATCH).
    const despues = await respuestas(api, c, ana);
    expect(despues.total).toBe(2);
    expect([despues.porTipo.radio.points, despues.porTipo.range.points]).toEqual([3, 4]);
    expect(despues.porTipo.radio.schema.selected).toMatchObject({ id_option: 2, points: 3 });
    expect(despues.porTipo.range.schema.selected).toBe(4);
    expect(despues.porTipo.radio.uri).toBe(antes.radio.uri);
    expect(despues.porTipo.range.uri).toBe(antes.range.uri);
    // Y todas las respuestas de la estación pertenecen a su estudiante.
    const todas = await api.listarRecurso('answers', { station: c.estacionIds[0] });
    expect(todas).toHaveLength(4);
    for (const r of todas) {
      expect(JSON.stringify(r.student)).toMatch(new RegExp(`/students/(${idDe(ana)}|${idDe(beto)})\\b`));
    }
  });

  test('cambiar una respuesta ya guardada actualiza sus puntos sin duplicarla', async ({ page, api, nombre }) => {
    const c = await preparar(api, nombre, 'sinRol');
    const ana = c.estudiantes[0];
    await abrirEvaluacion(page, c);
    await unica(page, 'Opción 2').click();
    await expect.poll(async () => (await respuestas(api, c, ana)).porTipo.radio?.points).toBe(3);

    await unica(page, 'Opción 1').click();

    await expect.poll(async () => (await respuestas(api, c, ana)).porTipo.radio?.points).toBe(0);
    expect((await respuestas(api, c, ana)).total).toBe(1);
  });

  test('la cabecera del cronómetro aparece y avanza durante la evaluación', async ({ page, api, nombre }) => {
    const c = await preparar(api, nombre, 'sinRol');
    await abrirEvaluacion(page, c);

    const cuenta = page.getByTestId('evaluacion-cronometro').getByTestId('crono-cuenta-atras').first();
    await expect(cuenta).toBeVisible();
    await expect(page.getByTestId('crono-vuelta').first()).toBeVisible();
    const leer = async () => {
      const m = (await cuenta.innerText()).match(/(\d\d):(\d\d)/)!;
      return Number(m[1]) * 60 + Number(m[2]);
    };
    const antes = await leer();
    await expect.poll(leer, { timeout: 10_000 }).toBeLessThan(antes);
    // Y el evaluador no tiene los controles del administrador (no puede detener ni pausar la ronda).
    await expect(page.getByTestId('crono-pausar-todo')).toHaveCount(0);
  });

  test('con los resultados ya generados, la evaluación sigue cargando y guardando', async ({ page, api, nombre }) => {
    const c = await preparar(api, nombre, 'sinRol');
    const ana = c.estudiantes[0];
    await abrirEvaluacion(page, c);
    await unica(page, 'Opción 2').click();
    await expect.poll(async () => (await respuestas(api, c, ana)).porTipo.radio?.points).toBe(3);

    // El administrador genera los resultados de la ECOE (la lectura de resultados calcula y guarda los datos).
    const resultados = await api.peticiones.get(`/backend/api/v1/ecoes/${c.ecoe.id}/results`);
    expect(resultados.ok(), `resultados: ${resultados.status()}`).toBe(true);

    await page.reload();
    await expect(page.getByText('Pregunta única')).toBeVisible();
    await expect(page.getByText('ALONSO, ANA')).toBeVisible();
    await expect(page.locator('nz-radio-group').nth(0).locator('label', { hasText: 'Opción 2' })).toHaveClass(/checked/);
    // Guarda una respuesta nueva y cambia la anterior.
    await rango(page, 5).click();
    await unica(page, 'Opción 1').click();

    await expect.poll(async () => (await respuestas(api, c, ana)).porTipo.range?.points).toBe(5);
    await expect.poll(async () => (await respuestas(api, c, ana)).porTipo.radio?.points).toBe(0);
    expect((await respuestas(api, c, ana)).total).toBe(2);
  });
});

test.describe('evaluación · evaluador con rol `evaluator`', () => {
  test.use({ storageState: EVALUADORES.conRol.estado });

  test('elige su estación, responde y las respuestas se guardan con sus puntos', async ({ page, api, nombre }) => {
    const c = await preparar(api, nombre, 'conRol');
    const ana = c.estudiantes[0];
    await page.goto(urlEvaluacion(c));
    await expect(page.getByText('Estación dos')).toHaveCount(0);

    await abrirEvaluacion(page, c);
    await unica(page, 'Opción 2').click();
    await cuadricula(page, 'Opción 2').click();

    await expect.poll(async () => (await respuestas(api, c, ana)).total).toBe(2);
    const a = (await respuestas(api, c, ana)).porTipo;
    expect([a.radio.points, a.grid.points]).toEqual([3, 4]);
    await expect(page.getByTestId('evaluacion-cronometro').getByTestId('crono-cuenta-atras').first()).toBeVisible();
  });
});
