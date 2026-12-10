import { defineConfig } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.join(__dirname, '.env'), quiet: true });

const baseURL = process.env.E2E_BASE_URL;
if (!baseURL) {
  throw new Error('Falta E2E_BASE_URL. Copia e2e/.env.example a e2e/.env y rellénalo.');
}

/** Sesión del administrador, creada por el proyecto `setup`. */
export const ESTADO_ADMIN = path.join(__dirname, '.auth', 'admin.json');

// ---------------------------------------------------------------------------
// Protección para UAT: fuera de localhost solo se permite el proyecto `humo`,
// salvo que se pida expresamente con E2E_PERMITIR_ESCRITURA=1.
// Se comprueba una sola vez (el proceso principal); los workers heredan la marca.
// ---------------------------------------------------------------------------
const esLocal = ['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname);
const escrituraPermitida = process.env.E2E_PERMITIR_ESCRITURA === '1';

if (!esLocal && !escrituraPermitida && !process.env.E2E_COMPROBADO) {
  const argv = process.argv;
  const elegidos: string[] = [];
  argv.forEach((arg, i) => {
    if (arg.startsWith('--project=')) elegidos.push(arg.slice('--project='.length));
    else if (arg === '--project' || arg === '-p') elegidos.push(argv[i + 1] ?? '');
  });
  if (elegidos.length === 0 || elegidos.some((p) => p !== 'humo')) {
    throw new Error(
      `E2E_BASE_URL (${baseURL}) no es localhost ni 127.0.0.1: solo se permite el proyecto «humo» ` +
        `(npm run e2e:humo). El resto de secciones crean datos; para lanzarlas aquí hay que ` +
        `poner E2E_PERMITIR_ESCRITURA=1 de forma explícita.`,
    );
  }
}
process.env.E2E_COMPROBADO = '1';

const conSesion = { storageState: ESTADO_ADMIN };

export default defineConfig({
  testDir: './tests',
  outputDir: 'test-results',
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL,
    ignoreHTTPSErrors: true,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Guarda la sesión del administrador; de él dependen las secciones que la necesitan.
    { name: 'setup', testDir: './tests/setup', testMatch: /^(?!.*evaluadores).*\.setup\.ts$/ },
    // Sesiones de dos evaluadores (sin rol y con rol `evaluator`); su teardown los borra al terminar.
    {
      name: 'setup-evaluadores',
      testDir: './tests/setup',
      testMatch: /evaluadores\.setup\.ts$/,
      teardown: 'teardown-evaluadores',
    },
    { name: 'teardown-evaluadores', testDir: './tests/setup', testMatch: /evaluadores\.teardown\.ts$/ },

    // --- Fase 1 ---
    { name: 'humo', testDir: './tests/00-humo', dependencies: ['setup'], use: conSesion },
    // La autenticación prueba el formulario de login: NO usa la sesión guardada.
    { name: 'autenticacion', testDir: './tests/01-autenticacion' },
    { name: 'ecoe-ciclo-de-vida', testDir: './tests/03-ecoe-ciclo-de-vida', dependencies: ['setup', 'setup-evaluadores'], use: conSesion },
    { name: 'version-y-cache', testDir: './tests/16-version-y-cache', dependencies: ['setup'], use: conSesion },

    // --- Pendientes (spec f17-pruebas-pantalla), por orden de la tabla ---
    { name: 'panel-de-control', testDir: './tests/02-panel-de-control', dependencies: ['setup'], use: conSesion },
    { name: 'areas', testDir: './tests/04-areas', dependencies: ['setup'], use: conSesion },
    { name: 'estaciones', testDir: './tests/05-estaciones', dependencies: ['setup'], use: conSesion },
    { name: 'preguntas', testDir: './tests/06-preguntas', dependencies: ['setup'], use: conSesion },
    { name: 'cronograma', testDir: './tests/07-cronograma', dependencies: ['setup'], use: conSesion },
    { name: 'estudiantes', testDir: './tests/08-estudiantes', dependencies: ['setup'], use: conSesion },
    { name: 'planificador', testDir: './tests/09-planificador', dependencies: ['setup'], use: conSesion },
    { name: 'evaluadores', testDir: './tests/10-evaluadores', dependencies: ['setup'], use: conSesion },
    { name: 'cronometro', testDir: './tests/11-cronometro', dependencies: ['setup'], use: conSesion },
    { name: 'evaluacion', testDir: './tests/12-evaluacion', dependencies: ['setup', 'setup-evaluadores'], use: conSesion },
    { name: 'resultados', testDir: './tests/13-resultados', dependencies: ['setup'], use: conSesion },
    { name: 'informes', testDir: './tests/14-informes', dependencies: ['setup'], use: conSesion },
    { name: 'permisos', testDir: './tests/15-permisos', dependencies: ['setup', 'setup-evaluadores'], use: conSesion },
    { name: 'recorrido-completo', testDir: './tests/99-recorrido-completo', dependencies: ['setup'], use: conSesion },
  ],
});
