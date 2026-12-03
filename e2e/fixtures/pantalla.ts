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
