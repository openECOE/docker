import fs from 'fs';
import { test, expect } from '../../fixtures';
import { borrarFila, cajon, csv, fila } from '../../fixtures/pantalla';
import type { Page } from '@playwright/test';

// Sección 08 · estudiantes. Cada test crea su ECOE por la API; los estudiantes quedan con ella al archivarla.
// La pantalla no tiene buscador ni importación desde Excel (el Excel solo existe en el planificador):
// «buscar» se cubre con la ordenación por columnas y la paginación; ver SELECTORES-PENDIENTES.md.

const PLACEHOLDER_NOMBRE = 'Introduzca el nombre...';
const PLACEHOLDER_APELLIDOS = 'Introduzca los apellidos...';
const PLACEHOLDER_DNI = 'Introduzca el DNI...';

const estudiantesApi = async (api: any, ecoeId: number) =>
  (await api.listarRecurso('students', { ecoe: ecoeId })).map((e: any) => [e.dni, e.name, e.surnames]).sort();

/** Importa un CSV desde el modal «Importar». */
async function importarCsv(page: Page, fichero: string): Promise<void> {
  await page.getByRole('button', { name: 'Importar', exact: true }).click();
  await page.getByTestId('importar-fichero').locator('input[type=file]').setInputFiles(fichero);
}

test.describe('estudiantes', () => {
  test('crear dos estudiantes desde la pantalla y verlos en la API', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estudiantes'));
    await page.goto(`/ecoe/${ecoe.id}/admin/students`);
    // El «+» de esta tabla no lleva `data-testid` (ver SELECTORES-PENDIENTES.md).
    await page.locator('button:has(.anticon-plus-circle)').click();

    const c = cajon(page);
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).first().fill('Lucía');
    await c.getByPlaceholder(PLACEHOLDER_APELLIDOS).first().fill('Mora Vidal');
    await c.getByPlaceholder(PLACEHOLDER_DNI).first().fill('11111111A');
    await c.getByRole('button', { name: 'Añadir estudiante' }).click();
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).last().fill('Pablo');
    await c.getByPlaceholder(PLACEHOLDER_APELLIDOS).last().fill('Soler Gil');
    await c.getByPlaceholder(PLACEHOLDER_DNI).last().fill('22222222B');
    await c.getByRole('button', { name: 'Guardar' }).click();

    await expect(fila(page, '11111111A')).toContainText('Lucía');
    await expect(fila(page, '22222222B')).toContainText('Soler Gil');
    await expect.poll(() => estudiantesApi(api, ecoe.id)).toEqual([
      ['11111111A', 'Lucía', 'Mora Vidal'],
      ['22222222B', 'Pablo', 'Soler Gil'],
    ]);
  });

  test('editar un estudiante', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estudiantes'));
    const est = await api.crearEstudiante(ecoe, 'Antiguo', 'Apellido Viejo', '33333333C');
    await page.goto(`/ecoe/${ecoe.id}/admin/students`);

    await fila(page, '33333333C').getByTestId('fila-editar').click();
    // Fila en edición: DNI, apellidos y nombre, por este orden (sin `data-testid`).
    const campos = page.locator('tbody tr').filter({ has: page.getByTestId('fila-guardar') }).getByRole('textbox');
    await campos.nth(0).fill('44444444D');
    await campos.nth(1).fill('Apellido Nuevo');
    await campos.nth(2).fill('Nuevo');
    await page.getByTestId('fila-guardar').click();

    await expect(fila(page, '44444444D')).toContainText('Nuevo');
    await expect(fila(page, '33333333C')).toHaveCount(0);
    await expect
      .poll(() => api.leerRecurso(est.$uri))
      .toMatchObject({ dni: '44444444D', name: 'Nuevo', surnames: 'Apellido Nuevo' });
  });

  test('ordenar por DNI y por apellidos', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estudiantes'));
    await api.crearEstudiantes(ecoe, [
      { name: 'Ana', surnames: 'Zamora', dni: '30000001A' },
      { name: 'Beto', surnames: 'Alonso', dni: '20000002B' },
      { name: 'Carla', surnames: 'Medina', dni: '10000003C' },
    ]);
    await page.goto(`/ecoe/${ecoe.id}/admin/students`);
    const filas = page.locator('tbody tr.ant-table-row');
    await expect(filas).toHaveCount(3);

    await page.getByRole('columnheader', { name: 'DNI' }).click();
    await expect(filas.first()).toContainText('10000003C');
    await expect(filas.last()).toContainText('30000001A');

    await page.getByRole('columnheader', { name: 'Apellidos' }).click();
    await expect(filas.first()).toContainText('Alonso');
    await expect(filas.last()).toContainText('Zamora');
  });

  test('borrar un estudiante desde su fila', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estudiantes'));
    await api.crearEstudiante(ecoe, 'Borrable', 'Uno', '55555555E');
    await api.crearEstudiante(ecoe, 'Permanece', 'Dos', '66666666F');
    await page.goto(`/ecoe/${ecoe.id}/admin/students`);

    await borrarFila(page, fila(page, '55555555E'));
    await expect(fila(page, '55555555E')).toHaveCount(0);
    await expect(fila(page, '66666666F')).toBeVisible();
    await expect.poll(() => estudiantesApi(api, ecoe.id)).toEqual([['66666666F', 'Permanece', 'Dos']]);
  });

  test('borrar varios estudiantes seleccionados', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('estudiantes'));
    await api.crearEstudiantes(ecoe, [
      { name: 'Uno', surnames: 'A', dni: '71000001A' },
      { name: 'Dos', surnames: 'B', dni: '71000002B' },
      { name: 'Tres', surnames: 'C', dni: '71000003C' },
    ]);
    await page.goto(`/ecoe/${ecoe.id}/admin/students`);

    await fila(page, '71000001A').getByRole('checkbox').check();
    await fila(page, '71000002B').getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
    // Confirmación del borrado múltiple (overlay sin `data-testid`).
    await page.getByRole('button', { name: /Aceptar|Eliminar/ }).last().click();

    await expect(fila(page, '71000003C')).toBeVisible();
    await expect(fila(page, '71000001A')).toHaveCount(0);
    await expect(fila(page, '71000002B')).toHaveCount(0);
    await expect.poll(() => estudiantesApi(api, ecoe.id)).toEqual([['71000003C', 'Tres', 'C']]);
  });

  test('importar desde CSV con el formato de la plantilla: la fila errónea se muestra con su mensaje', async ({
    page,
    api,
    nombre,
    permitirConsola,
  }, testInfo) => {
    // La fila sin nombre la rechaza la WebUI (INVALID_ITEM) y escribe «save ERROR» en la consola.
    permitirConsola(/save ERROR/);
    const ecoe = await api.crearEcoe(nombre('estudiantes'));
    await page.goto(`/ecoe/${ecoe.id}/admin/students`);

    // La plantilla que descarga la pantalla tiene la cabecera "dni";"name";"surnames".
    await page.getByRole('button', { name: 'Importar', exact: true }).click();
    const [descarga] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Descargar plantilla' }).click(),
    ]);
    const plantilla = testInfo.outputPath('plantilla.csv');
    await descarga.saveAs(plantilla);
    const cabecera = fs.readFileSync(plantilla, 'utf8').split('\n')[0].replace('﻿', '').trim();
    expect(cabecera).toBe('"dni";"name";"surnames"');
    await page.getByRole('button', { name: 'Cerrar' }).click();

    const fichero = testInfo.outputPath('estudiantes.csv');
    fs.writeFileSync(
      fichero,
      csv([
        ['dni', 'name', 'surnames'],
        ['81000001A', 'Dani', 'Perez Lopez'],
        ['81000002B', '', 'Sin Nombre'],
        ['81000003C', 'Eva', 'Rubio Mata'],
      ]),
    );
    await importarCsv(page, fichero);

    // Panel de errores de importación: solo la fila sin nombre, con su mensaje.
    const errores = page.locator('.ant-drawer-open').filter({ hasText: 'Errores Importación' });
    await expect(errores).toContainText('INVALID_ITEM');
    await expect(errores).toContainText('81000002B');
    await expect(errores.getByText('INVALID_ITEM')).toHaveCount(1);
    await errores.locator('.ant-drawer-close').click();
    // La tabla no se refresca sola con una importación con errores (ver el `fixme` de abajo): se recarga.
    await page.reload();
    await expect(fila(page, '81000001A')).toContainText('Dani');
    await expect(fila(page, '81000003C')).toContainText('Eva');
    await expect(fila(page, '81000002B')).toHaveCount(0);
    await expect.poll(() => estudiantesApi(api, ecoe.id)).toEqual([
      ['81000001A', 'Dani', 'Perez Lopez'],
      ['81000003C', 'Eva', 'Rubio Mata'],
    ]);
  });

  // Fallo de la aplicación: tras una importación CSV con alguna fila errónea (INVALID_ITEM), la tabla no se
  // refresca: sigue en «No hay datos» aunque las filas válidas ya están en la API (POST /students 200 ×2),
  // incluso tras cerrar el panel de errores. Solo aparecen al recargar. Una importación sin errores sí refresca.
  // Consola: «save ERROR:  [Object]».
  test.fixme('importar con una fila errónea: la tabla muestra las válidas sin recargar', async ({
    page,
    api,
    nombre,
    permitirConsola,
  }, testInfo) => {
    permitirConsola(/save ERROR/);
    const ecoe = await api.crearEcoe(nombre('estudiantes'));
    const fichero = testInfo.outputPath('estudiantes.csv');
    fs.writeFileSync(
      fichero,
      csv([
        ['dni', 'name', 'surnames'],
        ['82000001A', 'Dani', 'Perez Lopez'],
        ['82000002B', '', 'Sin Nombre'],
      ]),
    );
    await page.goto(`/ecoe/${ecoe.id}/admin/students`);
    await importarCsv(page, fichero);
    await page.locator('.ant-drawer-open').filter({ hasText: 'Errores Importación' }).locator('.ant-drawer-close').click();
    await expect(fila(page, '82000001A')).toContainText('Dani');
  });
});
