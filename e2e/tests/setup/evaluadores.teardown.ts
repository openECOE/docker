import { test as teardown } from '@playwright/test';
import fs from 'fs';
import { ClienteApi } from '../../fixtures/api';
import { CREDENCIALES } from '../../fixtures/evaluadores';

// Borra los evaluadores creados por `evaluadores.setup.ts`.
teardown('borrar los evaluadores', async ({ baseURL }) => {
  if (!fs.existsSync(CREDENCIALES)) return;
  const api = await ClienteApi.crear(baseURL!, process.env.E2E_ADMIN_EMAIL!, process.env.E2E_ADMIN_PASSWORD!);
  try {
    const cred: Record<string, { uri: string }> = JSON.parse(fs.readFileSync(CREDENCIALES, 'utf8'));
    for (const c of Object.values(cred)) await api.borrarRecurso(c.uri);
    fs.rmSync(CREDENCIALES);
  } finally {
    await api.cerrar();
  }
});
