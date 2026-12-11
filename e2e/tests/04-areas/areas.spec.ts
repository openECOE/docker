import { test, expect } from '../../fixtures';
import { botonAnadir, borrarFila, cajon, csv, fila, subirFichero } from '../../fixtures/pantalla';

// Sección 04 · áreas. Cada test crea su ECOE por la API; las áreas quedan con ella al archivarla.

const PLACEHOLDER_NOMBRE = 'Introduzca el nombre...';
const PLACEHOLDER_CODIGO = 'Introduzca el código...';

test.describe('áreas', () => {
  test('crear dos áreas desde la pantalla y verlas en la API', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('areas'));
    await page.goto(`/ecoe/${ecoe.id}/admin/areas`);
    await botonAnadir(page).click();

    const c = cajon(page);
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).first().fill('Anamnesis');
    await c.getByPlaceholder(PLACEHOLDER_CODIGO).first().fill('1');
    await c.getByRole('button', { name: 'Añadir área' }).click();
    await c.getByPlaceholder(PLACEHOLDER_NOMBRE).last().fill('Exploración');
    await c.getByPlaceholder(PLACEHOLDER_CODIGO).last().fill('2');
    await c.getByRole('button', { name: 'Guardar' }).click();

    await expect(fila(page, 'Anamnesis')).toContainText('1');
    await expect(fila(page, 'Exploración')).toContainText('2');
    await expect.poll(async () => (await api.listarRecurso('areas', { ecoe: ecoe.id })).map((a) => [a.name, a.code]).sort()).toEqual([
      ['Anamnesis', '1'],
      ['Exploración', '2'],
    ]);
  });

  test('editar el nombre y el código de un área', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('areas'));
    const area = await api.crearArea(ecoe, 'Original', '7');
    await page.goto(`/ecoe/${ecoe.id}/admin/areas`);

    await fila(page, 'Original').getByTestId('fila-editar').click();
    const campos = page.locator('tbody').getByRole('textbox');
    await campos.nth(0).fill('Editada');
    await campos.nth(1).fill('8');
    await page.getByTestId('fila-guardar').click();

    await expect(fila(page, 'Editada')).toContainText('8');
    await expect(fila(page, 'Original')).toHaveCount(0);
    await expect.poll(() => api.leerRecurso(area.$uri)).toMatchObject({ name: 'Editada', code: '8' });
  });

  test('borrar un área', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('areas'));
    const area = await api.crearArea(ecoe, 'Para borrar', '9');
    await api.crearArea(ecoe, 'Se queda', '10');
    await page.goto(`/ecoe/${ecoe.id}/admin/areas`);

    await borrarFila(page, fila(page, 'Para borrar'));
    await expect(fila(page, 'Para borrar')).toHaveCount(0);
    await expect(fila(page, 'Se queda')).toBeVisible();
    await expect.poll(async () => (await api.listarRecurso('areas', { ecoe: ecoe.id })).map((a) => a.name)).toEqual(['Se queda']);
    expect((await api.listarRecurso('areas', { ecoe: ecoe.id })).some((a) => a.$uri === area.$uri)).toBe(false);
  });

  test('importar áreas desde CSV: las válidas entran y la errónea se muestra con su mensaje', async ({
    page,
    api,
    nombre,
    permitirConsola,
  }, testInfo) => {
    // La fila repetida provoca un 409 esperado: el navegador lo registra en consola y la WebUI
    // escribe «save ERROR» al mostrar el error de importación.
    permitirConsola(/Failed to load resource.*409/);
    permitirConsola(/save ERROR/);
    const ecoe = await api.crearEcoe(nombre('areas'));
    await api.crearArea(ecoe, 'Repetida', '1');
    const fichero = testInfo.outputPath('areas.csv');
    const fs = await import('fs');
    // Misma cabecera que la plantilla de la pantalla. La fila 2 repite un área existente (409).
    fs.writeFileSync(
      fichero,
      csv([
        ['name', 'code'],
        ['Importada uno', '11'],
        ['Repetida', '1'],
        ['Importada dos', '12'],
      ]),
    );

    await page.goto(`/ecoe/${ecoe.id}/admin/areas`);
    await page.getByRole('button', { name: 'Importar', exact: true }).click();
    await subirFichero(page, page.getByTestId('importar-fichero').locator('input[type=file]'), fichero);

    await expect(fila(page, 'Importada uno')).toBeVisible();
    await expect(fila(page, 'Importada dos')).toBeVisible();
    // Panel de errores de importación: una sola fila fallida, con su mensaje.
    const errores = page.locator('.ant-drawer-open').filter({ hasText: 'Errores Importación' });
    await expect(errores).toContainText('409');
    // Exactamente una entrada de error (la fila repetida), sin depender de la frase de estado HTTP.
    // Cada error es un `nz-alert` (`.ant-alert`).
    await expect(errores.locator('.ant-alert')).toHaveCount(1);
    await expect(errores.locator('.ant-alert')).toContainText('409');
    await expect
      .poll(async () => (await api.listarRecurso('areas', { ecoe: ecoe.id })).map((a) => a.name).sort())
      .toEqual(['Importada dos', 'Importada uno', 'Repetida']);
  });
});
