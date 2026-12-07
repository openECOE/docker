import { test, expect } from '../../fixtures';
import { irAInicio, leerPie, pieVersion, tamanoDePagina } from '../../fixtures/pantalla';

// Sección 00 · humo. Solo lectura: apta para UAT.

test.describe('humo', () => {
  test('entra con la sesión del administrador y ve la lista de ECOE', async ({ page, api }) => {
    await irAInicio(page);
    await expect(page).toHaveURL(/\/ecoe$/);
    await expect(page.getByRole('textbox', { name: 'Correo electrónico' })).toHaveCount(0);
    await expect(page.getByText('ECOES', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Lista', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mostrar ECOES Archivadas' })).toBeVisible();

    // La lista de la pantalla coincide con la de la API. La portada puede paginar las ECOE (en un entorno con datos):
    // la primera página muestra min(total, tamaño de página) tarjetas, y recorriéndolas todas salen las del total.
    const enApi = (await api.listarEcoes()).length;
    const tarjetas = page.getByTestId('ecoe-abrir');
    const tamano = await tamanoDePagina(page);
    await expect(tarjetas).toHaveCount(tamano === null ? enApi : Math.min(enApi, tamano));

    const siguiente = page.locator('li.ant-pagination-next').first();
    let vistas = await tarjetas.count();
    while (tamano !== null && (await siguiente.count()) > 0 && (await siguiente.getAttribute('aria-disabled')) !== 'true') {
      const activa = page.locator('.ant-pagination-item-active').first();
      const antes = await activa.getAttribute('title');
      await siguiente.click();
      await expect(activa).not.toHaveAttribute('title', antes ?? '');
      const esperadas = Math.min(enApi - vistas, tamano!);
      await expect(tarjetas).toHaveCount(esperadas);
      vistas += esperadas;
    }
    expect(vistas).toBe(enApi);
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
