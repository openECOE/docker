import { test, expect } from '../../fixtures';
import { irAInicio, leerPie, pieVersion } from '../../fixtures/pantalla';

// Sección 00 · humo. Solo lectura: apta para UAT.

test.describe('humo', () => {
  test('entra con la sesión del administrador y ve la lista de ECOE', async ({ page, api }) => {
    await irAInicio(page);
    await expect(page).toHaveURL(/\/ecoe$/);
    await expect(page.getByRole('textbox', { name: 'Correo electrónico' })).toHaveCount(0);
    await expect(page.getByText('ECOES', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Lista', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mostrar ECOES Archivadas' })).toBeVisible();

    // La portada (sin paginador) muestra las ECOE activas de la organización del usuario, no las de todas las que puede leer.
    const enApi = await api.listarEcoesDeMiOrganizacion();
    await expect(page.getByTestId('ecoe-abrir')).toHaveCount(enApi.length);
    const nombres = await page.getByTestId('ecoe-tarjeta').evaluateAll((t) => t.map((x) => x.getAttribute('data-ecoe-nombre')));
    expect(nombres.sort()).toEqual(enApi.map((e) => e.name).sort());
  });

  test('el pie muestra WebUI y API y coincide con /backend/status/version y assets/version.json', async ({
    page,
    request,
  }) => {
    await irAInicio(page);
    await expect(pieVersion(page)).toContainText(/WebUI .* · API /);
    const pie = await leerPie(page);

    const api = await (await request.get('/backend/status/version')).json();
    const webui = await (await request.get('/assets/version.json')).json();
    expect(api.component).toBe('api');

    expect(pie.api).toEqual({ version: api.version, commit: api.commit.slice(0, 7) });
    expect(pie.webui).toEqual({ version: webui.version, commit: webui.commit.slice(0, 7) });
  });

  test('«Acerca de» muestra las dos versiones con versión y commit', async ({ page, request }) => {
    await irAInicio(page);
    await pieVersion(page).click();
    const dialogo = page.getByRole('dialog');
    await expect(dialogo).toContainText('Acerca de');
    const api = await (await request.get('/backend/status/version')).json();
    const filaApi = dialogo.getByRole('row', { name: /^API / });
    await expect(filaApi).toContainText(api.version);
    await expect(filaApi).toContainText(api.commit.slice(0, 7));
    await expect(dialogo.getByRole('row', { name: /^WebUI / })).toBeVisible();
  });
});
