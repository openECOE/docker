import fs from 'fs';
import { test, expect } from '../../fixtures';
import type { ClienteApi, Ecoe } from '../../fixtures/api';
import { borrarFila, csv, fila, subirFichero } from '../../fixtures/pantalla';
import type { Page } from '@playwright/test';

// Sección 10 · evaluadores. Un evaluador es un usuario de la organización con permiso `evaluate` sobre estaciones.
// Los usuarios se crean por la API (y se borran al terminar); la ECOE y sus estaciones, también.

const modal = (page: Page) => page.locator('.ant-modal');
const PASSWORD = 'E2e-Clave-largaa-1';

/** Correo único por test (los usuarios son globales de la organización). */
const correo = (nombre: (s: string) => string, quien: string) => `${nombre('ev').toLowerCase()}-${quien}@e2e.test`;

async function ecoeConEstaciones(api: ClienteApi, nombre: (s: string) => string, n = 3) {
  const ecoe: Ecoe = await api.crearEcoe(nombre('evaluadores'));
  const estaciones = [];
  for (let i = 1; i <= n; i++) estaciones.push(await api.crearEstacion(ecoe, `Estación ${i}`, i));
  const id = (e: any) => Number(String(e.$uri).split('/').pop());
  return { ecoe, estaciones, ids: estaciones.map(id) };
}

/** Elige opciones en un selector del modal: `evaluador-correo` (0) o `evaluador-estaciones` (1). */
async function elegir(page: Page, indiceSelect: number, textos: string[], multiple = false): Promise<void> {
  await page.getByTestId(indiceSelect === 0 ? 'evaluador-correo' : 'evaluador-estaciones').click();
  for (const t of textos) {
    // El selector de correos lista a todos los usuarios de la organización con scroll virtual: la opción solo
    // se pinta si está a la vista, así que se filtra escribiendo en su buscador.
    if (indiceSelect === 0) await page.keyboard.type(t);
    await page.getByTestId(`evaluador-opcion-${t}`).click();
  }
  // En el selector múltiple el desplegable sigue abierto; en el simple se cierra solo (y un Escape cerraría el modal).
  if (multiple) await page.keyboard.press('Escape');
}

test.describe('evaluadores', () => {
  test('asignar un evaluador a dos estaciones desde la pantalla: permisos en la API', async ({ page, api, nombre }) => {
    const { ecoe, ids } = await ecoeConEstaciones(api, nombre);
    const email = correo(nombre, 'a');
    const usuario = await api.crearUsuario(email, PASSWORD);
    await page.goto(`/ecoe/${ecoe.id}/admin/evaluators`);

    await page.getByTestId('tabla-anadir').click();
    await elegir(page, 0, [email]);
    await elegir(page, 1, ['Estación 1', 'Estación 3'], true);
    await modal(page).getByRole('button', { name: 'Aceptar' }).click();

    const f = fila(page, email);
    await expect(f).toContainText('Estación 1');
    await expect(f).toContainText('Estación 3');
    await expect(f).not.toContainText('Estación 2');
    await expect.poll(() => api.estacionesEvaluables(usuario.$uri)).toEqual([ids[0], ids[2]]);
  });

  test('editar un evaluador: quitar una estación y añadir otra', async ({ page, api, nombre }) => {
    const { ecoe, ids } = await ecoeConEstaciones(api, nombre);
    const email = correo(nombre, 'b');
    const usuario = await api.crearUsuario(email, PASSWORD);
    await api.asignarEvaluador(usuario.$uri, ids[0]);
    await api.asignarEvaluador(usuario.$uri, ids[1]);
    await page.goto(`/ecoe/${ecoe.id}/admin/evaluators`);
    await expect(fila(page, email)).toContainText('Estación 1');

    await fila(page, email).getByTestId('fila-editar').click();
    // Selector múltiple de estaciones: se quita la 1 (clic en su opción marcada) y se añade la 3.
    await page.getByTestId('evaluador-estaciones').click();
    await page.getByTestId('evaluador-opcion-Estación 1').click();
    await page.getByTestId('evaluador-opcion-Estación 3').click();
    await page.keyboard.press('Escape');
    await modal(page).getByRole('button', { name: 'Aceptar' }).click();

    await expect(fila(page, email)).toContainText('Estación 3');
    await expect(fila(page, email)).not.toContainText('Estación 1');
    await expect.poll(() => api.estacionesEvaluables(usuario.$uri)).toEqual([ids[1], ids[2]]);
  });

  test('quitar la asignación de un evaluador (borrar la fila) deja sus permisos sin estaciones de la ECOE', async ({
    page,
    api,
    nombre,
  }) => {
    const { ecoe, ids } = await ecoeConEstaciones(api, nombre, 2);
    const email = correo(nombre, 'c');
    const otro = correo(nombre, 'd');
    const usuario = await api.crearUsuario(email, PASSWORD);
    const usuario2 = await api.crearUsuario(otro, PASSWORD);
    await api.asignarEvaluador(usuario.$uri, ids[0]);
    await api.asignarEvaluador(usuario.$uri, ids[1]);
    await api.asignarEvaluador(usuario2.$uri, ids[0]);
    await page.goto(`/ecoe/${ecoe.id}/admin/evaluators`);

    await borrarFila(page, fila(page, email));

    await expect(fila(page, email)).toHaveCount(0);
    await expect(fila(page, otro)).toBeVisible();
    await expect.poll(() => api.estacionesEvaluables(usuario.$uri)).toEqual([]);
    // El otro evaluador conserva su estación, y el usuario sigue existiendo (solo pierde la asignación).
    expect(await api.estacionesEvaluables(usuario2.$uri)).toEqual([ids[0]]);
    expect((await api.listarRecurso('users')).some((u) => u.email === email)).toBe(true);
  });

  /** Importa un CSV `email;station` desde el modal «Importar» (las estaciones se indican por nombre). */
  async function importar(page: Page, fichero: string): Promise<void> {
    await page.getByRole('button', { name: 'Importar', exact: true }).click();
    await subirFichero(page, page.getByTestId('importar-fichero').locator('input[type=file]'), fichero);
  }

  test('importar evaluadores desde CSV con el formato de la plantilla: asigna sus estaciones', async ({
    page,
    api,
    nombre,
  }, testInfo) => {
    const { ecoe, ids } = await ecoeConEstaciones(api, nombre, 2);
    const email = correo(nombre, 'e');
    const usuario = await api.crearUsuario(email, PASSWORD);
    await page.goto(`/ecoe/${ecoe.id}/admin/evaluators`);

    // Plantilla de la pantalla: "email";"station".
    await page.getByRole('button', { name: 'Importar', exact: true }).click();
    const [descarga] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Descargar plantilla' }).click(),
    ]);
    const plantilla = testInfo.outputPath('plantilla.csv');
    await descarga.saveAs(plantilla);
    expect(fs.readFileSync(plantilla, 'utf8').split('\n')[0].replace('\ufeff', '').trim()).toBe('"email";"station"');
    await page.getByRole('button', { name: 'Cerrar' }).click();

    // Un mismo correo en dos filas = un evaluador con dos estaciones.
    const fichero = testInfo.outputPath('evaluadores.csv');
    fs.writeFileSync(fichero, csv([['email', 'station'], [email, 'Estación 1'], [email, 'Estación 2']]));
    await importar(page, fichero);

    await expect(fila(page, email)).toContainText('Estación 1');
    await expect(fila(page, email)).toContainText('Estación 2');
    await expect.poll(() => api.estacionesEvaluables(usuario.$uri)).toEqual(ids);
  });

  test('importar con un correo inexistente muestra el error de esa fila', async ({ page, api, nombre }, testInfo) => {
    const { ecoe } = await ecoeConEstaciones(api, nombre, 2);
    await page.goto(`/ecoe/${ecoe.id}/admin/evaluators`);
    const fichero = testInfo.outputPath('evaluadores.csv');
    fs.writeFileSync(fichero, csv([['email', 'station'], ['no-existe@e2e.test', 'Estación 1']]));

    await importar(page, fichero);

    const errores = page.getByTestId('importar-errores');
    await expect(errores).toContainText('no-existe@e2e.test');
    await expect(errores).toContainText('no encontrado');
    await expect(fila(page, 'no-existe@e2e.test')).toHaveCount(0);
    expect((await api.listarRecurso('users')).some((u) => u.email === 'no-existe@e2e.test')).toBe(false);
  });

  // Importación todo o nada: con una fila errónea no se crea ningún permiso, se muestra el error de la fila y la
  // consola queda limpia (la vigilancia automática de la página falla el test si hubiera errores).
  test('importar con filas válidas y una errónea no crea ningún permiso y muestra el error', async ({ page, api, nombre }, testInfo) => {
    const { ecoe } = await ecoeConEstaciones(api, nombre, 2);
    const email = correo(nombre, 'f');
    const usuario = await api.crearUsuario(email, PASSWORD);
    await page.goto(`/ecoe/${ecoe.id}/admin/evaluators`);
    const fichero = testInfo.outputPath('evaluadores.csv');
    fs.writeFileSync(
      fichero,
      csv([['email', 'station'], [email, 'Estación 1'], [email, 'Estación 2'], ['no-existe@e2e.test', 'Estación 1']]),
    );
    await importar(page, fichero);

    const errores = page.getByTestId('importar-errores');
    await expect(errores).toContainText('no-existe@e2e.test');
    await expect(errores).toContainText('no encontrado');
    await expect(fila(page, email)).toHaveCount(0);
    await expect(fila(page, 'no-existe@e2e.test')).toHaveCount(0);
    expect(await api.estacionesEvaluables(usuario.$uri)).toEqual([]);
    expect((await api.listarRecurso('permissions', { user: Number(String(usuario.$uri).split('/').pop()) })).length).toBe(0);
  });
});
