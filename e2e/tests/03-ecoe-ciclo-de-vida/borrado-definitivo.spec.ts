import fs from 'fs';
import { Page } from '@playwright/test';
import { test, expect } from '../../fixtures';
import { ClienteApi } from '../../fixtures/api';
import { credenciales, EVALUADORES } from '../../fixtures/evaluadores';
import { irAInicio, tarjetaEcoe } from '../../fixtures/pantalla';

// Sección 03 · F27: borrado definitivo de una ECOE archivada. Cada test crea y archiva la suya por la API; lo que
// quede se borra en la limpieza. Estos tests exigen una API con F27 (`DELETE /ecoes/archive/<id>`).

const RAIZ = '/backend/api/v1';
const SOLO_ARCHIVADA = 'Solo se puede borrar una ECOE archivada';

/** Va a la lista de ECOE, abre las archivadas y devuelve la tarjeta de la ECOE. */
async function tarjetaArchivada(page: Page, nombre: string) {
  await irAInicio(page);
  await page.getByRole('button', { name: 'Mostrar ECOES Archivadas' }).click();
  const tarjeta = tarjetaEcoe(page, nombre);
  await expect(tarjeta).toBeVisible();
  return tarjeta;
}

const modalBorrar = (page: Page) => page.getByTestId('ecoe-borrar-modal');
const campoNombre = (page: Page) =>
  modalBorrar(page).locator('input[data-testid="ecoe-borrar-nombre"], [data-testid="ecoe-borrar-nombre"] input');

test.describe('ECOE · borrado definitivo', () => {
  // Contra una API sin F27 (el DELETE definitivo da 404/405 sobre una archivada que existe) no hay nada que probar.
  test.beforeEach(async ({ api }) => {
    test.skip(!(await api.tieneBorradoDefinitivo()), 'La API no tiene el borrado definitivo (F27)');
  });

  test('borrar una archivada desde la pantalla: el botón espera al nombre exacto, la API da 404 y el nombre se puede reutilizar', async ({ page, api, nombre }) => {
    const n = nombre('borrar');
    const ecoe = await api.crearEcoe(n);
    await api.archivarEcoe(ecoe.id);

    const tarjeta = await tarjetaArchivada(page, n);
    await tarjeta.getByTestId('ecoe-borrar-definitivo').click();
    await expect(modalBorrar(page)).toBeVisible();
    const confirmar = modalBorrar(page).getByTestId('ecoe-borrar-confirmar');
    await expect(confirmar).toBeDisabled();

    // Un nombre distinto (o solo parecido) no habilita el botón.
    for (const otro of [`${n}-otra`, n.toLowerCase(), n.slice(0, -1)]) {
      await campoNombre(page).fill(otro);
      await expect(confirmar, `«${otro}»`).toBeDisabled();
    }

    await campoNombre(page).fill(n);
    await expect(confirmar).toBeEnabled();
    await confirmar.click();

    await expect(page.getByText('ECOE borrada definitivamente')).toBeVisible();
    await expect(modalBorrar(page)).toHaveCount(0);
    await expect(tarjetaEcoe(page, n)).toHaveCount(0);

    // La API ya no la tiene, ni archivada ni activa, y el nombre queda libre.
    expect((await api.peticiones.get(`${RAIZ}/ecoes/archive/${ecoe.id}`)).status()).toBe(404);
    expect(await api.ecoePorNombre(n)).toBeUndefined();
    const nueva = await api.crearEcoe(n);
    expect(nueva.id).not.toBe(ecoe.id);
  });

  test('el modal exporta la ECOE archivada (descarga un .ecoe)', async ({ page, api, nombre }, testInfo) => {
    const n = nombre('borrar');
    const ecoe = await api.crearEcoe(n);
    await api.crearArea(ecoe, 'Anamnesis', '1');
    await api.archivarEcoe(ecoe.id);

    const tarjeta = await tarjetaArchivada(page, n);
    await tarjeta.getByTestId('ecoe-borrar-definitivo').click();
    const [descarga] = await Promise.all([
      page.waitForEvent('download'),
      modalBorrar(page).getByTestId('ecoe-borrar-exportar').click(),
    ]);
    expect(descarga.suggestedFilename()).toBe(`${n}.ecoe`);
    const fichero = testInfo.outputPath(descarga.suggestedFilename());
    await descarga.saveAs(fichero);
    expect(Object.keys(JSON.parse(fs.readFileSync(fichero, 'utf8')))).toEqual(
      expect.arrayContaining(['areas', 'stations', 'rounds', 'shifts', 'stages']),
    );

    // Exportar no borra nada: el modal sigue abierto y la ECOE sigue archivada.
    await expect(modalBorrar(page)).toBeVisible();
    expect((await api.peticiones.get(`${RAIZ}/ecoes/archive/${ecoe.id}`)).status()).toBe(200);
  });

  test('la API rechaza borrar una ECOE activa (409) o que no existe (404)', async ({ api, nombre }) => {
    const borrador = await api.crearEcoe(nombre('borrar'));
    const publicada = await api.crearEcoe(nombre('borrar'));
    await api.publicarConCronometro(publicada);

    for (const e of [borrador, publicada]) {
      const r = await api.borrarDefinitivamente(e.id);
      expect(r.status(), e.name).toBe(409);
      expect((await r.json()).message).toBe(SOLO_ARCHIVADA);
      // Sigue ahí.
      expect((await api.peticiones.get(`${RAIZ}/ecoes/${e.id}`)).status()).toBe(200);
    }

    expect((await api.borrarDefinitivamente(2_000_000_000)).status()).toBe(404);
  });

  test('la API exporta una archivada con el mismo formato que una activa; si no existe, 404', async ({ api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('borrar'));
    await api.crearArea(ecoe, 'Anamnesis', '1');
    const activa = await (await api.peticiones.get(`${RAIZ}/ecoes/${ecoe.id}/export`)).json();
    await api.archivarEcoe(ecoe.id);

    const r = await api.peticiones.get(`${RAIZ}/ecoes/archive/${ecoe.id}/export`);
    expect(r.status()).toBe(200);
    expect(Object.keys(await r.json()).sort()).toEqual(Object.keys(activa).sort());
    expect((await api.peticiones.get(`${RAIZ}/ecoes/archive/2000000000/export`)).status()).toBe(404);
  });

  test.describe('evaluador', () => {
    test.use({ storageState: EVALUADORES.conRol.estado });

    test('no puede borrar ni exportar una archivada (403) y no ve la acción', async ({ page, api, nombre, baseURL }) => {
      const ecoe = await api.crearEcoe(nombre('borrar'));
      await api.archivarEcoe(ecoe.id);

      const { email, password } = credenciales().conRol;
      const evaluador = await ClienteApi.crear(baseURL!, email, password);
      try {
        expect((await evaluador.borrarDefinitivamente(ecoe.id)).status()).toBe(403);
        expect((await evaluador.peticiones.get(`${RAIZ}/ecoes/archive/${ecoe.id}/export`)).status()).toBe(403);
      } finally {
        await evaluador.cerrar();
      }
      // La ECOE sigue archivada.
      expect((await api.peticiones.get(`${RAIZ}/ecoes/archive/${ecoe.id}`)).status()).toBe(200);

      // En pantalla: primero se comprueba que la portada del evaluador ha cargado (la API ha respondido la lista).
      const lista = page.waitForResponse((r) => r.request().method() === 'GET' && /\/api\/v1\/ecoes(\?|$)/.test(r.url()));
      await page.goto('/ecoe');
      expect((await lista).ok()).toBe(true);
      await expect(page).toHaveURL(/\/ecoe$/);

      // Si el evaluador puede abrir las archivadas, la acción no sale en ninguna tarjeta; si no puede, se comprueba.
      const verArchivadas = page.getByRole('button', { name: 'Mostrar ECOES Archivadas' });
      if ((await verArchivadas.count()) > 0) {
        const archivadas = page.waitForResponse((r) => /\/api\/v1\/ecoes\/archive(\?|$)/.test(r.url()));
        await verArchivadas.click();
        await archivadas;
        await page.waitForLoadState('networkidle');
      } else {
        await expect(verArchivadas).toHaveCount(0);
      }
      await expect(page.getByTestId('ecoe-borrar-definitivo')).toHaveCount(0);
    });
  });
});
