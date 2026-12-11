import { test, expect } from '../../fixtures';
import { crearEcoeCompleta, idDe, type EcoeCompleta } from '../../fixtures/ecoeCompleta';
import type { ClienteApi } from '../../fixtures/api';
import type { Page } from '@playwright/test';

// Sección 11 · cronómetro. La ECOE se crea por la API con una fase muy corta; cada test la publica (carga su
// configuración en el cronómetro) y, al terminar, se aborta el cronómetro y se archiva. Estados de ronda según el
// cronómetro: `GET /chrono/rounds-status/<ecoe>` → `{ <idRonda>: CREATED | RUNNING | PAUSED | FINISHED | ABORTED }`.

const MENSAJE_BORRADOR = /No se puede poner la ecoe \d+ en borrador mientras hay un cronometro activo/;
const MENSAJE_ARCHIVAR = /No se puede archivar la ecoe \d+ mientras hay un cronometro activo/;

/** ECOE completa y publicada. `duracionFase` en segundos (una fase por vuelta; la ronda hace 2 vueltas). */
async function publicada(api: ClienteApi, nombre: (s: string) => string, duracionFase: number): Promise<EcoeCompleta> {
  const c = await crearEcoeCompleta(api, nombre('cronometro'), { duracionFase });
  await api.publicarConCronometro(c.ecoe);
  return c;
}

const estadoRonda = (api: ClienteApi, c: EcoeCompleta) => async () =>
  (await api.estadoRondas(c.ecoe.id))[String(idDe(c.ronda))];

/** Abre la pantalla del cronómetro y cierra el aviso «Sonido desactivado», que tapa «Poner en borrador». */
async function abrirCronometro(page: Page, c: EcoeCompleta): Promise<void> {
  await page.goto(`/ecoe/${c.ecoe.id}/chrono`);
  await expect(page.getByTestId('crono-iniciar')).toBeVisible();
  // El aviso de sonido solo sale si el navegador no puede reproducir: se cierra si está a la vista, sin esperarlo.
  const aviso = page.getByTestId('aviso-sonido-cerrar');
  if (await aviso.isVisible()) await aviso.click();
}

/** Segundos que marca la cuenta atrás de la ronda («00:17 Fase corta»); -1 si aún no hay cuenta. */
async function segundos(page: Page): Promise<number> {
  const t = await page.getByTestId('crono-cuenta-atras').first().innerText().catch(() => '');
  const m = t.match(/(\d\d):(\d\d)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

test.describe('cronómetro · iniciar, pausar, reanudar y bucle', () => {
  test('publicar desde la pantalla deja el cronómetro cargado y sin iniciar', async ({ page, api, nombre }) => {
    const c = await crearEcoeCompleta(api, nombre('cronometro'), { duracionFase: 30 });
    api.abortarCronometroAlTerminar(c.ecoe);
    await page.goto(`/ecoe/${c.ecoe.id}/admin`);

    await page.getByTestId('ecoe-publicar').click();
    await expect(page.getByTestId('ecoe-borrador')).toBeVisible();
    await expect.poll(async () => (await api.leerRecurso(c.ecoe.uri)).status).toBe('PUBLISHED');

    await page.goto(`/ecoe/${c.ecoe.id}/chrono`);
    await expect(page.getByText('RONDA UNO')).toBeVisible();
    await expect(page.getByTestId('crono-iniciar')).toBeEnabled();
    await expect.poll(estadoRonda(api, c)).toBe('CREATED');
  });

  test('iniciar la ronda: la cuenta atrás avanza y el cronómetro pasa a RUNNING', async ({ page, api, nombre }) => {
    const c = await publicada(api, nombre, 40);
    await abrirCronometro(page, c);

    await page.getByTestId('crono-iniciar').click();

    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');
    await expect(page.getByTestId('crono-iniciar')).toBeDisabled();
    await expect(page.getByTestId('crono-vuelta').filter({ hasText: '(Vuelta 1/2)' }).first()).toBeVisible();
    // La cuenta atrás baja: primero hay cuenta y luego marca menos.
    await expect.poll(() => segundos(page)).toBeGreaterThan(0);
    const antes = await segundos(page);
    await expect.poll(() => segundos(page), { timeout: 10_000 }).toBeLessThan(antes);
  });

  test('pausar y reanudar todas las rondas', async ({ page, api, nombre }) => {
    const c = await publicada(api, nombre, 40);
    await abrirCronometro(page, c);
    await page.getByTestId('crono-iniciar').click();
    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');

    await page.getByTestId('crono-pausar-todo').click();
    await expect.poll(estadoRonda(api, c)).toBe('PAUSED');
    await expect(page.getByTestId('crono-pausar-todo')).toContainText('Continuar todo');
    // En pausa la cuenta atrás se detiene: no cambia durante un par de segundos.
    const enPausa = await segundos(page);
    await page.waitForTimeout(2500);
    expect(await segundos(page)).toBe(enPausa);

    await page.getByTestId('crono-pausar-todo').click();
    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');
    await expect(page.getByTestId('crono-pausar-todo')).toContainText('Pausar todo');
    await expect.poll(() => segundos(page), { timeout: 10_000 }).toBeLessThan(enPausa);
  });

  test('pausar y reanudar una sola ronda desde su tarjeta', async ({ page, api, nombre }) => {
    const c = await publicada(api, nombre, 40);
    await abrirCronometro(page, c);
    await page.getByTestId('crono-iniciar').click();
    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');

    // El mismo botón alterna «Pausar» / «Continuar»: se espera a que cambie su texto antes de volver a pulsarlo.
    const boton = page.getByTestId(`crono-ronda-pausar-${idDe(c.ronda)}`);
    await expect(boton).toContainText('Pausar');
    await boton.click();
    await expect.poll(estadoRonda(api, c)).toBe('PAUSED');
    await expect(boton).toContainText('Continuar');
    await boton.click();
    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');
  });

  test('modo bucle: al terminar la ronda vuelve a empezar', async ({ page, api, nombre }) => {
    test.setTimeout(60_000);
    // Fase de 2 s: una vuelta dura ~3 s y la ronda tiene 2 vueltas.
    const c = await publicada(api, nombre, 2);
    await abrirCronometro(page, c);

    const peticion = page.waitForRequest((r) => r.url().endsWith(`/ecoes/${c.ecoe.id}/loop`) && r.method() === 'POST');
    await page.getByTestId('crono-bucle').click();
    expect((await peticion).postDataJSON()).toEqual({ loop: true });
    await expect(page.getByRole('button', { name: 'Desactivar bucle' })).toBeVisible();

    await page.getByTestId('crono-iniciar').click();
    // Llega a la 2.ª vuelta y, en bucle, vuelve a la 1.ª sin quedar nunca terminada.
    await expect(page.getByTestId('crono-vuelta').filter({ hasText: '(Vuelta 2/2)' }).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('crono-vuelta').filter({ hasText: '(Vuelta 1/2)' }).first()).toBeVisible({ timeout: 15_000 });
    expect(['RUNNING', 'CREATED']).toContain(await estadoRonda(api, c)());
    await expect(page.getByTestId('crono-iniciar')).toBeDisabled();
  });
});

test.describe('cronómetro · pantalla externa', () => {
  test('la lista /outside enseña la ronda en marcha y su pantalla muestra la cuenta atrás', async ({ page, api, nombre }) => {
    const c = await publicada(api, nombre, 40);
    await api.cronometro(c.ecoe.id, 'start');
    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');

    await page.goto('/outside');
    await expect(page.getByText('Crónometros activos')).toBeVisible();
    const fila = page.getByTestId(`outside-ecoe-${c.ecoe.id}`);
    await expect(fila).toBeVisible();
    await page.getByTestId(`outside-ronda-${idDe(c.ronda)}`).click();

    await expect(page).toHaveURL(new RegExp(`/outside/ecoe/${c.ecoe.id}/round/${idDe(c.ronda)}$`));
    await expect(page.getByText(`${c.ecoe.name} - Ronda uno`)).toBeVisible();
    await expect.poll(() => segundos(page)).toBeGreaterThan(0);
    const antes = await segundos(page);
    await expect.poll(() => segundos(page), { timeout: 10_000 }).toBeLessThan(antes);
    await expect(page.getByTestId('crono-vuelta').filter({ hasText: '(Vuelta 1/2)' }).first()).toBeVisible();
  });

  test('la pantalla externa por URL directa se pone en marcha con la ronda y avanza de vuelta', async ({
    page,
    api,
    nombre,
  }) => {
    test.setTimeout(60_000);
    const c = await publicada(api, nombre, 3);
    await page.goto(`/outside/ecoe/${c.ecoe.id}/round/${idDe(c.ronda)}`);
    await expect(page.getByText(`${c.ecoe.name} - Ronda uno`)).toBeVisible();

    await api.cronometro(c.ecoe.id, 'start');

    await expect(page.getByTestId('crono-cuenta-atras').filter({ hasText: /^\s*00:0[0-3] Fase corta/ }).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('crono-vuelta').filter({ hasText: '(Vuelta 2/2)' }).first()).toBeVisible({ timeout: 15_000 });
  });
});

test.describe('cronómetro · cambio de estado con rondas activas', () => {
  test('con la ronda en marcha no se puede pasar a borrador ni archivar (API: 409)', async ({ api, nombre }) => {
    const c = await publicada(api, nombre, 40);
    await api.cronometro(c.ecoe.id, 'start');
    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');

    const borrador = await api.peticiones.post(`/backend/api/v1/ecoes/${c.ecoe.id}/draft`);
    expect(borrador.status()).toBe(409);
    expect((await borrador.json()).message).toMatch(MENSAJE_BORRADOR);
    const archivar = await api.peticiones.delete(`/backend/api/v1/ecoes/${c.ecoe.id}`);
    expect(archivar.status()).toBe(409);
    expect((await archivar.json()).message).toMatch(MENSAJE_ARCHIVAR);
    await expect.poll(async () => (await api.leerRecurso(c.ecoe.uri)).status).toBe('PUBLISHED');
  });

  test('con la ronda en marcha, la pantalla avisa al pasar a borrador y al archivar', async ({ page, api, nombre, permitirConsola }) => {
    // El 409 del servidor lo registra el navegador en la consola.
    permitirConsola(/Failed to load resource.*409/);
    const c = await publicada(api, nombre, 40);
    await api.cronometro(c.ecoe.id, 'start');
    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');
    await page.goto(`/ecoe/${c.ecoe.id}/admin`);

    await page.getByTestId('ecoe-borrador').click();
    const aviso = page.getByRole('dialog');
    await expect(aviso).toContainText('compruebe que no hay cronómetros activos');
    await expect(aviso).toContainText(MENSAJE_BORRADOR);
    await aviso.getByRole('button', { name: 'Aceptar' }).click();

    await page.getByTestId('ecoe-archivar').click();
    await page.getByRole('button', { name: 'Archivar', exact: true }).click();
    await expect(page.getByText(MENSAJE_ARCHIVAR)).toBeVisible();
    await expect.poll(async () => (await api.leerRecurso(c.ecoe.uri)).status).toBe('PUBLISHED');
  });

  test('con la ronda en pausa tampoco se puede (API: 409)', async ({ api, nombre }) => {
    const c = await publicada(api, nombre, 40);
    await api.cronometro(c.ecoe.id, 'start');
    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');
    expect((await api.cronometro(c.ecoe.id, 'pause')).ok()).toBe(true);
    await expect.poll(estadoRonda(api, c)).toBe('PAUSED');

    expect((await api.peticiones.post(`/backend/api/v1/ecoes/${c.ecoe.id}/draft`)).status()).toBe(409);
    expect((await api.peticiones.delete(`/backend/api/v1/ecoes/${c.ecoe.id}`)).status()).toBe(409);
    await expect.poll(async () => (await api.leerRecurso(c.ecoe.uri)).status).toBe('PUBLISHED');
  });

  test('sin iniciar sí se puede pasar a borrador desde la pantalla y archivar', async ({ page, api, nombre }) => {
    const c = await publicada(api, nombre, 40);
    await expect.poll(estadoRonda(api, c)).toBe('CREATED');
    await page.goto(`/ecoe/${c.ecoe.id}/admin`);

    await page.getByTestId('ecoe-borrador').click();
    await expect(page.getByTestId('ecoe-publicar')).toBeVisible();
    await expect.poll(async () => (await api.leerRecurso(c.ecoe.uri)).status).toBe('DRAFT');

    await api.publicarEcoe(c.ecoe.id);
    await page.reload();
    await page.getByTestId('ecoe-archivar').click();
    await page.getByRole('button', { name: 'Archivar', exact: true }).click();
    await expect(page).toHaveURL(/\/ecoe$/);
    await expect.poll(async () => (await api.ecoePorNombre(c.ecoe.name))?.status).toBe('ARCHIVED');
  });

  test('con la ronda terminada sí se puede pasar a borrador', async ({ api, nombre }) => {
    test.setTimeout(60_000);
    // Fase de 1 s, 2 vueltas: la ronda termina sola en unos 4 s.
    const c = await publicada(api, nombre, 1);
    await api.cronometro(c.ecoe.id, 'start');
    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');
    // Terminada = el cronómetro vuelve a CREATED y se mantiene así.
    await expect
      .poll(async () => {
        const e = await estadoRonda(api, c)();
        if (e !== 'CREATED') return false;
        await new Promise((r) => setTimeout(r, 1200));
        return (await estadoRonda(api, c)()) === 'CREATED';
      }, { timeout: 30_000 })
      .toBe(true);

    const r = await api.peticiones.post(`/backend/api/v1/ecoes/${c.ecoe.id}/draft`);
    expect(r.status()).toBe(200);
    await expect.poll(async () => (await api.leerRecurso(c.ecoe.uri)).status).toBe('DRAFT');
  });

  test('tras detener la ronda sí se puede pasar a borrador', async ({ page, api, nombre }) => {
    const c = await publicada(api, nombre, 40);
    await abrirCronometro(page, c);
    await page.getByTestId('crono-iniciar').click();
    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');

    await page.getByTestId('crono-detener').click();
    // Pide confirmación: «Si se detiene la ECOE no se podrá recuperar el cronometraje».
    await page.locator('.ant-popover').getByRole('button', { name: 'Detener' }).click();
    await expect.poll(estadoRonda(api, c)).not.toBe('RUNNING');

    expect((await api.peticiones.post(`/backend/api/v1/ecoes/${c.ecoe.id}/draft`)).status()).toBe(200);
  });

  test('abortar la ronda y archivar la ECOE enseguida: ya no sale en /outside ni en el cronómetro', async ({ page, api, nombre }) => {
    const c = await publicada(api, nombre, 40);
    await api.cronometro(c.ecoe.id, 'start');
    await expect.poll(estadoRonda(api, c)).toBe('RUNNING');
    await page.goto('/outside');
    await expect(page.getByTestId(`outside-ecoe-${c.ecoe.id}`)).toBeVisible();

    // Sin esperar a que termine el hilo de la ronda.
    expect((await api.cronometro(c.ecoe.id, 'abort')).ok()).toBe(true);
    await api.archivarEcoe(c.ecoe.id);

    await page.goto('/outside');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId(`outside-ecoe-${c.ecoe.id}`)).toHaveCount(0);
    const configuraciones = await (await api.peticiones.get('/chrono/configurations')).json();
    expect(configuraciones.filter((x: any) => x?.ecoe?.id === c.ecoe.id)).toHaveLength(0);
  });
});
