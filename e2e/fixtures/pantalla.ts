import { expect, Locator, Page } from '@playwright/test';

/** Ayudas de pantalla compartidas por las secciones. */

/** Cajón (drawer) abierto: hay varios en el DOM con los mismos textos y solo uno visible. */
export const cajonAbierto = (page: Page): Locator => page.locator('.ant-drawer-open');

/** Tarjeta de una ECOE en la lista de inicio, localizada por su nombre exacto. */
export const tarjetaEcoe = (page: Page, nombre: string): Locator =>
  page.locator('nz-card').filter({ has: page.getByText(nombre, { exact: true }) });

/** Va a la lista de ECOE y espera a que cargue. */
export async function irAInicio(page: Page): Promise<void> {
  await page.goto('/ecoe');
  await expect(page.getByText('Crear nueva ECOE').first()).toBeVisible();
}

/** Abre el cajón «Crear nueva ECOE» y devuelve su campo de nombre. */
export async function abrirCrearEcoe(page: Page): Promise<Locator> {
  // SELECTORES-PENDIENTES: el «+» de «Crear nueva ECOE» no tiene nombre accesible.
  await page.locator('nz-card a:has(.anticon-plus)').click();
  const campo = cajonAbierto(page).getByRole('textbox', { name: 'Nombre de la ECOE' });
  await expect(campo).toBeVisible();
  return campo;
}

/** Pie con la versión: `WebUI <v> (<commit7>) · API <v> (<commit7>)`. */
export function pieVersion(page: Page): Locator {
  return page.getByTitle('Acerca de');
}

export interface VersionPie {
  webui: { version: string; commit: string };
  api: { version: string; commit: string };
}

export async function leerPie(page: Page): Promise<VersionPie> {
  const texto = (await pieVersion(page).innerText()).replace(/\s+/g, ' ');
  const m = texto.match(/WebUI (\S+) \((\w+)\) · API (\S+) \((\w+)\)/);
  if (!m) throw new Error(`El pie no tiene el formato «WebUI … · API …»: «${texto}»`);
  return { webui: { version: m[1], commit: m[2] }, api: { version: m[3], commit: m[4] } };
}

/** Fila de una tabla de configuración (áreas, estaciones…) por su texto. */
export const fila = (page: Page, texto: string | RegExp): Locator =>
  page.getByRole('row').filter({ hasText: texto });

/** Cajón (drawer) abierto, para las pantallas de configuración. */
export { cajonAbierto as cajon };

/** Botón «+» del encabezado de las tablas de configuración (sin nombre accesible). */
export const botonAnadir = (page: Page): Locator => page.locator('th button').first();

/**
 * Confirma el «popconfirm» de borrado de una fila.
 * SELECTORES-PENDIENTES: el icono de papelera es un <a> sin nombre y el popconfirm no tiene rol de diálogo.
 */
export async function borrarFila(page: Page, f: Locator, segundaConfirmacion = false): Promise<void> {
  await f.locator('a:has(.anticon-delete)').click();
  await page.locator('.ant-popover').getByRole('button', { name: 'Aceptar' }).click();
  // Estaciones y bloques piden una segunda confirmación (modal) porque se borran también sus hijos.
  if (segundaConfirmacion) await page.locator('.ant-modal-confirm').getByRole('button', { name: 'Aceptar' }).click();
}

/** Escribe un CSV en el formato de las plantillas de openECOE (`;` y comillas). */
export function csv(filas: string[][]): string {
  return '﻿' + filas.map((f) => f.map((c) => `"${c}"`).join(';')).join('\n') + '\n';
}
