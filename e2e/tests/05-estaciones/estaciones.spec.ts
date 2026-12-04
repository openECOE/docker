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
    await expect.poll(async () => (await api.listarRecurso('stations', { ecoe: ecoe.id })).map((e) => [e.order, e.name]).sort()).toEqual([
      [1, 'Triaje'],
      [2, 'Urgencias'],
    ]);
  });

  test('editar el nombre de una estación', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estaciones'));
    const est = await api.crearEstacion(ecoe, 'Antigua', 1);
    await page.goto(`/ecoe/${ecoe.id}/admin/stations`);

    await fila(page, 'Antigua').getByTestId('fila-editar').click();
    await page.locator('tbody').getByRole('textbox').nth(1).fill('Nueva');
    await page.getByTestId('fila-guardar').click();

    await expect(fila(page, 'Nueva')).toBeVisible();
    await expect(fila(page, 'Antigua')).toHaveCount(0);
    await expect.poll(() => api.leerRecurso(est.$uri)).toMatchObject({ name: 'Nueva', order: 1 });
  });

  test('ordenar: cambiar el orden de una estación recoloca la lista', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estaciones'));
    const a = await api.crearEstacion(ecoe, 'Primera', 1);
    await api.crearEstacion(ecoe, 'Segunda', 2);
    await page.goto(`/ecoe/${ecoe.id}/admin/stations`);

    await fila(page, 'Primera').getByTestId('fila-editar').click();
    await page.locator('tbody').getByRole('textbox').first().fill('3');
    await page.getByTestId('fila-guardar').click();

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
    await expect.poll(async () => (await api.listarRecurso('stations', { ecoe: ecoe.id })).map((e) => e.name)).toEqual(['Permanece']);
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
    await page.getByTestId('importar-fichero').locator('input[type=file]').setInputFiles(fichero);

    for (const n of ['Madre', 'Hija', 'Suelta']) {
      await expect(page.getByRole('cell', { name: n, exact: true }).first()).toBeVisible();
    }
    await expect
      .poll(async () => (await api.listarRecurso('stations', { ecoe: ecoe.id })).map((e) => e.name).sort())
      .toEqual(['Hija', 'Madre', 'Suelta']);
    const est = await api.listarRecurso('stations', { ecoe: ecoe.id });
    const madre = est.find((e) => e.name === 'Madre');
    const hija = est.find((e) => e.name === 'Hija');
    expect(hija.parent_station?.$ref).toBe(madre.$uri);
    // La pantalla muestra el padre de la hija.
    await expect(fila(page, 'Hija')).toContainText('Madre');
  });

  // El desplegable «Estación padre» del cajón «Añadir estación» debe ofrecer las estaciones existentes.
  test('elegir la estación padre desde el formulario de añadir estación', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estaciones'));
    const madre = await api.crearEstacion(ecoe, 'Madre', 1);
    await page.goto(`/ecoe/${ecoe.id}/admin/stations`);
    await botonAnadir(page).click();
    const c = cajon(page);
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).fill('Hija');
    // El desplegable (`nz-select`) no tiene `data-testid`; el marcador lo tapa el input interno, así que se pulsa el propio select.
    await c.locator('nz-select').click();
    // Las opciones del desplegable son un overlay sin `data-testid`: se usa el texto.
    await expect(page.getByText('Estación no encontrada')).toHaveCount(0);
    await page.locator('.ant-select-dropdown').getByText('Madre', { exact: true }).click();
    await c.getByRole('button', { name: 'Guardar' }).click();

    await expect(fila(page, 'Hija')).toContainText('Madre');
    // En la API, la nueva estación tiene a «Madre» como padre.
    await expect
      .poll(async () => {
        const hija = (await api.listarRecurso('stations', { ecoe: ecoe.id })).find((e) => e.name === 'Hija');
        return hija?.parent_station?.$ref;
      })
      .toBe(madre.$uri);
  });
});
