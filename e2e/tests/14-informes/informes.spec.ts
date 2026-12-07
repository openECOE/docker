import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import JSZip from 'jszip';
import { test, expect } from '../../fixtures';
import type { ClienteApi } from '../../fixtures/api';
import { crearEcoeCompleta, crearRespuestas, type EcoeCompleta } from '../../fixtures/ecoeCompleta';
import { iniciarSesion } from '../../fixtures/pantalla';
import type { Page } from '@playwright/test';

// Sección 14 · informes. La plantilla se escribe con el editor de la pantalla (Jodit, dentro de un iframe) o se
// importa de un .docx; «Generar» guarda la plantilla, lanza el trabajo y lleva a la pantalla de resultados, donde se
// descarga el ZIP con un PDF por turno y ronda.

const urlInformes = (c: EcoeCompleta) => `/ecoe/${c.ecoe.id}/results/generate-reports`;
const urlResultados = (c: EcoeCompleta) => `/ecoe/${c.ecoe.id}/results`;

async function ecoeConRespuestas(api: ClienteApi, nombre: (s: string) => string): Promise<EcoeCompleta> {
  const c = await crearEcoeCompleta(api, nombre('informes'));
  await crearRespuestas(api, c);
  await api.publicarEcoe(c.ecoe.id);
  return c;
}

/** Plantillas de la ECOE por la API (la pantalla las guarda con `POST /templates`). */
async function plantillas(api: ClienteApi, c: EcoeCompleta): Promise<any[]> {
  return api.listarRecurso('templates', { ecoe: c.ecoe.id });
}

// Controles de la pantalla (ver SELECTORES-PENDIENTES.md para Jodit): el editor está en un iframe.
const editor = (page: Page) => page.getByTestId('informes-editor').frameLocator('iframe').locator('body');
const guardar = (page: Page) => page.getByTestId('informes-guardar');
const generar = (page: Page) => page.getByTestId('informes-generar');
const botonEditor = (page: Page, etiqueta: string) => page.locator(`[aria-label="${etiqueta}"] button`);
const AVISO_IMAGENES = 'Las imágenes de la plantilla deben ir incrustadas (formato data:)';

/** El .docx mínimo que se importa: un párrafo con variables de la plantilla. */
async function docxMinimo(texto: string): Promise<Buffer> {
  const z = new JSZip();
  z.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  z.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  z.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      `<w:body><w:p><w:r><w:t>${texto}</w:t></w:r></w:p></w:body></w:document>`,
  );
  return z.generateAsync({ type: 'nodebuffer' });
}

const descargarInformes = (page: Page) => page.getByTestId('resultados-descargar-informes');

/** Trabajos de generación de informes de la ECOE (`Generación de Notas ECOE = <nombre>`). */
async function trabajosDeInformes(api: ClienteApi, c: EcoeCompleta): Promise<any[]> {
  return (await api.listarRecurso('jobs')).filter((j) => String(j.description).includes(`Generación de Notas ECOE = ${c.ecoe.name}`));
}

/**
 * Espera a que el editor muestre la plantilla ya cargada (no vacío, o con el texto esperado si se conoce).
 * La WebUI carga la plantilla de forma asíncrona: si se pulsa «Generar» antes, la ve vacía, avisa y no hace nada.
 */
async function esperarPlantillaCargada(page: Page, texto?: string | RegExp): Promise<void> {
  if (texto !== undefined) await expect(editor(page)).toContainText(texto);
  else await expect(editor(page)).not.toHaveText(/^\s*$/);
}

/**
 * Lanza «Generar» (con la plantilla ya cargada en el editor) y espera (por condición, hasta 120 s) a que el trabajo termine en la API. La pantalla de resultados
 * habilita «Descargar» sola al terminar el trabajo, sin recargar.
 */
async function generarInformes(page: Page, api: ClienteApi, c: EcoeCompleta, textoPlantilla?: string | RegExp): Promise<void> {
  await esperarPlantillaCargada(page, textoPlantilla);
  await generar(page).click();
  await expect(page).toHaveURL(new RegExp(`/ecoe/${c.ecoe.id}/results$`));
  await expect
    .poll(async () => (await trabajosDeInformes(api, c)).map((j) => [j.complete, j.progress]), { timeout: 120_000 })
    .toEqual([[true, 100]]);
  await expect(descargarInformes(page)).toBeEnabled({ timeout: 30_000 });
}

/** Descarga el ZIP de informes y devuelve sus ficheros (nombre → bytes). */
async function descargarZip(page: Page): Promise<Record<string, Buffer>> {
  const [descarga] = await Promise.all([
    page.waitForEvent('download'),
    descargarInformes(page).click(),
  ]);
  const zip = await JSZip.loadAsync(fs.readFileSync(await descarga.path()));
  const ficheros: Record<string, Buffer> = {};
  for (const nombre of Object.keys(zip.files)) ficheros[nombre] = await zip.files[nombre].async('nodebuffer');
  return ficheros;
}

/** Texto de un PDF con `pdftotext` (poppler); `null` si la herramienta no está instalada. */
function textoPdf(pdf: Buffer): string | null {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-pdf-'));
  try {
    const fichero = path.join(dir, 'informe.pdf');
    fs.writeFileSync(fichero, pdf);
    const r = spawnSync('pdftotext', [fichero, '-'], { encoding: 'utf8' });
    return r.error || r.status !== 0 ? null : r.stdout;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('informes · plantilla', () => {
  test('sin plantilla: la API responde 409 con un mensaje claro y la pantalla muestra el editor vacío', async ({ page, api, nombre }) => {
    const c = await ecoeConRespuestas(api, nombre);
    const r = await api.peticiones.post(`/backend/api/v1/ecoes/${c.ecoe.id}/results/report`);
    expect(r.status()).toBe(409);
    expect((await r.json()).message).toBe('La ECOE no tiene plantilla de informe');

    await page.goto(urlInformes(c));
    await expect(page.getByText(AVISO_IMAGENES)).toBeVisible();
    await expect(page.getByText('Escriba algo...')).toBeVisible();
    await expect(editor(page)).toHaveText('');
    expect(await plantillas(api, c)).toHaveLength(0);
  });

  test('plantilla vacía: «Generar» avisa y no guarda plantilla ni crea ningún trabajo', async ({ page, api, nombre }) => {
    const c = await ecoeConRespuestas(api, nombre);
    await page.goto(urlInformes(c));
    await generar(page).click();
    await expect(page.locator('.ant-message, .ant-notification')).toContainText(/plantilla est[aá] vac[ií]a/i);
    await expect(page).toHaveURL(/\/results\/generate-reports$/);
    expect(await trabajosDeInformes(api, c)).toHaveLength(0);
    expect(await plantillas(api, c)).toHaveLength(0);
  });

  test('escribir una plantilla con variables, insertar una etiqueta, guardarla y recuperarla', async ({ page, api, nombre }) => {
    const c = await ecoeConRespuestas(api, nombre);
    await page.goto(urlInformes(c));
    await editor(page).click();
    await page.keyboard.type('Informe de {{ name }} {{ surnames }}. ');

    // «Insertar etiqueta» abre la lista de variables de la ECOE (por la flecha del botón).
    await page.locator('[aria-label="Insertar etiqueta"] [role=trigger]').click();
    await page.locator('.jodit-popup').getByText('DNI del estudiante', { exact: true }).first().click();
    await expect(editor(page)).toContainText('Informe de {{ name }} {{ surnames }}.');
    await expect(editor(page)).toContainText('{{dni}}');

    await guardar(page).click();
    await expect(page.getByText('Plantilla guardada correctamente')).toBeVisible();
    await expect.poll(async () => (await plantillas(api, c)).length).toBe(1);
    const guardadas = await plantillas(api, c);
    expect(guardadas[0].html).toContain('Informe de {{ name }} {{ surnames }}.');
    expect(guardadas[0].html).toContain('{{dni}}');

    // Al volver a abrir la pantalla, la plantilla guardada está en el editor.
    await page.goto(urlResultados(c));
    await page.goto(urlInformes(c));
    await expect(editor(page)).toContainText('Informe de {{ name }} {{ surnames }}.');
  });

  test('importar un .docx con «Subir docx» lo convierte en plantilla', async ({ page, api, nombre }) => {
    const c = await ecoeConRespuestas(api, nombre);
    await page.goto(urlInformes(c));
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    const [selector] = await Promise.all([page.waitForEvent('filechooser'), botonEditor(page, 'Subir docx').click()]);
    await selector.setFiles({
      name: 'plantilla.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: await docxMinimo('Informe importado de {{ name }} {{ surnames }}'),
    });
    await expect(editor(page)).toContainText('Informe importado de {{ name }} {{ surnames }}');

    await guardar(page).click();
    await expect(page.getByText('Plantilla guardada correctamente')).toBeVisible();
    await expect.poll(async () => (await plantillas(api, c)).length).toBe(1);
    const guardadas = await plantillas(api, c);
    expect(guardadas[0].html).toContain('Informe importado de {{ name }} {{ surnames }}');
  });

  test('el aviso de imágenes incrustadas aparece junto al editor', async ({ page, api, nombre }) => {
    const c = await ecoeConRespuestas(api, nombre);
    await page.goto(urlInformes(c));
    await expect(page.getByText(`${AVISO_IMAGENES}; los recursos externos (URL, ficheros) se bloquean al generar el PDF.`)).toBeVisible();
  });
});

test.describe('informes · generar', () => {
  test('al terminar el trabajo, la pantalla de resultados habilita «Descargar» sin recargar y la barra llega al 100 %', async ({ page, api, nombre }) => {
    test.setTimeout(90_000); // «Descargar» se espera hasta 30 s tras cargar la pantalla
    const c = await ecoeConRespuestas(api, nombre);
    await api.crearRecurso('templates', { ecoe: c.ecoe.id, html: '<html><body><p>{{ name }}</p></body></html>' });
    await page.goto(urlInformes(c));
    await esperarPlantillaCargada(page, '{{ name }}');
    await generar(page).click();
    await expect(descargarInformes(page)).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator('.ant-progress-status-success').first()).toBeVisible();
  });

  test('generar los informes: trabajo, ZIP con un PDF por ronda y el nombre de cada estudiante', async ({ page, api, nombre }) => {
    test.setTimeout(180_000);
    const c = await ecoeConRespuestas(api, nombre);
    await api.crearRecurso('templates', {
      ecoe: c.ecoe.id,
      html: '<html><body><p>Informe de {{ name }} {{ surnames }} (DNI {{ dni }})</p></body></html>',
    });
    await page.goto(urlInformes(c));
    await expect(editor(page)).toContainText('Informe de {{ name }} {{ surnames }}');
    await generarInformes(page, api, c, 'Informe de {{ name }} {{ surnames }}');

    const ficheros = await descargarZip(page);
    // Un PDF por turno/ronda y estudiante: T1 con R1, puestos 1 y 2.
    expect(Object.keys(ficheros).sort()).toEqual(['grades-T1_R1_1.pdf', 'grades-T1_R1_2.pdf']);
    for (const [, pdf] of Object.entries(ficheros)) {
      expect(pdf.length).toBeGreaterThan(1000);
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    }
    const ana = textoPdf(ficheros['grades-T1_R1_1.pdf']);
    const beto = textoPdf(ficheros['grades-T1_R1_2.pdf']);
    if (ana !== null && beto !== null) {
      expect(ana).toContain('Informe de Ana Alonso (DNI 11000001A)');
      expect(beto).toContain('Informe de Beto Bravo (DNI 11000002B)');
    } else {
      test.info().annotations.push({ type: 'aviso', description: 'sin pdftotext: no se comprobó el texto de los PDF' });
    }
  });

  test('otro administrador de la misma organización ve el informe generado', async ({ page, browser, baseURL, api, nombre }) => {
    test.setTimeout(180_000);
    const c = await ecoeConRespuestas(api, nombre);
    await api.crearRecurso('templates', {
      ecoe: c.ecoe.id,
      html: '<html><body><p>Informe de {{ name }} {{ surnames }}</p></body></html>',
    });
    await page.goto(urlInformes(c));
    await generarInformes(page, api, c, 'Informe de {{ name }} {{ surnames }}');

    // Otro administrador (rol `administrator`, misma organización) entra con su propia sesión.
    const email = `e2e-administrador-${Date.now().toString(36)}@e2e.test`;
    const password = 'E2e-' + Math.random().toString(36).slice(2) + 'Aa1';
    await api.crearUsuario(email, password, undefined, ['administrator']);
    const contexto = await browser.newContext({ baseURL, ignoreHTTPSErrors: true, storageState: { cookies: [], origins: [] } });
    try {
      const otra = await contexto.newPage();
      await iniciarSesion(otra, email, password);
      await otra.goto(urlResultados(c));
      await expect(descargarInformes(otra)).toBeEnabled({ timeout: 60_000 });
      const ficheros = await descargarZip(otra);
      expect(Object.keys(ficheros).sort()).toEqual(['grades-T1_R1_1.pdf', 'grades-T1_R1_2.pdf']);
    } finally {
      await contexto.close();
    }
  });
});
