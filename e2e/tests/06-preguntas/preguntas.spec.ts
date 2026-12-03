import fs from 'fs';
import { Page } from '@playwright/test';
import { test, expect } from '../../fixtures';
import { ClienteApi, Ecoe } from '../../fixtures/api';
import { borrarFila, cajon, csv } from '../../fixtures/pantalla';

// Sección 06 · preguntas (detalle de estación): bloques, tipos de pregunta, puntos a 0 (F5),
// total sin NaN, formulario inválido, orden, vista previa e importación CSV.

/**
 * FIXME(app) — demostrado el 2026-12-03 contra la imagen :uat (WebUI bdba3cb), reproducido en el navegador:
 *  Pasos: estación → «Añadir bloque» → nombre → «Siguiente» → una pregunta con referencia, área, descripción y puntos →
 *  «Continuar» → «Guardar».
 *  Esperado: el bloque y la pregunta se guardan sin errores.
 *  Ocurre: se guardan bien (POST /blocks y POST /questions con 200), pero en consola salen DOS veces
 *  «Error no controlado: TypeError: Cannot read properties of undefined (reading 'description')» con la traza
 *  `at At (…/11-es2015.4d13611e2e997f06256a.js:1:851480)` (chunk lazy del detalle de estación; fuente no incluida en este repo).
 * Los tests que usan el asistente lo toleran; el fixme de abajo lo reclama.
 */
const ERROR_ASISTENTE = /Error no controlado.*reading 'description'/s;

interface Entorno {
  ecoe: Ecoe;
  area: any;
  estacion: any;
}

async function entorno(api: ClienteApi, nombre: (s: string) => string): Promise<Entorno> {
  const ecoe = await api.crearEcoe(nombre('preguntas'));
  const area = await api.crearArea(ecoe, 'Anamnesis', '1');
  const estacion = await api.crearEstacion(ecoe, 'Estación uno', 1);
  return { ecoe, area, estacion };
}

const urlEstacion = (e: Entorno) => `/ecoe/${e.ecoe.id}/admin/stations/${e.estacion.$uri.split('/').pop()}`;

/** Abre la estación y expande el bloque (clic en su nombre). */
async function abrirBloque(page: Page, e: Entorno, bloque: string): Promise<void> {
  await page.goto(urlEstacion(e));
  await page.getByText(bloque, { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Añadir pregunta' }).first()).toBeVisible();
}

const radio = (ref: string, descripcion: string, puntos: number[]) => ({
  type: 'radio',
  reference: ref,
  description: descripcion,
  options: puntos.map((p, i) => ({ id_option: i + 1, label: `Opción ${i + 1}`, order: i + 1, points: p })),
});

async function preguntasDe(api: ClienteApi, e: Entorno): Promise<any[]> {
  const q = await api.listarRecurso('questions', { station: Number(e.estacion.$uri.split('/').pop()) });
  return q.map((x) => ({ ...x, schema: JSON.parse(x.question_schema) })).sort((a, b) => a.order - b.order);
}

interface DatosPregunta {
  referencia: string;
  descripcion: string;
  tipo?: 'Respuesta única' | 'Respuesta múltiple' | 'Rango de valores' | 'Respuesta de cuadrícula';
  /** Puntos de cada opción (o, en rango, el único valor de «Puntos»). */
  puntos: Array<number | string>;
  divisiones?: number;
}

/** Elige una opción de un `nz-select` abierto (las opciones no tienen rol accesible). */
async function elegirOpcion(page: Page, texto: string): Promise<void> {
  // SELECTORES-PENDIENTES: las opciones de nz-select son <nz-option-item> sin rol «option».
  await page.locator('.ant-select-dropdown').getByText(texto, { exact: true }).click();
}

/** Rellena el formulario de pregunta del cajón abierto (el primero, o el último si `ultima`). */
async function rellenarPregunta(page: Page, d: DatosPregunta): Promise<void> {
  const c = cajon(page);
  await c.getByPlaceholder('Referencia').fill(d.referencia);
  await c.locator('nz-select').first().click();
  await elegirOpcion(page, 'Anamnesis');
  if (d.tipo && d.tipo !== 'Respuesta única') {
    await c.locator('nz-select').nth(1).click();
    await elegirOpcion(page, d.tipo);
  }
  await c.getByPlaceholder('Descripción...').first().fill(d.descripcion);
  const esRango = d.tipo === 'Rango de valores';
  if (esRango && d.divisiones) await c.getByRole('textbox', { name: 'Número de divisiones' }).fill(String(d.divisiones));
  for (let i = 0; i < d.puntos.length; i++) {
    if (!esRango) {
      if (i > 0) await c.getByRole('button', { name: 'Añadir opción' }).click();
      await c.getByPlaceholder('Descripción...').nth(i + 1).fill(`Opción ${i + 1}`);
    }
    await c.getByPlaceholder('Puntos').nth(i).fill(String(d.puntos[i]));
  }
}

test.describe('preguntas · bloques', () => {
  test('crear un bloque con una pregunta desde el asistente, con una opción de 0 puntos', async ({
    page,
    api,
    nombre,
    permitirConsola,
  }) => {
    permitirConsola(ERROR_ASISTENTE);
    const e = await entorno(api, nombre);
    await page.goto(urlEstacion(e));
    await page.getByRole('button', { name: 'Añadir bloque' }).click();
    const c = cajon(page);
    await c.getByRole('textbox', { name: 'Introduzca el nombre...' }).fill('Bloque asistente');
    await c.getByRole('button', { name: 'Siguiente' }).click();
    await rellenarPregunta(page, { referencia: 'R1', descripcion: '¿Se presenta?', puntos: [0, 2] });
    await c.getByRole('button', { name: 'Continuar' }).click();
    // Resumen: el bloque, la pregunta y sus puntos (el 0 se muestra).
    await expect(c.getByRole('heading', { name: 'Bloque asistente' })).toBeVisible();
    await expect(c.getByRole('row', { name: /¿Se presenta\?/ })).toBeVisible();
    await c.getByRole('button', { name: 'Guardar' }).click();

    await expect(page.getByText('Bloque asistente', { exact: true })).toBeVisible();
    await expect
      .poll(async () =>
        (await api.listarRecurso('blocks', { station: Number(e.estacion.$uri.split('/').pop()) })).map((b) => b.name),
      )
      .toEqual(['Bloque asistente']);
    await expect.poll(async () => (await preguntasDe(api, e)).length).toBe(1);
    const [q] = await preguntasDe(api, e);
    expect(q.schema.options.map((o: any) => o.points)).toEqual([0, 2]);
    expect(q.max_points).toBe(2);
  });

  test.fixme('crear un bloque con el asistente no produce errores de consola', async ({ page, api, nombre }) => {
    // FIXME(app): ver la evidencia en ERROR_ASISTENTE.
    const e = await entorno(api, nombre);
    await page.goto(urlEstacion(e));
    await page.getByRole('button', { name: 'Añadir bloque' }).click();
    const c = cajon(page);
    await c.getByRole('textbox', { name: 'Introduzca el nombre...' }).fill('Bloque sin errores');
    await c.getByRole('button', { name: 'Siguiente' }).click();
    await rellenarPregunta(page, { referencia: 'R1', descripcion: 'Pregunta', puntos: [1] });
    await c.getByRole('button', { name: 'Continuar' }).click();
    await c.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Bloque sin errores', { exact: true })).toBeVisible();
  });

  test('editar el nombre de un bloque', async ({ page, api, nombre }) => {
    const e = await entorno(api, nombre);
    const b = await api.crearBloque(e.estacion, 'Bloque viejo', 1);
    await page.goto(urlEstacion(e));
    // SELECTORES-PENDIENTES: lápiz y disquete de la fila sin nombre accesible.
    await page.getByRole('row').filter({ hasText: 'Bloque viejo' }).locator('.anticon-edit').click();
    await page.locator('tbody').getByRole('textbox').nth(1).fill('Bloque nuevo');
    await page.locator('tbody .anticon-save').click();
    await expect(page.getByRole('cell', { name: 'Bloque nuevo', exact: true })).toBeVisible();
    await expect.poll(async () => (await api.leerRecurso(b.$uri)).name).toBe('Bloque nuevo');
  });

  test('borrar un bloque (con la segunda confirmación de sus preguntas)', async ({ page, api, nombre }) => {
    const e = await entorno(api, nombre);
    const b = await api.crearBloque(e.estacion, 'Bloque a borrar', 1);
    await api.crearBloque(e.estacion, 'Bloque que queda', 2);
    await page.goto(urlEstacion(e));
    await borrarFila(page, page.getByRole('row').filter({ hasText: 'Bloque a borrar' }), true);
    await expect(page.getByText('Bloque a borrar', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Bloque que queda', { exact: true })).toBeVisible();
    const quedan = await api.listarRecurso('blocks', { station: Number(e.estacion.$uri.split('/').pop()) });
    expect(quedan.map((x) => x.name)).toEqual(['Bloque que queda']);
    expect(quedan.some((x) => x.$uri === b.$uri)).toBe(false);
  });
});

test.describe('preguntas · tipos y puntos', () => {
  test('crear una pregunta de cada tipo; las opciones con 0 puntos se guardan con 0', async ({ page, api, nombre }) => {
    const e = await entorno(api, nombre);
    await api.crearBloque(e.estacion, 'Bloque tipos', 1);
    await abrirBloque(page, e, 'Bloque tipos');

    const casos: DatosPregunta[] = [
      { referencia: 'U1', descripcion: 'Única', puntos: [0, 3] },
      { referencia: 'M1', descripcion: 'Múltiple', tipo: 'Respuesta múltiple', puntos: [2, 0] },
      { referencia: 'G1', descripcion: 'Rango', tipo: 'Rango de valores', puntos: [6], divisiones: 5 },
      { referencia: 'Q1', descripcion: 'Cuadrícula', tipo: 'Respuesta de cuadrícula', puntos: [0, 4] },
    ];
    for (const [i, caso] of casos.entries()) {
      await page.getByRole('button', { name: 'Añadir pregunta' }).first().click();
      await rellenarPregunta(page, caso);
      await cajon(page).getByRole('button', { name: 'Guardar' }).click();
      await expect.poll(async () => (await preguntasDe(api, e)).length).toBe(i + 1);
      // La WebUI calcula el orden de la siguiente pregunta con su lista en pantalla, que no siempre se
      // refresca al guardar: se recarga el bloque para que cada pregunta reciba un orden distinto.
      await abrirBloque(page, e, 'Bloque tipos');
    }
    // La lista de la pantalla muestra las cuatro (se recarga para no depender del refresco del bloque).
    await abrirBloque(page, e, 'Bloque tipos');
    for (const caso of casos) {
      await expect(page.getByRole('row').filter({ hasText: caso.descripcion }).first()).toBeVisible();
    }

    const q = await preguntasDe(api, e);
    expect(q.map((x) => x.schema.reference)).toEqual(['U1', 'M1', 'G1', 'Q1']);
    expect(q.map((x) => x.schema.type)).toEqual(['radio', 'checkbox', 'range', 'grid']);
    expect(q[0].schema.options.map((o: any) => o.points)).toEqual([0, 3]);
    expect(q[1].schema._options.map((o: any) => o.points)).toEqual([2, 0]);
    expect(q[2].schema).toMatchObject({ range: 5, _max_points: 6 });
    expect(q[3].schema.options.map((o: any) => o.points)).toEqual([0, 4]);
    expect(q.map((x) => x.max_points)).toEqual([3, 2, 6, 4]);
  });

  test('editar una pregunta: poner una opción a 0 puntos se guarda con 0', async ({ page, api, nombre }) => {
    const e = await entorno(api, nombre);
    const b = await api.crearBloque(e.estacion, 'Bloque editar', 1);
    const p = await api.crearPregunta(e.estacion, b, e.area, 1, radio('E1', 'Editable', [2, 1]), 2);
    await abrirBloque(page, e, 'Bloque editar');

    await page.getByRole('row').filter({ hasText: 'Editable' }).first().locator('.anticon-edit').click();
    const c = cajon(page);
    await expect(c.getByText('Editar pregunta')).toBeVisible();
    await c.getByPlaceholder('Puntos').nth(0).fill('0');
    await c.getByPlaceholder('Puntos').nth(1).fill('0');
    await c.getByRole('button', { name: 'Guardar' }).click();
    await expect(c).toBeHidden();

    const guardada = await api.leerRecurso(p.$uri);
    expect(JSON.parse(guardada.question_schema).options.map((o: any) => o.points)).toEqual([0, 0]);
    expect(guardada.max_points).toBe(0);
  });

  test('el total de puntos nunca muestra NaN', async ({ page, api, nombre }) => {
    const e = await entorno(api, nombre);
    await api.crearBloque(e.estacion, 'Bloque total', 1);
    await abrirBloque(page, e, 'Bloque total');
    await page.getByRole('button', { name: 'Añadir pregunta' }).first().click();
    const c = cajon(page);
    const total = c.getByRole('heading', { name: /Puntos$/ });

    await expect(total).toHaveText(/^\s*0\s*Puntos\s*$/);
    await c.getByPlaceholder('Puntos').first().fill('5');
    await expect(total).toHaveText(/^\s*5\s*Puntos\s*$/);
    await c.getByRole('button', { name: 'Añadir opción' }).click();
    await c.getByPlaceholder('Puntos').nth(1).fill('0');
    await expect(total).toHaveText(/^\s*5\s*Puntos\s*$/);
    // Vaciar un campo de puntos tampoco debe dar NaN.
    await c.getByPlaceholder('Puntos').first().fill('');
    await expect(total).not.toContainText('NaN');
    await expect(c).not.toContainText('NaN');
  });

  test('formulario inválido: avisa de los campos obligatorios y no guarda', async ({ page, api, nombre }) => {
    const e = await entorno(api, nombre);
    await api.crearBloque(e.estacion, 'Bloque inválido', 1);
    await abrirBloque(page, e, 'Bloque inválido');
    await page.getByRole('button', { name: 'Añadir pregunta' }).first().click();
    const c = cajon(page);
    await c.getByRole('button', { name: 'Guardar' }).click();

    await expect(page.getByText('Revisa los campos marcados en rojo: hay datos obligatorios sin completar.')).toBeVisible();
    await expect(c.getByText('El campo referencia es obligatorio.')).toBeVisible();
    await expect(c.getByText('El campo área es obligatorio.')).toBeVisible();
    await expect(c.getByText('El campo descripción es obligatorio.')).toBeVisible();
    expect(await preguntasDe(api, e)).toHaveLength(0);
  });

  test('ordenar: arrastrar una pregunta cambia su orden', async ({ page, api, nombre }) => {
    const e = await entorno(api, nombre);
    const b = await api.crearBloque(e.estacion, 'Bloque orden', 1);
    await api.crearPregunta(e.estacion, b, e.area, 1, radio('O1', 'Primera pregunta', [1]), 1);
    await api.crearPregunta(e.estacion, b, e.area, 2, radio('O2', 'Segunda pregunta', [1]), 1);
    await abrirBloque(page, e, 'Bloque orden');

    // SELECTORES-PENDIENTES: el asa de arrastre es un icono «swap» sin nombre accesible.
    const asa = (texto: string) => page.getByRole('row').filter({ hasText: texto }).last().locator('.anticon-swap');
    const origen = (await asa('Segunda pregunta').boundingBox())!;
    const destino = (await asa('Primera pregunta').boundingBox())!;
    await page.mouse.move(origen.x + origen.width / 2, origen.y + origen.height / 2);
    await page.mouse.down();
    await page.mouse.move(origen.x + 5, origen.y - 20, { steps: 5 });
    await page.mouse.move(destino.x + destino.width / 2, destino.y - 10, { steps: 15 });
    await page.mouse.up();

    await expect
      .poll(async () => (await preguntasDe(api, e)).map((x) => x.schema.reference))
      .toEqual(['O2', 'O1']);
  });

  test('vista previa: los interruptores de las opciones se pueden activar', async ({ page, api, nombre }) => {
    const e = await entorno(api, nombre);
    const b = await api.crearBloque(e.estacion, 'Bloque vista', 1);
    await api.crearPregunta(e.estacion, b, e.area, 1, radio('V1', 'Con vista previa', [0, 2]), 2);
    await abrirBloque(page, e, 'Bloque vista');

    await page.getByRole('row').filter({ hasText: 'Con vista previa' }).first().getByText('2 Opciones').click();
    // SELECTORES-PENDIENTES: el interruptor de vista previa (nz-switch) no tiene rol ni nombre.
    const interruptor = page.getByRole('row').filter({ hasText: 'Opción 1' }).last().locator('button.ant-switch');
    await expect(interruptor).not.toHaveClass(/ant-switch-checked/);
    await interruptor.click();
    await expect(interruptor).toHaveClass(/ant-switch-checked/);
  });
});

test.describe('preguntas · importar CSV', () => {
  test('importar bloques y preguntas desde CSV respeta los 0 puntos', async ({ page, api, nombre }, testInfo) => {
    const e = await entorno(api, nombre);
    const fichero = testInfo.outputPath('preguntas.csv');
    const cab = ['order', 'description', 'reference', 'points', 'area', 'questionType', 'range', 'option1', 'points1', 'option2', 'points2'];
    // Plantilla de la pantalla: una fila sin orden es un bloque; «area» es el código del área.
    fs.writeFileSync(
      fichero,
      csv([
        cab,
        ['', 'Bloque CSV', '', '', '', '', '', '', '', '', ''],
        ['1', 'Simple con cero', 'S1', '2', '1', 'simple', '', 'Sí', '0', 'No', '2'],
        ['2', 'Múltiple con cero', 'M1', '1', '1', 'multiple', '', 'A', '1', 'B', '0'],
      ]),
    );
    await page.goto(urlEstacion(e));
    await page.getByRole('button', { name: 'Importar', exact: true }).click();
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles(fichero);

    await expect(page.getByText('Bloque CSV', { exact: true })).toBeVisible();
    await expect.poll(async () => (await preguntasDe(api, e)).length).toBe(2);
    const [s, m] = await preguntasDe(api, e);
    expect(s.schema.options.map((o: any) => [o.label, o.points])).toEqual([
      ['Sí', 0],
      ['No', 2],
    ]);
    expect(m.schema._options.map((o: any) => [o.label, o.points])).toEqual([
      ['A', 1],
      ['B', 0],
    ]);
    const bloques = await api.listarRecurso('blocks', { station: Number(e.estacion.$uri.split('/').pop()) });
    expect(bloques.map((b) => b.name)).toEqual(['Bloque CSV']);
  });
});
