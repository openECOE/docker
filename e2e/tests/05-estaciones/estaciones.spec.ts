import fs from 'fs';
import { test, expect } from '../../fixtures';
import { botonAnadir, borrarFila, cajon, csv, fila } from '../../fixtures/pantalla';

// Sección 05 · estaciones.

const PLACEHOLDER_NOMBRE = 'Introduzca el nombre...';

test.describe('estaciones', () => {
  test('crear dos estaciones desde la pantalla: se numeran por orden', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estaciones'));
    await page.goto(`/ecoe/${ecoe.id}/admin/stations`);
    await botonAnadir(page).click();

    const c = cajon(page);
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).first().fill('Triaje');
    await c.getByRole('button', { name: 'Añadir estación' }).click();
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).last().fill('Urgencias');
    await c.getByRole('button', { name: 'Guardar' }).click();

    await expect(fila(page, 'Triaje')).toContainText('1');
    await expect(fila(page, 'Urgencias')).toContainText('2');
    const enApi = await api.listarRecurso('stations', { ecoe: ecoe.id });
    expect(enApi.map((e) => [e.order, e.name]).sort()).toEqual([
      [1, 'Triaje'],
      [2, 'Urgencias'],
    ]);
  });

  test('editar el nombre de una estación', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estaciones'));
    const est = await api.crearEstacion(ecoe, 'Antigua', 1);
    await page.goto(`/ecoe/${ecoe.id}/admin/stations`);

    // SELECTORES-PENDIENTES: lápiz y disquete de la fila sin nombre accesible.
    await fila(page, 'Antigua').locator('.anticon-edit').click();
    await page.locator('tbody').getByRole('textbox').nth(1).fill('Nueva');
    await page.locator('tbody .anticon-save').click();

    await expect(fila(page, 'Nueva')).toBeVisible();
    await expect(fila(page, 'Antigua')).toHaveCount(0);
    await expect.poll(() => api.leerRecurso(est.$uri)).toMatchObject({ name: 'Nueva', order: 1 });
  });

  test('ordenar: cambiar el orden de una estación recoloca la lista', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estaciones'));
    const a = await api.crearEstacion(ecoe, 'Primera', 1);
    await api.crearEstacion(ecoe, 'Segunda', 2);
    await page.goto(`/ecoe/${ecoe.id}/admin/stations`);

    await fila(page, 'Primera').locator('.anticon-edit').click();
    await page.locator('tbody').getByRole('textbox').first().fill('3');
    await page.locator('tbody .anticon-save').click();

    // «Primera» pasa a ser la última.
    await expect(page.locator('tbody tr.ant-table-row').last()).toContainText('Primera');
    await expect(page.locator('tbody tr.ant-table-row').first()).toContainText('Segunda');
    await expect.poll(async () => (await api.leerRecurso(a.$uri)).order).toBe(3);
  });

  test('borrar una estación (con la segunda confirmación de sus bloques)', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estaciones'));
    await api.crearEstacion(ecoe, 'Borrable', 1);
    await api.crearEstacion(ecoe, 'Permanece', 2);
    await page.goto(`/ecoe/${ecoe.id}/admin/stations`);

    await borrarFila(page, fila(page, 'Borrable'), true);
    await expect(fila(page, 'Borrable')).toHaveCount(0);
    await expect(fila(page, 'Permanece')).toBeVisible();
    expect((await api.listarRecurso('stations', { ecoe: ecoe.id })).map((e) => e.name)).toEqual(['Permanece']);
  });

  test('importar estaciones desde CSV, con una estación hija', async ({ page, api, nombre }, testInfo) => {
    const ecoe = await api.crearEcoe(nombre('estaciones'));
    const fichero = testInfo.outputPath('estaciones.csv');
    // Cabecera de la plantilla: order;name;parentStation (el padre se indica por nombre).
    fs.writeFileSync(
      fichero,
      csv([
        ['order', 'name', 'parentStation'],
        ['1', 'Madre', ''],
        ['2', 'Hija', 'Madre'],
        ['3', 'Suelta', ''],
      ]),
    );
    await page.goto(`/ecoe/${ecoe.id}/admin/stations`);
    await page.getByRole('button', { name: 'Importar', exact: true }).click();
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles(fichero);

    for (const n of ['Madre', 'Hija', 'Suelta']) {
      await expect(page.getByRole('cell', { name: n, exact: true }).first()).toBeVisible();
    }
    const est = await api.listarRecurso('stations', { ecoe: ecoe.id });
    const madre = est.find((e) => e.name === 'Madre');
    const hija = est.find((e) => e.name === 'Hija');
    expect(est.map((e) => e.name).sort()).toEqual(['Hija', 'Madre', 'Suelta']);
    expect(hija.parent_station?.$ref).toBe(madre.$uri);
    // La pantalla muestra el padre de la hija.
    await expect(fila(page, 'Hija')).toContainText('Madre');
  });

  // FIXME(app) — demostrado el 2026-12-03 contra la imagen :uat (WebUI bdba3cb), reproducido con un script en el navegador:
  //  Pasos: ECOE con una estación «Madre» → Estaciones → «+» → «Añadir estación» → escribir un nombre → abrir «Estación padre».
  //  Esperado: la lista ofrece «Madre».
  //  Ocurre: la WebUI pide `GET /backend/api/v1/stations?page=1&per_page=50&where={"ecoe":N}` y la API responde 200 con
  //  `[{"name":"Madre",…}]`, pero el desplegable solo muestra «Estación no encontrada» (también al escribir en el buscador).
  //  Sin errores de consola. Es el componente de estaciones (chunk lazy de la WebUI); el fichero fuente no está en este repo.
  test.fixme('elegir la estación padre desde el formulario de añadir estación', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estaciones'));
    await api.crearEstacion(ecoe, 'Madre', 1);
    await page.goto(`/ecoe/${ecoe.id}/admin/stations`);
    await botonAnadir(page).click();
    const c = cajon(page);
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).fill('Hija');
    await c.getByText('Seleccione el padre...').click();
    await page.locator('.ant-select-dropdown').getByText('Madre', { exact: true }).click();
    await c.getByRole('button', { name: 'Guardar' }).click();
    await expect(fila(page, 'Hija')).toContainText('Madre');
  });
});
