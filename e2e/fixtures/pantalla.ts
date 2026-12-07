import { expect, Locator, Page } from '@playwright/test';

/** Ayudas de pantalla compartidas por las secciones. */

/** Cajón (drawer) abierto: hay varios en el DOM con los mismos textos y solo uno visible. */
export const cajonAbierto = (page: Page): Locator => page.locator('.ant-drawer-open');

/** Tarjeta de una ECOE en la lista de inicio, localizada por su nombre exacto. */
export const tarjetaEcoe = (page: Page, nombre: string): Locator =>
  page.locator(`[data-testid="ecoe-tarjeta"][data-ecoe-nombre=${JSON.stringify(nombre)}]`);

/** Cajón de crear ECOE (el `data-testid` está en el formulario de dentro). */
export const cajonCrearEcoe = (page: Page): Locator => page.getByTestId('ecoe-cajon-crear');

/** Va a la lista de ECOE y espera a que cargue. */
export async function irAInicio(page: Page): Promise<void> {
  await page.goto('/ecoe');
  await expect(page.getByText('Crear nueva ECOE').first()).toBeVisible();
}

/** Abre el cajón «Crear nueva ECOE» y devuelve su campo de nombre. */
export async function abrirCrearEcoe(page: Page): Promise<Locator> {
  await page.getByTestId('ecoe-crear').click();
  const campo = cajonCrearEcoe(page).getByRole('textbox', { name: 'Nombre de la ECOE' });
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

/** Botón «+» del encabezado de las tablas de configuración. */
export const botonAnadir = (page: Page): Locator => page.getByTestId('tabla-anadir');

/**
 * Confirma el «popconfirm» de borrado de una fila (es un overlay sin `data-testid`: se usa rol y texto).
 */
export async function borrarFila(page: Page, f: Locator, segundaConfirmacion = false): Promise<void> {
  await f.getByTestId('fila-borrar').click();
  await page.getByRole('button', { name: 'Aceptar' }).click();
  // Estaciones y bloques piden una segunda confirmación (modal) porque se borran también sus hijos.
  if (segundaConfirmacion) await page.getByRole('dialog').getByRole('button', { name: 'Aceptar' }).click();
}

/** Escribe un CSV en el formato de las plantillas de openECOE (`;` y comillas). */
export function csv(filas: string[][]): string {
  return '﻿' + filas.map((f) => f.map((c) => `"${c}"`).join(';')).join('\n') + '\n';
}

/** Inicia sesión desde el formulario de acceso (en una página sin sesión). */
export async function iniciarSesion(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Correo electrónico' }).fill(email);
  await page.getByRole('textbox', { name: 'Contraseña' }).fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/**
 * Fila de una tabla de ant-design paginada que contiene un texto (p. ej. el correo de un usuario recién creado).
 * La tabla de usuarios muestra 20 por página y, en un entorno con datos, el elemento nuevo puede no estar en la primera:
 * se recorren las páginas con «Página siguiente», volviendo a empezar por la primera hasta agotar el tiempo
 * (la lista puede tardar en refrescarse tras crear el elemento). Devuelve el localizador de la fila, válido mientras
 * la pantalla siga en esa página. Falla con un mensaje claro si no la encuentra en ninguna página.
 */
export async function filaEnTabla(page: Page, texto: string | RegExp, timeout = 30_000): Promise<Locator> {
  const fila = page.getByRole('row').filter({ hasText: texto });
  const activa = page.locator('.ant-pagination-item-active').first();
  const siguiente = page.locator('li.ant-pagination-next').first();
  const primera = page.locator('li.ant-pagination-item-1').first();
  const limite = Date.now() + timeout;
  let paginasRecorridas = 0;

  while (Date.now() < limite) {
    paginasRecorridas = 1;
    // Siempre se empieza por la primera página (sin paginador, la tabla es una sola página).
    if ((await primera.count()) > 0 && !(await primera.getAttribute('class'))?.includes('ant-pagination-item-active')) {
      await primera.click();
      await expect(primera).toHaveClass(/ant-pagination-item-active/);
    }
    for (;;) {
      if ((await fila.count()) > 0) return fila;
      if ((await siguiente.count()) === 0 || (await siguiente.getAttribute('aria-disabled')) === 'true') break;
      const antes = await activa.getAttribute('title');
      await siguiente.click();
      await expect(activa).not.toHaveAttribute('title', antes ?? '');
      paginasRecorridas++;
      if (Date.now() > limite) break;
    }
    await page.waitForTimeout(500);
  }
  throw new Error(`No se encontró ninguna fila con «${String(texto)}» en la tabla (se recorrieron ${paginasRecorridas} página(s)).`);
}

/** Tamaño de página que declara el paginador de ant-design («20 / página»); `null` si no hay paginador. */
export async function tamanoDePagina(page: Page): Promise<number | null> {
  const selector = page.locator('.ant-pagination-options-size-changer').first();
  if ((await selector.count()) === 0) return null;
  const m = (await selector.innerText()).match(/(\d+)\s*\/\s*p[aá]gina/i);
  return m ? Number(m[1]) : null;
}
