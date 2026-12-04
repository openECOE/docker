import { test as setup, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { ClienteApi } from '../../fixtures/api';

const ESTADO = path.join(__dirname, '..', '..', '.auth', 'admin.json');

setup('sesión del administrador', async ({ page, baseURL }) => {
  const email = process.env.E2E_ADMIN_EMAIL;
  const password = process.env.E2E_ADMIN_PASSWORD;
  expect(email && password, 'Faltan E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD en e2e/.env').toBeTruthy();

  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Correo electrónico' }).fill(email!);
  await page.getByRole('textbox', { name: 'Contraseña' }).fill(password!);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page).toHaveURL(/\/ecoe$/);
  await expect(page.getByText('Mostrar ECOES Archivadas')).toBeVisible();

  fs.mkdirSync(path.dirname(ESTADO), { recursive: true });
  await page.context().storageState({ path: ESTADO });
});

// Restos de ejecuciones anteriores que fallaron: se archivan al empezar (solo en
// entornos donde se permite escribir; en UAT con «humo» no se toca nada).
setup('limpieza de restos E2E-', async ({ baseURL }) => {
  const host = new URL(baseURL!).hostname;
  const escribir = ['localhost', '127.0.0.1'].includes(host) || process.env.E2E_PERMITIR_ESCRITURA === '1';
  setup.skip(!escribir, 'Sin permiso de escritura: no se limpia nada');
  const api = await ClienteApi.crear(baseURL!, process.env.E2E_ADMIN_EMAIL!, process.env.E2E_ADMIN_PASSWORD!);
  try {
    await api.limpiarRestos();
    const quedan = (await api.listarEcoes()).filter((e) => e.name?.startsWith('E2E-'));
    expect(quedan).toEqual([]);
  } finally {
    await api.cerrar();
  }
});
