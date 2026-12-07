import fs from 'fs';
import { Page } from '@playwright/test';
import { test, expect } from '../../fixtures';
import { csv, filaEnTabla, tarjetaEcoe, subirFichero } from '../../fixtures/pantalla';

// Sección 02 · panel de control: datos personales, usuarios, organizaciones y cambio de organización.
// Se ejecuta con el superadministrador (sesión guardada), salvo el cambio de contraseña, que usa
// un usuario propio creado por la API (nunca se toca la contraseña del administrador).

const CLAVE = 'Clave-e2e-Inicial-1';
const CLAVE_NUEVA = 'Clave-e2e-Nueva-2';

async function entrarComo(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Correo electrónico' }).fill(email);
  await page.getByPlaceholder('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page).toHaveURL(/\/ecoe$/);
}

test.describe('panel de control · datos personales', () => {
  // Sin la sesión del administrador: la persona entra con su propio usuario.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('cambiar la propia contraseña y entrar con la nueva', async ({ page, api, nombre }) => {
    const email = `${nombre('panel').toLowerCase()}@openecoe.test`;
    const usuario = await api.crearUsuario(email, CLAVE, undefined, ['administrator']);
    // Restaurar la contraseña original al terminar (se ejecuta antes que el borrado del usuario).
    api.registrar('restaurar contraseña', () => api.cambiarPassword(usuario.$uri, CLAVE));

    await entrarComo(page, email, CLAVE);
    await page.goto('/control-panel/personal-data');
    await expect(page.getByText(email)).toBeVisible();
    await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
    const dialogo = page.getByRole('dialog');
    await dialogo.getByRole('textbox', { name: 'Nueva contraseña' }).fill(CLAVE_NUEVA);
    await dialogo.getByRole('textbox', { name: 'Repetir contraseña' }).fill(CLAVE_NUEVA);
    await dialogo.getByRole('button', { name: 'Aceptar' }).click();
    await expect(dialogo).toBeHidden();

    // En la API: la nueva vale y la vieja ya no.
    await expect.poll(() => api.credencialesValidas(email, CLAVE_NUEVA)).toBe(true);
    await expect.poll(() => api.credencialesValidas(email, CLAVE)).toBe(false);

    // Y por pantalla: entrar con la nueva funciona.
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());
    await entrarComo(page, email, CLAVE_NUEVA);
    await expect(page.getByText('Mostrar ECOES Archivadas')).toBeVisible();
  });

  test('las dos contraseñas deben coincidir para poder aceptar', async ({ page, api, nombre }) => {
    const email = `${nombre('panel').toLowerCase()}@openecoe.test`;
    await api.crearUsuario(email, CLAVE, undefined, ['administrator']);
    await entrarComo(page, email, CLAVE);
    await page.goto('/control-panel/personal-data');
    await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
    const dialogo = page.getByRole('dialog');
    await dialogo.getByRole('textbox', { name: 'Nueva contraseña' }).fill(CLAVE_NUEVA);
    await dialogo.getByRole('textbox', { name: 'Repetir contraseña' }).fill('otra-distinta');
    await expect(dialogo.getByRole('button', { name: 'Aceptar' })).toBeDisabled();
    expect(await api.credencialesValidas(email, CLAVE)).toBe(true);
  });
});

test.describe('panel de control · usuarios', () => {
  test('crear un usuario desde la pantalla con un rol', async ({ page, api, nombre }) => {
    const email = `${nombre('panel').toLowerCase()}@openecoe.test`;
    api.limpiarUsuario(email);
    await page.goto('/control-panel/users');
    await page.getByTestId('tabla-anadir').click();
    const d = page.getByRole('dialog');
    await d.getByRole('textbox', { name: 'Correo electrónico' }).fill(email);
    await d.getByRole('textbox', { name: 'Contraseña', exact: true }).fill(CLAVE);
    await d.getByRole('textbox', { name: 'Confirme la contraseña' }).fill(CLAVE);
    await d.getByRole('textbox', { name: 'Nombre' }).fill('Pruebas');
    await d.getByRole('textbox', { name: 'Apellidos' }).fill('Automáticas');
    await d.locator('nz-select').click();
    await page.getByTestId('rol-opcion-evaluator').click();
    await page.keyboard.press('Escape');
    await d.getByRole('button', { name: 'Aceptar' }).click();

    const fila = await filaEnTabla(page, email);
    await expect(fila).toContainText('evaluator');
    // La lista se recarga tras guardar y la fila puede cambiar de página: se vuelve a localizar.
    await expect(await filaEnTabla(page, email)).toContainText('Automáticas');
    await expect.poll(() => api.credencialesValidas(email, CLAVE)).toBe(true);
    const [u] = (await api.listarRecurso('users')).filter((x) => x.email === email);
    await expect.poll(() => api.rolesDe(u.$uri)).toEqual(['evaluator']);
  });

  test('editar los roles de un usuario', async ({ page, api, nombre }) => {
    const email = `${nombre('panel').toLowerCase()}@openecoe.test`;
    const u = await api.crearUsuario(email, CLAVE, undefined, ['evaluator']);
    await page.goto('/control-panel/users');
    const fila = await filaEnTabla(page, email);
    await fila.getByTestId('fila-editar').click();
    const d = page.getByRole('dialog');
    await expect(d.getByText('Editar usuario')).toBeVisible();
    await d.locator('nz-select').click();
    await page.getByTestId('rol-opcion-user').click(); // añade «user»
    await page.getByTestId('rol-opcion-evaluator').click(); // quita «evaluator»
    await page.keyboard.press('Escape');
    await d.getByRole('button', { name: 'Aceptar' }).click();

    // La lista se recarga tras guardar y la fila puede cambiar de página: se vuelve a localizar.
    await expect(await filaEnTabla(page, email)).toContainText('user');
    await expect(await filaEnTabla(page, email)).not.toContainText('evaluator');
    await expect.poll(() => api.rolesDe(u.$uri)).toEqual(['user']);
  });

  test('importar usuarios desde CSV', async ({ page, api, nombre }, testInfo) => {
    const base = nombre('panel').toLowerCase();
    const emails = [`${base}-a@openecoe.test`, `${base}-b@openecoe.test`];
    emails.forEach((e) => api.limpiarUsuario(e));
    const fichero = testInfo.outputPath('usuarios.csv');
    // Cabecera de la plantilla de la pantalla.
    fs.writeFileSync(
      fichero,
      csv([
        ['email', 'password', 'userName', 'userSurname', 'roles'],
        [emails[0], CLAVE, 'Ana', 'Importada', 'evaluator'],
        [emails[1], CLAVE, 'Beto', 'Importado', 'administrator,user'],
      ]),
    );
    await page.goto('/control-panel/users');
    await page.getByRole('button', { name: 'Importar', exact: true }).click();
    await subirFichero(page, page.getByTestId('importar-fichero').locator('input[type=file]'), fichero);

    await expect(await filaEnTabla(page, emails[0])).toContainText('evaluator');
    await expect(await filaEnTabla(page, emails[1])).toContainText('administrator');
    await expect.poll(() => api.credencialesValidas(emails[0], CLAVE)).toBe(true);
    await expect.poll(() => api.credencialesValidas(emails[1], CLAVE)).toBe(true);
  });

  test('borrar un usuario seleccionado', async ({ page, api, nombre }) => {
    const email = `${nombre('panel').toLowerCase()}@openecoe.test`;
    await api.crearUsuario(email, CLAVE);
    await page.goto('/control-panel/users');
    const fila = await filaEnTabla(page, email);
    await fila.getByRole('checkbox').check();
    await page.getByTestId('usuarios-borrar-seleccion').click();
    await expect(page.getByText('Por favor confirme que desea eliminar a los usuarios seleccionados')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Eliminar' }).click();

    await expect(fila).toHaveCount(0);
    await expect.poll(async () => (await api.listarRecurso('users')).some((x) => x.email === email)).toBe(false);
  });
});

test.describe('panel de control · organizaciones', () => {
  // Gestionar organizaciones es cosa del superadministrador: con un administrador de organización
  // `POST /organizations` da 403 y no hay botón «Añadir».
  test.beforeEach(async ({ api }) => {
    test.skip(!(await api.esSuperadmin()), 'solo el superadministrador gestiona organizaciones');
  });

  test('crear una organización (superadministrador)', async ({ page, api, nombre }) => {
    const n = nombre('panel');
    await page.goto('/control-panel/organizations');
    await page.getByRole('button', { name: 'Añadir', exact: true }).click();
    const d = page.getByRole('dialog');
    await d.getByRole('textbox', { name: 'Nombre' }).fill(n);
    await d.getByRole('button', { name: 'Aceptar' }).click();

    await expect(page.getByRole('row').filter({ hasText: n })).toBeVisible();
    await expect.poll(async () => (await api.listarRecurso('organizations')).some((o) => o.name === n)).toBe(true);
    const [org] = (await api.listarRecurso('organizations')).filter((o) => o.name === n);
    api.limpiarOrganizacion(org.$uri);
  });

  test('borrar una organización escribiendo su nombre para confirmar', async ({ page, api, nombre }) => {
    const org = await api.crearOrganizacion(nombre('panel'));
    await page.goto('/control-panel/organizations');
    const fila = page.getByRole('row').filter({ hasText: org.name });
    await fila.getByTestId('fila-borrar').click();
    // El popconfirm es un overlay sin `data-testid`: se usa rol y texto.
    await page.getByRole('button', { name: 'Aceptar' }).click();
    // El modal exige escribir el nombre de la organización; hasta entonces no se puede eliminar.
    const modal = page.getByRole('dialog');
    await expect(modal).toContainText('escriba el nombre de la organización');
    await modal.getByRole('textbox').fill(org.name);
    await modal.getByRole('button', { name: 'Eliminar' }).click();

    await expect(fila).toHaveCount(0);
    await expect.poll(async () => (await api.listarRecurso('organizations')).some((o) => o.name === org.name)).toBe(false);
  });

  test('cambiar de organización muestra sus ECOE', async ({ page, api, nombre }) => {
    // Cambiar de organización se guarda en el servidor: se devuelve al usuario a la suya al terminar.
    api.restaurarOrganizacionAlTerminar(await api.organizacionActual());
    // La organización auxiliar se reutiliza: la API no permite borrarla una vez que ha tenido ECOE.
    const org = await api.organizacionAuxiliar();
    const propia = await api.crearEcoe(nombre('panel'));
    const ajena = await api.crearEcoeEn(org.$uri, nombre('panel'));

    await page.goto('/ecoe');
    await expect(tarjetaEcoe(page, propia.name)).toBeVisible();
    await expect(tarjetaEcoe(page, ajena.name)).toHaveCount(0);

    await page.getByTestId('cambiar-organizacion').click();
    await page.locator('.ant-dropdown').getByText(org.name, { exact: true }).click();

    await expect(tarjetaEcoe(page, ajena.name)).toBeVisible();
    await expect(tarjetaEcoe(page, propia.name)).toHaveCount(0);
    await expect(page.getByTestId('cambiar-organizacion')).toContainText(org.name);
  });
});
