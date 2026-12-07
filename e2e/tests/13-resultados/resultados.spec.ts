import fs from 'fs';
import { test, expect } from '../../fixtures';
import type { ClienteApi } from '../../fixtures/api';
import { crearEcoeCompleta, crearRespuestas, type EcoeCompleta } from '../../fixtures/ecoeCompleta';
import type { Locator, Page } from '@playwright/test';

// Sección 13 · resultados. La ECOE (2 estudiantes y 5 preguntas, máximo 16 puntos) y sus respuestas se crean por la
// API (ver `crearRespuestas`): Ana saca 13 puntos y Beto 2. Los valores esperados salen de esos puntos:
//   acierto = puntos / 16 · nota absoluta = puntos / 16 · 10 · nota relativa = puntos / (mejor puntuación) · 10.

async function conRespuestas(api: ClienteApi, nombre: (s: string) => string): Promise<EcoeCompleta> {
  const c = await crearEcoeCompleta(api, nombre('resultados'));
  await crearRespuestas(api, c);
  await api.publicarEcoe(c.ecoe.id);
  return c;
}

/** Filas con datos de una tabla de la pantalla (`data-testid` de la tabla), como listas de celdas de texto. */
async function filas(page: Page, tabla_id: 'tabla-notas' | 'tabla-notas-area' | 'tabla-items'): Promise<string[][]> {
  const tabla: Locator = page.getByTestId(tabla_id);
  await expect(tabla).toBeVisible();
  const celdas = await tabla.locator('tbody tr').evaluateAll((trs) =>
    trs.map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => (td.textContent ?? '').trim())),
  );
  return celdas.filter((f) => f.some((t) => t !== ''));
}

/** Ordena filas por DNI (columna `i`): la pantalla no garantiza el orden de las filas, y el que importa (posición) va en los datos. */
const porDni = (fs: string[][], i = 2): string[][] => [...fs].sort((a, b) => a[i].localeCompare(b[i]));

// Controles de la pantalla de resultados: informes y datos de la ECOE tienen cada uno su «Generar» y «Descargar».
const generarDatos = (page: Page) => page.getByTestId('resultados-generar-datos');
const descargarDatos = (page: Page) => page.getByTestId('resultados-descargar-datos');

test.describe('resultados · ECOE con respuestas', () => {
  test('generar los datos desde la pantalla, esperar al trabajo y descargar el CSV', async ({ page, api, nombre }) => {
    test.setTimeout(120_000); // el trabajo puede tardar hasta 60 s en esperarse
    const c = await conRespuestas(api, nombre);
    await page.goto(`/ecoe/${c.ecoe.id}/results`);
    await expect(page.getByText('Resultados de los 2 alumnos de esta ECOE')).toBeVisible();

    // Hasta que no se genera, no hay nada que descargar.
    await expect(descargarDatos(page)).toBeDisabled();
    await generarDatos(page).click();
    // El trabajo corre en la API: se espera por condición a que habilite la descarga.
    await expect(descargarDatos(page)).toBeEnabled({ timeout: 60_000 });

    const [descarga] = await Promise.all([page.waitForEvent('download'), descargarDatos(page).click()]);
    expect(descarga.suggestedFilename()).toBe(`csv_ecoe_${c.ecoe.id}.csv`);
    const lineas = fs.readFileSync(await descarga.path(), 'utf8').split('\n').filter((l) => l.trim() !== '');
    const cabecera = lineas[0].replace(/^﻿/, '').split(';').map((x) => x.replace(/"/g, ''));
    expect(cabecera).toEqual([
      'student_id', 'dni', 'name', 'surnames', 'student_planner_order', 'question_id', 'question_schema',
      'question_max_points', 'answer_id', 'answer_schema', 'answer_points', 'area_id', 'area_name', 'area_code',
      'station_id', 'station_order', 'station_name', 'round_id', 'round_code', 'shift_id', 'shift_code',
    ]);
    // Una fila por estudiante y pregunta: 2 estudiantes × 5 preguntas.
    expect(lineas.length - 1).toBe(10);
    expect(lineas.filter((l) => l.includes('"11000001A"')).length).toBe(5);
    expect(lineas.filter((l) => l.includes('"11000002B"')).length).toBe(5);
  });

  test('«Comprobar» lleva a las notas y a los ítems de evaluación', async ({ page, api, nombre }) => {
    const c = await conRespuestas(api, nombre);
    await page.goto(`/ecoe/${c.ecoe.id}/results`);
    await page.getByTestId('resultados-comprobar-notas').click();
    await expect(page).toHaveURL(new RegExp(`/ecoe/${c.ecoe.id}/results/grades$`));
    await expect(page.getByText('Resultados de los 2 alumnos de esta ECOE')).toBeVisible();

    await page.goto(`/ecoe/${c.ecoe.id}/results`);
    await page.getByTestId('resultados-comprobar-items').click();
    await expect(page).toHaveURL(new RegExp(`/ecoe/${c.ecoe.id}/results/evaluation-items$`));
  });

  test('notas por estudiante: aciertos, puntos y notas según lo respondido', async ({ page, api, nombre }) => {
    const c = await conRespuestas(api, nombre);
    await page.goto(`/ecoe/${c.ecoe.id}/results/grades`);
    // Id., apellidos, nombre, DNI, aciertos, puntos, nota absoluta, nota relativa (se reintenta hasta que cargan los datos).
    await expect.poll(async () => porDni((await filas(page, 'tabla-notas')).map((x) => x.slice(1)))).toEqual([
      ['Alonso', 'Ana', '11000001A', '81.25%', '13 / 16', '8.13', '10.00'],
      ['Bravo', 'Beto', '11000002B', '12.50%', '2 / 16', '1.25', '1.54'],
    ]);

    // Y coinciden con lo que calcula la API.
    const r = await api.peticiones.get(`/backend/api/v1/ecoes/${c.ecoe.id}/results`);
    expect(r.ok()).toBe(true);
    const datos = await r.json();
    expect(
      datos.map((d: any) => [d.dni, d.points, d.max_points, d.relative_score, d.pos, d.perc]).sort((a: any, b: any) => a[0].localeCompare(b[0])),
    ).toEqual([
      ['11000001A', 13, 16, 13, 1, 100],
      ['11000002B', 2, 16, 13, 2, 50],
    ]);
  });

  test('notas por área: acierto, orden, mediana y percentil', async ({ page, api, nombre }) => {
    const c = await conRespuestas(api, nombre);
    await page.goto(`/ecoe/${c.ecoe.id}/results/grades`);
    // Apellidos, nombre, id., DNI, total (acierto, orden, mediana, percentil) y área «Anamnesis» (lo mismo).
    await expect.poll(async () => porDni((await filas(page, 'tabla-notas-area')).map((x) => [x[0], x[1], ...x.slice(3)]))).toEqual([
      ['Alonso', 'Ana', '11000001A', '81.25%', '1', '46.88%', '100', '81.25%', '1', '46.88%', '100'],
      ['Bravo', 'Beto', '11000002B', '12.5%', '2', '46.88%', '50', '12.5%', '2', '46.88%', '50'],
    ]);
  });

  test('ítems de evaluación: porcentaje de acierto de cada pregunta', async ({ page, api, nombre }) => {
    const c = await conRespuestas(api, nombre);
    await page.goto(`/ecoe/${c.ecoe.id}/results/evaluation-items`);
    // Estación, id. de pregunta, referencia, descripción y porcentaje: media de lo conseguido por los dos estudiantes.
    await expect.poll(async () => (await filas(page, 'tabla-items')).map((x) => [x[0], x[2], x[3], x[4]])).toEqual([
      ['Estación uno', 'U1', 'Pregunta única', '50 %'], // (3/3 + 0/3) / 2
      ['Estación uno', 'M1', 'Pregunta múltiple', '33.33 %'], // (2/3 + 0/3) / 2
      ['Estación uno', 'G1', 'Pregunta de rango', '60 %'], // (4/5 + 2/5) / 2
      ['Estación uno', 'Q1', 'Pregunta de cuadrícula', '50 %'], // (4/4 + 0/4) / 2
      ['Estación dos', 'X1', 'Pregunta de la otra estación', '0 %'], // sin respuestas
    ]);
  });
});

test.describe('resultados · ECOE sin respuestas', () => {
  test('con estudiantes y sin respuestas: todo a cero, sin errores', async ({ page, api, nombre }) => {
    const c = await crearEcoeCompleta(api, nombre('resultados-vacia'));
    await api.publicarEcoe(c.ecoe.id);

    await page.goto(`/ecoe/${c.ecoe.id}/results/grades`);
    await expect.poll(async () => porDni((await filas(page, 'tabla-notas')).map((x) => x.slice(1, 7)))).toEqual([
      ['Alonso', 'Ana', '11000001A', '0.00%', '0 / 16', '0.00'],
      ['Bravo', 'Beto', '11000002B', '0.00%', '0 / 16', '0.00'],
    ]);

    await page.goto(`/ecoe/${c.ecoe.id}/results/evaluation-items`);
    await expect.poll(async () => (await filas(page, 'tabla-items')).map((x) => x[4])).toEqual(['0 %', '0 %', '0 %', '0 %', '0 %']);
  });

  test('sin estudiantes ni respuestas: las pantallas dicen «No hay datos»', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('resultados-sin-datos'));
    await api.publicarEcoe(ecoe.id);

    await page.goto(`/ecoe/${ecoe.id}/results`);
    await expect(page.getByText('Resultados de los 0 alumnos de esta ECOE')).toBeVisible();
    // Con 0 estudiantes no hay nada que comprobar.
    await expect(page.getByTestId('resultados-comprobar-notas')).toBeDisabled();
    await expect(page.getByTestId('resultados-comprobar-items')).toBeDisabled();

    await page.goto(`/ecoe/${ecoe.id}/results/grades`);
    await expect(page.getByText('Resultados de los 0 alumnos de esta ECOE')).toBeVisible();
    await expect(page.getByText('No hay datos')).toHaveCount(2);

    await page.goto(`/ecoe/${ecoe.id}/results/evaluation-items`);
    await expect(page.getByText('No hay datos')).toBeVisible();
  });

  test('generar los datos sin respuestas termina y deja descargar un CSV solo con la cabecera', async ({ page, api, nombre }) => {
    test.setTimeout(120_000); // el trabajo puede tardar hasta 60 s en esperarse
    const ecoe = await api.crearEcoe(nombre('resultados-sin-datos'));
    await api.publicarEcoe(ecoe.id);
    await page.goto(`/ecoe/${ecoe.id}/results`);
    await generarDatos(page).click();
    await expect(descargarDatos(page)).toBeEnabled({ timeout: 60_000 });

    const [descarga] = await Promise.all([page.waitForEvent('download'), descargarDatos(page).click()]);
    const lineas = fs.readFileSync(await descarga.path(), 'utf8').split('\n').filter((l) => l.trim() !== '');
    expect(lineas.length).toBeLessThanOrEqual(1);
  });
});
