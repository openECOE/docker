import { test, expect } from '../../fixtures';
import type { Page } from '@playwright/test';
import { filaEnTabla } from '../../fixtures/pantalla';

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
    const ojo = page.getByTestId('login-ver-contrasena');
    await ojo.click();
    await expect(clave).toHaveAttribute('type', 'text');
    await expect(clave).toHaveValue('secreto-e2e');
    await ojo.click();
    await expect(clave).toHaveAttribute('type', 'password');
  });

  /**
   * Entra, visita en la propia aplicación (sin recargar) los Ajustes y Usuarios, y cierra sesión.
   * Sin recargar, las suscripciones de esas pantallas siguen vivas al cerrar sesión: es el caso que falló
   * en la WebUI (`userDataChange` emitía `null` y varios suscriptores no lo toleraban).
   */
  async function cerrarSesion(page: Page, visitandoAntes: boolean) {
    await entrar(page);
    if (visitandoAntes) {
      await page.getByTestId('menu-usuario').click();
      await page.getByTestId('menu-usuario-ajustes').click();
      await expect(page).toHaveURL(/\/control-panel\/personal-data$/);
      await page.getByText('Usuarios', { exact: true }).first().click();
      await expect(page).toHaveURL(/\/control-panel\/users$/);
      // Espera a que la pantalla termine de cargar: si se abre el menú de usuario antes, se cierra solo al llegar los datos.
      await expect(await filaEnTabla(page, email())).toBeVisible();
      await page.waitForLoadState('networkidle');
    }
    await page.getByTestId('menu-usuario').click();
    await page.getByTestId('menu-usuario-cerrar-sesion').click();
    await expect(page).toHaveURL(/\/login/);
  }

  test('cerrar sesión vuelve al login y cierra el acceso', async ({ page }) => {
    await cerrarSesion(page, false);
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();

    // Ya sin sesión, la lista de ECOE no se puede ver.
    await page.goto('/ecoe');
    await expect(page).toHaveURL(/\/login/);
  });

  test('cerrar sesión tras visitar Usuarios y el panel de control no produce errores de consola', async ({ page }) => {
    // La vigilancia de consola (fixture automática) falla el test si hay algún error.
    await cerrarSesion(page, true);
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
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
