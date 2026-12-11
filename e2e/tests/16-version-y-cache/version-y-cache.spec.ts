import type { Page } from '@playwright/test';
import { test, expect } from '../../fixtures';
import { irAInicio, leerPie, pieVersion } from '../../fixtures/pantalla';

// Sección 16 · versión y caché (F13). Solo lectura sobre la aplicación.

const AVISO_CACHE = 'Estás viendo una versión antigua guardada en caché';

test.describe('versión y caché', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('«Acerca de» muestra versión, commit y fecha de WebUI y API', async ({ page, request }) => {
    const api = await (await request.get('/backend/status/version')).json();
    const webui = await (await request.get('/assets/version.json')).json();

    await irAInicio(page);
    await pieVersion(page).click();
    const dialogo = page.getByRole('dialog');
    await expect(dialogo.getByRole('columnheader')).toHaveText([
      'Componente',
      'Versión',
      'Commit',
      'Fecha de compilación',
    ]);

    for (const [componente, datos] of [
      ['WebUI', webui],
      ['API', api],
    ] as const) {
      const celdas = dialogo.getByRole('row', { name: new RegExp(`^${componente} `) }).getByRole('cell');
      await expect(celdas).toHaveText([componente, datos.version, datos.commit.slice(0, 7), datos.build_date]);
    }
    // El aviso de caché depende de que la versión de la WebUI cargada coincida con la del servidor
    // (`assets/version.json`) y con la del API: si difieren (imagen con versiones mezcladas), hay punto; si no, no.
    const coincide = webui.version === api.version;
    await expect(dialogo.getByText(AVISO_CACHE)).toHaveCount(coincide ? 0 : 1);
    await expect(page.getByTestId('version-aviso-cache')).toHaveCount(coincide ? 0 : 1);
  });

  test('el botón «Copiar» deja la versión en el portapapeles', async ({ page, request }) => {
    const api = await (await request.get('/backend/status/version')).json();
    const webui = await (await request.get('/assets/version.json')).json();

    await irAInicio(page);
    await pieVersion(page).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Copiar' }).click();

    const copiado = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiado).toContain('WebUI');
    expect(copiado).toContain('API');
    expect(copiado).toContain(webui.commit.slice(0, 7));
    expect(copiado).toContain(api.commit.slice(0, 7));
    expect(copiado).toContain(api.version);
  });

  test('si version.json del servidor no coincide, avisa de caché con un punto en el pie', async ({ page }) => {
    // Simula que el servidor ya tiene otra compilación de la WebUI que la cargada en el navegador.
    await page.route('**/assets/version.json*', async (route) => {
      const real = await (await route.fetch()).json();
      await route.fulfill({
        json: { ...real, commit: 'f'.repeat(40), build_date: '2099-01-01T00:00:00Z' },
      });
    });

    await irAInicio(page);
    await expect(page.getByTestId('version-aviso-cache')).toBeVisible();
    // El pie sigue mostrando la versión realmente cargada, no la del servidor.
    expect((await leerPie(page)).webui.commit).not.toBe('fffffff');

    await pieVersion(page).click();
    await expect(page.getByRole('dialog').getByText(AVISO_CACHE)).toBeVisible();
  });

  test.describe('pie sin scroll a 1366×768', () => {
    test.use({ viewport: { width: 1366, height: 768 } });

    /** El documento no desborda la ventana y el pie queda a la vista. */
    async function sinScrollYPieVisible(page: Page): Promise<void> {
      await expect(pieVersion(page)).toBeVisible();
      const m = await page.evaluate(() => ({
        alto: document.documentElement.scrollHeight,
        ventana: window.innerHeight,
        pie: document.querySelector('nz-footer')!.getBoundingClientRect().bottom,
      }));
      expect(m.alto).toBeLessThanOrEqual(m.ventana);
      expect(m.pie).toBeLessThanOrEqual(m.ventana);
    }

    test('en la lista de ECOE no hay scroll y el pie está visible', async ({ page }) => {
      await irAInicio(page);
      await sinScrollYPieVisible(page);
    });

    test.describe('sin sesión', () => {
      test.use({ storageState: { cookies: [], origins: [] } });

      test('en el login no hay scroll y el pie está visible', async ({ page }) => {
        await page.goto('/login');
        await expect(page.getByRole('textbox', { name: 'Correo electrónico' })).toBeVisible();
        await sinScrollYPieVisible(page);
      });
    });
  });
});
