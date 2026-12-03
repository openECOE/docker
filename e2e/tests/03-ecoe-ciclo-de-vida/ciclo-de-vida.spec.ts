import fs from 'fs';
import { test, expect } from '../../fixtures';
import { abrirCrearEcoe, cajonAbierto, irAInicio, tarjetaEcoe } from '../../fixtures/pantalla';

// Sección 03 · ciclo de vida de una ECOE. Cada test crea sus datos por la API (o desde
// la pantalla, si es lo que se prueba) y la limpieza archiva lo creado al terminar.

const AVISO_REPETIDO = 'Ya existe una ECOE con este nombre.';

test.describe('ECOE · ciclo de vida', () => {
  test('crear una ECOE desde la pantalla y verla en la API', async ({ page, api, nombre }) => {
    const n = nombre('ecoe');
    api.limpiarEcoe(n);
    await irAInicio(page);
    const campo = await abrirCrearEcoe(page);
    await campo.fill(n);
    await cajonAbierto(page).getByRole('button', { name: 'Crear' }).click();

    await expect(tarjetaEcoe(page, n)).toBeVisible();
    await expect.poll(() => api.estadoEcoe(n)).toBe('DRAFT');
  });

  test('el nombre repetido se rechaza, también con otras mayúsculas o espacios en los extremos', async ({ page, api, nombre }) => {
    const n = nombre('ecoe');
    await api.crearEcoe(n);
    await irAInicio(page);
    const campo = await abrirCrearEcoe(page);
    const crear = cajonAbierto(page).getByRole('button', { name: 'Crear' });

    for (const variante of [n, n.toUpperCase(), n.toLowerCase(), `  ${n}  `]) {
      await campo.fill(variante);
      await expect(cajonAbierto(page).getByText(AVISO_REPETIDO), `«${variante}»`).toBeVisible();
      await expect(crear).toBeDisabled();
    }

    // Un nombre distinto sí se admite.
    await campo.fill(`${n}-otra`);
    await expect(cajonAbierto(page).getByText(AVISO_REPETIDO)).toBeHidden();
    await expect(crear).toBeEnabled();
    // Y en la API sigue habiendo una sola.
    expect((await api.listarEcoes()).filter((e) => e.name === n)).toHaveLength(1);
  });

  test('el nombre de una ECOE archivada también cuenta como repetido', async ({ page, api, nombre }) => {
    const n = nombre('ecoe');
    const ecoe = await api.crearEcoe(n);
    await api.archivarEcoe(ecoe.id);

    // La API lo rechaza con 409 aunque la ECOE esté archivada…
    const org = await api.organizacionActual();
    const r = await api.peticiones.post('/backend/api/v1/ecoes', { data: { name: n, organization: { $ref: org } } });
    expect(r.status()).toBe(409);

    // …y la pantalla avisa en el campo.
    await irAInicio(page);
    const campo = await abrirCrearEcoe(page);
    await campo.fill(n.toUpperCase());
    await expect(cajonAbierto(page).getByText(AVISO_REPETIDO)).toBeVisible();
    await expect(cajonAbierto(page).getByRole('button', { name: 'Crear' })).toBeDisabled();
  });

  test('renombrar desde la información de la ECOE', async ({ page, api, nombre }) => {
    const n = nombre('ecoe');
    const nuevo = `${n}-renombrada`;
    const ecoe = await api.crearEcoe(n);
    api.limpiarEcoe(nuevo);

    await irAInicio(page);
    await tarjetaEcoe(page, n).getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/ecoe/${ecoe.id}/admin$`));
    // SELECTORES-PENDIENTES: el lápiz de renombrar no tiene nombre accesible.
    await page.locator('.ant-page-header-heading-title a:has(.anticon-edit)').click();
    await cajonAbierto(page).getByRole('textbox', { name: 'Nombre de la ECOE' }).fill(nuevo);
    await cajonAbierto(page).getByRole('button', { name: 'Guardar' }).click();

    await expect(page.locator('.ant-page-header-heading-title', { hasText: nuevo })).toBeVisible();
    await expect.poll(() => api.ecoePorNombre(nuevo).then((e) => e?.id)).toBe(ecoe.id);
    expect(await api.ecoePorNombre(n)).toBeUndefined();
  });

  test('clonar una ECOE crea «<nombre> Copia»', async ({ page, api, nombre }) => {
    const n = nombre('ecoe');
    await api.crearEcoe(n);
    api.limpiarEcoe(`${n} Copia`);

    await irAInicio(page);
    // SELECTORES-PENDIENTES: las acciones de la tarjeta (editar, exportar, duplicar) solo son iconos.
    await tarjetaEcoe(page, n).locator('a:has(.anticon-copy)').click();
    await expect(page.getByText('ECOE duplicada correctamente')).toBeVisible();
    await expect(tarjetaEcoe(page, `${n} Copia`)).toBeVisible();
    await expect.poll(() => api.estadoEcoe(`${n} Copia`)).toBe('DRAFT');
  });

  test('exportar una ECOE y volver a importarla con otro nombre', async ({ page, api, nombre }, testInfo) => {
    const n = nombre('ecoe');
    const importada = `${n}-importada`;
    await api.crearEcoe(n);
    api.limpiarEcoe(importada);

    await irAInicio(page);
    const [descarga] = await Promise.all([
      page.waitForEvent('download'),
      tarjetaEcoe(page, n).locator('a:has(.anticon-download)').click(),
    ]);
    expect(descarga.suggestedFilename()).toBe(`${n}.ecoe`);
    const fichero = testInfo.outputPath(descarga.suggestedFilename());
    await descarga.saveAs(fichero);
    expect(Object.keys(JSON.parse(fs.readFileSync(fichero, 'utf8')))).toEqual(
      expect.arrayContaining(['areas', 'stations', 'rounds', 'shifts', 'stages']),
    );

    await abrirCrearEcoe(page);
    // SELECTORES-PENDIENTES: la zona de arrastrar fichero tiene un input oculto sin etiqueta.
    await cajonAbierto(page).locator('input[type=file]').setInputFiles(fichero);
    const dialogo = page.getByRole('dialog');
    await dialogo.getByRole('textbox', { name: 'Nombre de la ECOE' }).fill(importada);
    await dialogo.getByRole('button', { name: 'Aceptar' }).click();

    await expect(page.getByText('ECOE importada correctamente')).toBeVisible();
    await expect(tarjetaEcoe(page, importada)).toBeVisible();
    await expect.poll(() => api.estadoEcoe(importada)).toBe('DRAFT');
  });

  test('archivar desde la pantalla y restaurar por la API', async ({ page, api, nombre }) => {
    const n = nombre('ecoe');
    const ecoe = await api.crearEcoe(n);

    await irAInicio(page);
    await tarjetaEcoe(page, n).getByRole('link').click();
    // SELECTORES-PENDIENTES: «Archivar ECOE» y «Publicar ECOE» son <a> sin rol de botón.
    await page.getByText('Archivar ECOE').click();
    await page.getByRole('button', { name: 'Archivar', exact: true }).click();

    // Vuelve a la lista y la ECOE ya no está entre las activas; la API la da por archivada.
    await expect(page).toHaveURL(/\/ecoe$/);
    await expect(tarjetaEcoe(page, n)).toHaveCount(0);
    await expect.poll(() => api.estadoEcoe(n)).toBe('ARCHIVED');
    expect((await api.listarEcoes()).some((e) => e.id === ecoe.id)).toBe(false);

    // Restaurada por la API, vuelve a la lista de activas de la pantalla.
    await api.restaurarEcoe(ecoe.id);
    await irAInicio(page);
    await expect(tarjetaEcoe(page, n)).toBeVisible();
    expect(await api.estadoEcoe(n)).toBe('DRAFT');
  });

  // FIXME(app): la pantalla de inicio solo pide la primera página de 50 archivadas (orden ascendente,
  // `ECOE.archive({page:1, perPage:50})` en home.component.ts) y las activas con perPage 100. Con más de
  // 50 archivadas, las nuevas no aparecen y no se pueden restaurar desde la pantalla. Se corregirá en la
  // WebUI en otro change; entonces se quita el fixme.
  test.fixme('archivar, ver archivadas y restaurar desde la pantalla (límite de 50 archivadas en inicio)', async ({ page, api, nombre }) => {
    const n = nombre('ecoe');
    const ecoe = await api.crearEcoe(n);

    await irAInicio(page);
    await tarjetaEcoe(page, n).getByRole('link').click();
    // SELECTORES-PENDIENTES: «Archivar ECOE» y «Publicar ECOE» son <a> sin rol de botón.
    await page.getByText('Archivar ECOE').click();
    await page.getByRole('button', { name: 'Archivar', exact: true }).click();

    // Vuelve a la lista: ya no está entre las activas…
    await expect(page).toHaveURL(/\/ecoe$/);
    await expect(tarjetaEcoe(page, n)).toHaveCount(0);
    await expect.poll(() => api.estadoEcoe(n)).toBe('ARCHIVED');

    // …pero sí entre las archivadas, con su botón de restaurar.
    await page.getByRole('button', { name: 'Mostrar ECOES Archivadas' }).click();
    const archivada = tarjetaEcoe(page, n);
    await expect(archivada).toBeVisible();
    await archivada.getByText('Restaurar ECOE').click();

    // Al restaurar, la pantalla vuelve a la lista de activas y la ECOE está en ella.
    await expect(page.getByRole('button', { name: 'Mostrar ECOES Archivadas' })).toBeVisible();
    await expect(tarjetaEcoe(page, n)).toBeVisible();
    await expect.poll(() => api.estadoEcoe(n)).toBe('DRAFT');
    expect((await api.listarEcoes()).some((e) => e.id === ecoe.id)).toBe(true);
  });


  test('publicar y pasar a borrador desde la información de la ECOE', async ({ page, api, nombre }) => {
    const n = nombre('ecoe');
    await api.crearEcoe(n);

    await irAInicio(page);
    await tarjetaEcoe(page, n).getByRole('link').click();
    await page.getByText('Publicar ECOE').click();
    await expect(page.getByText('Poner en borrador')).toBeVisible();
    await expect(page.getByText('Publicar ECOE')).toHaveCount(0);
    await expect.poll(() => api.estadoEcoe(n)).toBe('PUBLISHED');

    await page.getByText('Poner en borrador').click();
    await expect(page.getByText('Publicar ECOE')).toBeVisible();
    await expect.poll(() => api.estadoEcoe(n)).toBe('DRAFT');
  });
});
