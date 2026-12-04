import { test as setup, expect } from '@playwright/test';
import crypto from 'crypto';
import fs from 'fs';
import { ClienteApi } from '../../fixtures/api';
import { CREDENCIALES, DIR_AUTH as DIR, EVALUADORES } from '../../fixtures/evaluadores';

// Crea dos evaluadores (uno sin rol y otro con rol `evaluator`) y guarda su sesión (`storageState`) y sus
// credenciales en `.auth/` (ignorado por git). Los borra el proyecto de limpieza `evaluadores.teardown.ts`.


setup('sesiones de los evaluadores', async ({ browser, baseURL }) => {
  const api = await ClienteApi.crear(baseURL!, process.env.E2E_ADMIN_EMAIL!, process.env.E2E_ADMIN_PASSWORD!);
  fs.mkdirSync(DIR, { recursive: true });
  const credenciales: Record<string, { email: string; password: string; uri: string }> = {};
  try {
    const org = await api.organizacionActual();
    for (const [clave, ev] of Object.entries(EVALUADORES)) {
      // Resto de una ejecución anterior que no llegó a limpiar.
      for (const u of await api.listarRecurso('users')) if (u.email === ev.email) await api.borrarRecurso(u.$uri);
      const password = 'E2e-' + crypto.randomBytes(12).toString('hex');
      const u = await api.crearRecurso('users', {
        email: ev.email,
        password,
        name: 'Evaluador',
        surname: clave === 'sinRol' ? 'SinRol' : 'ConRol',
        organization: { $ref: org },
      });
      if (clave === 'conRol') await api.crearRecurso('roles', { name: 'evaluator', user: Number(String(u.$uri).split('/').pop()) });
      credenciales[clave] = { email: ev.email, password, uri: u.$uri };

      const contexto = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
      const page = await contexto.newPage();
      await page.goto('/login');
      await page.getByRole('textbox', { name: 'Correo electrónico' }).fill(ev.email);
      await page.getByRole('textbox', { name: 'Contraseña' }).fill(password);
      await page.getByRole('button', { name: 'Iniciar sesión' }).click();
      await expect(page).not.toHaveURL(/\/login/);
      await contexto.storageState({ path: ev.estado });
      await contexto.close();
    }
    fs.writeFileSync(CREDENCIALES, JSON.stringify(credenciales), { mode: 0o600 });
  } finally {
    await api.cerrar();
  }
});
