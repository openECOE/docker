import { test, expect } from '../../fixtures';
import type { Page } from '@playwright/test';

// Sección 01 · autenticación. Es la única que prueba el formulario de login,
// así que NO usa la sesión guardada (el proyecto no define storageState).

const email = () => process.env.E2E_ADMIN_EMAIL!;
const password = () => process.env.E2E_ADMIN_PASSWORD!;

const campoCorreo = (page: Page) => page.getByRole('textbox', { name: 'Correo electrónico' });
const campoClave = (page: Page) => page.getByPlaceholder('Contraseña');

async function entrar(page: Page) {
  await page.goto('/login');
  await campoCorreo(page).fill(email());
  await campoClave(page).fill(password());
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page).toHaveURL(/\/ecoe$/);
}

test.describe('autenticación', () => {
  test('login correcto lleva a la lista de ECOE', async ({ page }) => {
    await entrar(page);
    await expect(page.getByText('Mostrar ECOES Archivadas')).toBeVisible();
    await expect(campoCorreo(page)).toHaveCount(0);
  });

  test('contraseña errónea muestra «Login incorrecto» y no entra', async ({ page, permitirConsola }) => {
    // El navegador registra en consola el 401 de la API: es el resultado esperado de este test.
    permitirConsola(/Failed to load resource.*401/);
    await page.goto('/login');
    await campoCorreo(page).fill(email());
    await campoClave(page).fill('contraseña-incorrecta-e2e');
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
    await expect(page.getByText('Login incorrecto')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  });

  test('se puede mostrar y ocultar la contraseña', async ({ page }) => {
    await page.goto('/login');
    const clave = campoClave(page);
    await clave.fill('secreto-e2e');
    await expect(clave).toHaveAttribute('type', 'password');
    // SELECTORES-PENDIENTES: el ojo de la contraseña no tiene nombre accesible.
    const ojo = page.locator('.eye-icon');
    await ojo.click();
    await expect(clave).toHaveAttribute('type', 'text');
    await expect(clave).toHaveValue('secreto-e2e');
    await ojo.click();
    await expect(clave).toHaveAttribute('type', 'password');
  });

  // FIXME(app) — demostrado el 2026-12-03 contra la imagen :uat (WebUI bdba3cb), reproducido en el navegador:
  //  Pasos: login → menú de usuario → «Cerrar sesión».
  //  Esperado: vuelve al login sin errores de consola.
  //  Ocurre: vuelve al login, pero en consola sale «Error no controlado: Error: Uncaught (in promise): TypeError: Illegal
  //  invocation» (traza en polyfills-es2015.*.js, zone.js) o, según el momento, «TypeError: Cannot read properties of null
  //  (reading 'user')» desde `set userData` → `changeUser` (main-es2015.*.js); el servicio de usuario de la WebUI.
  //  El test funcional de cierre de sesión tolera SOLO esos errores; el fixme de abajo los reclama.
  const ERROR_CERRAR_SESION = /Error no controlado.*(Illegal invocation|Cannot read properties of null \(reading 'user'\))/s;

  async function cerrarSesion(page: Page) {
    await entrar(page);
    // SELECTORES-PENDIENTES: el menú de usuario solo es un enlace con el nombre.
    await page.locator('app-usermenu a').click();
    await page.getByText('Cerrar sesión').click();
    await expect(page).toHaveURL(/\/login/);
  }

  test('cerrar sesión vuelve al login y cierra el acceso', async ({ page, permitirConsola }) => {
    permitirConsola(ERROR_CERRAR_SESION);
    await cerrarSesion(page);
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();

    // Ya sin sesión, la lista de ECOE no se puede ver.
    await page.goto('/ecoe');
    await expect(page).toHaveURL(/\/login/);
  });

  test.fixme('cerrar sesión no produce errores de consola', async ({ page }) => {
    // FIXME(app): TypeError («reading 'user'» o «Illegal invocation») al cerrar sesión (WebUI, servicio de usuario).
    await cerrarSesion(page);
  });

  test('una ruta protegida sin sesión vuelve al login', async ({ page }) => {
    await page.goto('/ecoe/1/admin');
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fecoe%2F1%2Fadmin/);
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  });

  test('una ruta inexistente redirige a inicio', async ({ page }) => {
    await entrar(page);
    await page.goto('/esta-ruta-no-existe');
    await expect(page).toHaveURL(/\/ecoe$/);
    await expect(page.getByText('Mostrar ECOES Archivadas')).toBeVisible();
  });
});
