import { test, expect } from '../../fixtures';
import { cajon } from '../../fixtures/pantalla';
import type { Page } from '@playwright/test';

// Sección 07 · cronograma (fases y eventos). Los hijos de la ECOE quedan con ella al archivarla.

const PLACEHOLDER_NOMBRE = 'Introduzca el nombre...';
const modal = (page: Page) => page.locator('.ant-modal');

/** Fases de la ECOE en la API, por orden. */
const fasesApi = async (api: any, ecoeId: number) =>
  (await api.listarRecurso('stages', { ecoe: ecoeId })).sort((a: any, b: any) => a.order - b.order);

test.describe('cronograma', () => {
  test('crear una fase: se crea con los eventos «Iniciar» y «Fin»', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('cronograma'));
    await page.goto(`/ecoe/${ecoe.id}/admin/schedule`);
    await page.getByRole('button', { name: 'Añadir Fase' }).click();
    const m = modal(page);
    await m.getByPlaceholder(PLACEHOLDER_NOMBRE).fill('Fase uno');
    await m.getByPlaceholder('minutos').fill('2');
    await m.getByPlaceholder('segundos').fill('30');
    await m.getByRole('button', { name: 'Guardar' }).click();

    // Pantalla: el nombre y la duración, y los dos eventos por defecto.
    await expect(page.getByRole('tab', { name: 'Fase uno' })).toBeVisible();
    // La duración es un `nz-statistic` sin `data-testid` (ver SELECTORES-PENDIENTES.md).
    await expect(page.locator('.ant-statistic').filter({ hasText: 'Duración' })).toContainText('02:30');
    await expect(page.getByRole('row', { name: /00:00.*Iniciar/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /02:30.*Fin/ })).toBeVisible();
    // API.
    await expect.poll(async () => (await fasesApi(api, ecoe.id)).map((f: any) => [f.name, f.duration])).toEqual([['Fase uno', 150]]);
    const fases = await fasesApi(api, ecoe.id);
    const schedules = await api.listarRecurso('schedules', { stage: Number(fases[0].$uri.split('/').pop()) });
    const eventosApi = async () =>
      (await api.listarRecurso('events', { schedule: Number(schedules[0].$uri.split('/').pop()) }))
        .map((e: any) => [e.time, e.text])
        .sort((a: any, b: any) => a[0] - b[0]);
    await expect.poll(eventosApi).toEqual([
      [0, 'Iniciar'],
      [150, 'Fin'],
    ]);
  });

  test('editar el nombre y la duración de una fase', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('cronograma'));
    const fase = await api.crearFase(ecoe, 'Antigua', 0, 120);
    await page.goto(`/ecoe/${ecoe.id}/admin/schedule`);

    await page.getByRole('button', { name: 'Editar' }).click();
    await page.getByPlaceholder(PLACEHOLDER_NOMBRE).fill('Nueva');
    await page.getByPlaceholder('minutos').fill('5');
    await page.getByPlaceholder('segundos').fill('0');
    await page.getByRole('button', { name: 'Guardar' }).click();

    await expect(page.getByRole('tab', { name: 'Nueva' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Antigua' })).toHaveCount(0);
    await expect.poll(() => api.leerRecurso(fase.$uri)).toMatchObject({ name: 'Nueva', duration: 300 });
  });

  test('reordenar fases con las flechas: el orden cambia en la API', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('cronograma'));
    const primera = await api.crearFase(ecoe, 'Primera', 0, 60);
    const segunda = await api.crearFase(ecoe, 'Segunda', 1, 60);
    await page.goto(`/ecoe/${ecoe.id}/admin/schedule`);

    // La fase activa es la primera: se baja con la flecha «abajo».
    await page.locator('button:has(.anticon-caret-down)').first().click();

    await expect.poll(async () => (await api.leerRecurso(primera.$uri)).order).toBe(1);
    await expect.poll(async () => (await api.leerRecurso(segunda.$uri)).order).toBe(0);
    await expect.poll(async () => (await fasesApi(api, ecoe.id)).map((f: any) => f.name)).toEqual(['Segunda', 'Primera']);
  });

  test('reordenar fases: las pestañas muestran el nuevo orden', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('cronograma'));
    await api.crearFase(ecoe, 'Primera', 0, 60);
    await api.crearFase(ecoe, 'Segunda', 1, 60);
    await page.goto(`/ecoe/${ecoe.id}/admin/schedule`);
    const guardados = Promise.all([1, 2].map(() => page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok())));
    await page.locator('button:has(.anticon-caret-down)').first().click();
    await guardados;
    await expect(page.getByRole('tab').first()).toHaveText('Segunda');
    await page.reload();
    await expect(page.getByRole('tab').first()).toHaveText('Segunda');
    await expect(page.getByRole('tab').last()).toHaveText('Primera');
  });

  test('borrar una fase', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('cronograma'));
    await api.crearFase(ecoe, 'Borrable', 0, 60);
    await api.crearFase(ecoe, 'Permanece', 1, 60);
    await page.goto(`/ecoe/${ecoe.id}/admin/schedule`);

    await page.getByRole('button', { name: 'Eliminar' }).click();
    // Confirmación (popconfirm, overlay sin `data-testid`): aquí el botón se llama «Eliminar».
    await page.locator('.ant-popover').getByRole('button', { name: 'Eliminar' }).click();

    await expect(page.getByRole('tab', { name: 'Borrable' })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Permanece' })).toBeVisible();
    await expect.poll(async () => (await fasesApi(api, ecoe.id)).map((f: any) => f.name)).toEqual(['Permanece']);
  });

  test('añadir un evento con sonido y reproducirlo sin errores', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('cronograma'));
    const fase = await api.crearFase(ecoe, 'Con sonido', 0, 120);
    await page.goto(`/ecoe/${ecoe.id}/admin/schedule`);

    await page.getByRole('button', { name: 'Añadir Evento' }).click();
    const m = modal(page);
    await m.getByPlaceholder('minutos').fill('1');
    await m.getByPlaceholder('Introduzca el texto...').fill('Aviso');
    // Desplegable de sonidos: overlay sin `data-testid` (ver SELECTORES-PENDIENTES.md).
    await m.locator('nz-select').first().click();
    await page.locator('.ant-select-dropdown').getByText('Alarma', { exact: true }).click();
    await m.getByRole('button', { name: 'Guardar' }).click();

    const filaEvento = page.getByRole('row', { name: /01:00.*Aviso/ });
    await expect(filaEvento).toBeVisible();
    await expect.poll(async () => {
      const ev = (await api.listarRecurso('events', { schedule: Number(fase.schedule.$uri.split('/').pop()) })).find(
        (e: any) => e.text === 'Aviso',
      );
      return ev && [ev.time, ev.sound];
    }).toEqual([60, 'beep_alarm.mp3']);

    // Reproducir: el `NotAllowedError` de reproducir sin interacción está en la lista blanca;
    // cualquier otro error de consola o de página hace fallar el test (accesorio `vigilancia`).
    const audio = page.waitForResponse((r) => r.url().includes('assets/sounds/beep_alarm.mp3'));
    await filaEvento.getByRole('button', { name: 'Alarma' }).click();
    expect((await audio).status()).toBeLessThan(400);
  });

  test('editar y borrar un evento dentro de una fase', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('cronograma'));
    const fase = await api.crearFase(ecoe, 'Eventos', 0, 180);
    await api.crearEvento(fase, 30, 'Primero', 'entrar.mp3');
    await api.crearEvento(fase, 90, 'Segundo');
    await page.goto(`/ecoe/${ecoe.id}/admin/schedule`);
    const scheduleId = Number(fase.schedule.$uri.split('/').pop());
    const textos = async () =>
      (await api.listarRecurso('events', { schedule: scheduleId })).map((e: any) => e.text).sort();

    // Editar el texto del segundo evento.
    await page.getByRole('row', { name: /01:30.*Segundo/ }).getByTestId('fila-editar').click();
    // El campo de texto de la fila en edición no tiene placeholder ni `data-testid`: es el último cuadro de texto.
    await page.locator('tbody tr').filter({ has: page.getByTestId('fila-guardar') }).getByRole('textbox').last().fill('Segundo editado');
    await page.getByTestId('fila-guardar').click();
    await expect(page.getByRole('row', { name: /Segundo editado/ })).toBeVisible();
    await expect.poll(textos).toContain('Segundo editado');

    // Borrar el primero.
    await page.getByRole('row', { name: /00:30.*Primero/ }).getByTestId('fila-borrar').click();
    await page.getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.getByRole('row', { name: /Primero/ })).toHaveCount(0);
    await expect.poll(textos).not.toContain('Primero');
  });
});
