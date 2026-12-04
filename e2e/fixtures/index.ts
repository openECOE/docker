import { test as base, expect, ConsoleMessage, Page, Response } from '@playwright/test';
import { ClienteApi } from './api';
import { generarNombre } from './nombre';

export { expect };

/**
 * Lista blanca de mensajes de consola tolerados en TODOS los tests.
 *  - `NotAllowedError: play() failed`: el navegador bloquea el sonido sin interacción
 *    del usuario. Ya existía (cronómetro/eventos) y no es un fallo de la aplicación.
 * Cualquier otra cosa se añade aquí SOLO con motivo documentado. Para un caso puntual
 * (p. ej. el 401 esperado de una contraseña errónea) se usa `permitirConsola` en el test.
 */
export const CONSOLA_PERMITIDA: RegExp[] = [/NotAllowedError: play\(\) failed/];

type Fixtures = {
  /** Cliente de la API con token y limpieza automática de lo que se crea. */
  api: ClienteApi;
  /** `nombre('seccion')` → `E2E-<AAAAMMDD-HHMMSS>-<seccion>-<aleatorio>`. */
  nombre: (seccion: string) => string;
  /** Patrones de consola tolerados solo en este test (los rellena `permitirConsola`). */
  consolaExtra: RegExp[];
  /** Permite, solo en este test, errores de consola que coincidan con el patrón. */
  permitirConsola: (patron: RegExp) => void;
  /** Vigilancia automática de errores de consola y respuestas 5xx (se ejecuta en todos los tests). */
  vigilancia: void;
};

export const test = base.extend<Fixtures>({
  api: async ({ baseURL }, use) => {
    const email = process.env.E2E_ADMIN_EMAIL;
    const password = process.env.E2E_ADMIN_PASSWORD;
    if (!email || !password) throw new Error('Faltan E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD en e2e/.env.');
    const api = await ClienteApi.crear(baseURL!, email, password);
    try {
      await use(api);
    } finally {
      // Limpieza en orden inverso, también si el test ha fallado.
      const errores = await api.limpiar();
      await api.cerrar();
      if (errores.length) throw new Error(`No se pudo limpiar:\n${errores.join('\n')}`);
    }
  },

  nombre: async ({}, use) => {
    await use((seccion: string) => generarNombre(seccion));
  },

  consolaExtra: async ({}, use) => {
    await use([]);
  },

  permitirConsola: async ({ consolaExtra }, use, testInfo) => {
    await use((patron: RegExp) => {
      consolaExtra.push(patron);
      testInfo.annotations.push({ type: 'consola-permitida', description: String(patron) });
    });
  },

  vigilancia: [
    async ({ context, consolaExtra }, use) => {
      const problemas: string[] = [];
      const consola = (m: ConsoleMessage) => {
        if (m.type() !== 'error') return;
        const t = m.text();
        if ([...CONSOLA_PERMITIDA, ...consolaExtra].some((r) => r.test(t))) return;
        problemas.push(`consola: ${t}`);
      };
      const errorPagina = (e: Error) => problemas.push(`excepción: ${e.message}`);
      const respuesta = (r: Response) => {
        if (r.status() >= 500) problemas.push(`HTTP ${r.status()}: ${r.request().method()} ${r.url()}`);
      };
      const enlazar = (p: Page) => p.on('pageerror', errorPagina);
      context.pages().forEach(enlazar);
      context.on('page', enlazar);
      context.on('console', consola);
      context.on('response', respuesta);
      await use();
      context.off('console', consola);
      context.off('response', respuesta);
      expect(problemas, 'Errores de consola o respuestas 5xx durante el test').toEqual([]);
    },
    { auto: true },
  ],
});
