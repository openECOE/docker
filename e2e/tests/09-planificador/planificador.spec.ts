import fs from 'fs';
import ExcelJS from 'exceljs';
import { test, expect } from '../../fixtures';
import { subirFichero } from '../../fixtures/pantalla';
import type { ClienteApi, Ecoe } from '../../fixtures/api';
import type { Page } from '@playwright/test';

// Sección 09 · planificador (turnos, rondas, autoasignación, selector de estudiantes, Excel).
// La capacidad de un planificador (ronda × turno) es el número de estaciones de la ECOE.

const modal = (page: Page) => page.locator('.ant-modal');
/** Aviso fijo de la tabla «Quedan N estudiantes sin asignar» (el mismo texto sale también como mensaje emergente). */
const avisoSinAsignar = (page: Page, n: number) => page.getByTestId('planificador-sin-asignar').filter({ hasText: `Quedan ${n} estudiantes sin asignar` });
const celdaPlanificador = (page: Page) => page.getByTestId(/^planificador-celda-/);

interface Datos {
  estaciones: number;
  rondas: number;
  turnos: number;
  estudiantes: Array<{ name: string; surnames: string; dni: string | null }>;
}

/** ECOE con estaciones (capacidad), rondas `R1…`, turnos `T1…` y estudiantes. No crea los planificadores. */
async function preparar(api: ClienteApi, ecoe: Ecoe, d: Datos) {
  for (let i = 1; i <= d.estaciones; i++) await api.crearEstacion(ecoe, `Estación ${i}`, i);
  const rondas = [];
  for (let i = 1; i <= d.rondas; i++) rondas.push(await api.crearRonda(ecoe, `R${i}`, `Ronda ${i}`));
  const turnos = [];
  for (let i = 1; i <= d.turnos; i++) {
    turnos.push(await api.crearTurno(ecoe, `T${i}`, new Date(2031, 4, 10, 8 + i, 0, 0)));
  }
  const estudiantes = await api.crearEstudiantes(ecoe, d.estudiantes);
  return { rondas, turnos, estudiantes };
}

/** Estudiantes con apellido y DNI únicos, de longitud fija y en un orden de creación revuelto (sin empates ni dudas de colación). */
function generarEstudiantes(n: number) {
  const revuelto = (i: number, a: number, m: number) => (i * a) % m;
  const ancho = String(n * 2).length + 1;
  const pad = (v: number) => String(v).padStart(ancho, '0');
  // 7 y 11 son primos con n·2+1… se usa un módulo primo mayor que n para que sea una permutación.
  const primo = [101, 131, 211, 251, 307].find((p) => p > n)!;
  return Array.from({ length: n }, (_, i) => ({
    name: `Nombre${pad(i)}`,
    surnames: `Apellido${pad(revuelto(i + 1, 7, primo))}`,
    dni: `${pad(revuelto(i + 1, 11, primo))}X`,
  }));
}

interface Asignacion {
  dni: string;
  surnames: string;
  planner: string | null;
  orden: number | null;
}

async function asignaciones(api: ClienteApi, ecoe: Ecoe): Promise<Asignacion[]> {
  return (await api.listarRecurso('students', { ecoe: ecoe.id })).map((e: any) => ({
    dni: e.dni,
    surnames: e.surnames,
    planner: e.planner?.$ref ?? null,
    orden: e.planner_order ?? null,
  }));
}

/**
 * Comprueba que la asignación sigue el orden `esperado` (lista de estudiantes en el orden del criterio):
 *  - cada planificador contiene un tramo contiguo de la lista, ordenado por `planner_order` 1…n;
 *  - ningún planificador pasa de `capacidad`;
 *  - concatenando los tramos por planificador se obtiene la lista completa (el orden en conjunto).
 */
function comprobarOrden(asig: Asignacion[], esperado: Asignacion[], capacidad: number): void {
  const posicion = new Map(esperado.map((e, i) => [e.dni, i]));
  const porPlanner = new Map<string, Asignacion[]>();
  for (const a of asig) {
    expect(a.planner, `${a.dni} sin planificador`).not.toBeNull();
    porPlanner.set(a.planner!, [...(porPlanner.get(a.planner!) ?? []), a]);
  }
  const tramos = [...porPlanner.values()]
    .map((g) => g.sort((x, y) => x.orden! - y.orden!))
    .sort((g1, g2) => posicion.get(g1[0].dni)! - posicion.get(g2[0].dni)!);
  for (const g of tramos) {
    expect(g.length).toBeLessThanOrEqual(capacidad);
    expect(g.map((x) => x.orden)).toEqual(g.map((_, i) => i + 1));
  }
  expect(tramos.flat().map((x) => x.dni)).toEqual(esperado.map((x) => x.dni));
}

async function autoasignar(page: Page, opcion: string): Promise<void> {
  await page.getByRole('button', { name: 'Autoasignación de Estudiantes' }).click();
  await page.getByTestId('autoasignacion-criterio').click();
  await page.locator('[data-testid^="autoasignacion-criterio-"]').filter({ hasText: opcion }).click();
  await modal(page).getByRole('button', { name: 'Aceptar' }).click();
}

/** Elige día del mes visible y la hora en los selectores del modal de turno (escribir la fecha no actualiza el formulario). */
async function elegirFechaHora(page: Page, dia: string, hora: string, minutos: string): Promise<void> {
  const m = modal(page);
  const panel = page.locator('.ant-picker-dropdown:not(.ant-picker-dropdown-hidden)');
  // El calendario se cierra solo si se abre mientras termina la animación del modal: se reintenta hasta verlo estable.
  await expect(async () => {
    await m.getByTestId('turno-fecha').click();
    await expect(panel.locator('.ant-picker-cell-in-view').getByText(dia, { exact: true })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await panel.locator('.ant-picker-cell-in-view').getByText(dia, { exact: true }).click();
  await m.getByTestId('turno-hora').click();
  await panel.locator('.ant-picker-time-panel-column').nth(0).getByText(hora, { exact: true }).click();
  await panel.locator('.ant-picker-time-panel-column').nth(1).getByText(minutos, { exact: true }).click();
  await panel.getByRole('button', { name: 'Aceptar' }).click();
}

test.describe('planificador · turnos y rondas', () => {
  test('crear un turno y una ronda desde la pantalla', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('planificador'));
    await page.goto(`/ecoe/${ecoe.id}/admin/planner`);

    // El turno va primero: con una ronda recién creada en la misma sesión, Playwright ve el calendario tapado por el modal.
    await page.getByRole('button', { name: 'Añadir turno' }).click();
    await modal(page).getByRole('textbox').first().fill('T1');
    await elegirFechaHora(page, '15', '09', '30');
    await modal(page).getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.getByRole('heading', { name: 'T1' })).toBeVisible();
    await expect(page.getByText(/\d\d\/\d\d\/\d{4} 09:30/)).toBeVisible();

    await page.getByRole('button', { name: 'Añadir ronda' }).click();
    await modal(page).getByRole('textbox').nth(0).fill('R1');
    await modal(page).getByRole('textbox').nth(1).fill('Ronda uno');
    await modal(page).getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.getByRole('heading', { name: 'R1' })).toBeVisible();
    await expect(page.getByText('Ronda uno')).toBeVisible();

    await expect
      .poll(async () => (await api.listarRecurso('rounds', { ecoe: ecoe.id })).map((r: any) => [r.round_code, r.description]))
      .toEqual([['R1', 'Ronda uno']]);
    await expect.poll(async () => (await api.listarRecurso('shifts', { ecoe: ecoe.id })).map((t: any) => t.shift_code)).toEqual(['T1']);
    const turnos = await api.listarRecurso('shifts', { ecoe: ecoe.id });
    const inicio = new Date(turnos[0].time_start.$date);
    expect([inicio.getDate(), inicio.getHours(), inicio.getMinutes()]).toEqual([15, 9, 30]);
  });

  test('editar una ronda y un turno', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('planificador'));
    const ronda = await api.crearRonda(ecoe, 'R1', 'Antigua');
    const turno = await api.crearTurno(ecoe, 'T1', new Date(2031, 4, 10, 9, 0, 0));
    await page.goto(`/ecoe/${ecoe.id}/admin/planner`);

    // Ronda: el lápiz está junto a su cabecera.
    await page.getByRole('heading', { name: 'R1' }).getByTestId('fila-editar').click();
    await modal(page).getByRole('textbox').nth(0).fill('R1b');
    await modal(page).getByRole('textbox').nth(1).fill('Nueva descripción');
    await modal(page).getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.getByRole('heading', { name: 'R1b' })).toBeVisible();
    await expect(page.getByText('Nueva descripción')).toBeVisible();
    await expect.poll(() => api.leerRecurso(ronda.$uri)).toMatchObject({ round_code: 'R1b', description: 'Nueva descripción' });

    // Turno: se cambia el código.
    await page.getByRole('heading', { name: 'T1' }).getByTestId('fila-editar').click();
    await modal(page).getByRole('textbox').first().fill('T1b');
    await modal(page).getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.getByRole('heading', { name: 'T1b' })).toBeVisible();
    await expect.poll(async () => (await api.leerRecurso(turno.$uri)).shift_code).toBe('T1b');
  });
});

test.describe('planificador · autoasignación', () => {
  // 24 estudiantes en 6 planificadores (2 rondas × 3 turnos) de 4 plazas (4 estaciones): caben justos.
  const criterios: Array<{ opcion: string; orden: (a: Asignacion, b: Asignacion) => number }> = [
    { opcion: 'Apellidos y nombre (A-Z)', orden: (a, b) => a.surnames.localeCompare(b.surnames) },
    { opcion: 'Apellidos y nombre (Z-A)', orden: (a, b) => b.surnames.localeCompare(a.surnames) },
    { opcion: 'DNI (ascendente)', orden: (a, b) => a.dni.localeCompare(b.dni) },
  ];

  for (const c of criterios) {
    test(`autoasignar con ${c.opcion}: orden en cada planificador y en conjunto`, async ({ page, api, nombre }) => {
      const ecoe = await api.crearEcoe(nombre('planificador'));
      await preparar(api, ecoe, { estaciones: 4, rondas: 2, turnos: 3, estudiantes: generarEstudiantes(24) });
      await page.goto(`/ecoe/${ecoe.id}/admin/planner`);
      await expect(avisoSinAsignar(page, 24)).toBeVisible();

      await autoasignar(page, c.opcion);

      // Pantalla: ya no quedan estudiantes sin asignar.
      await expect(page.getByTestId('planificador-sin-asignar').filter({ hasText: /Quedan \d+ estudiantes? sin asignar/ })).toHaveCount(0);
      await expect.poll(async () => (await asignaciones(api, ecoe)).filter((a) => a.planner).length).toBe(24);
      const asig = await asignaciones(api, ecoe);
      comprobarOrden(asig, [...asig].sort(c.orden), 4);
      expect(new Set(asig.map((a) => a.planner)).size).toBe(6);
    });
  }

  test('autoasignar de forma aleatoria: todos asignados, sin repetidos y sin seguir un orden fijo', async ({
    page,
    api,
    nombre,
  }) => {
    const ecoe = await api.crearEcoe(nombre('planificador'));
    await preparar(api, ecoe, { estaciones: 4, rondas: 2, turnos: 3, estudiantes: generarEstudiantes(24) });
    await page.goto(`/ecoe/${ecoe.id}/admin/planner`);

    await autoasignar(page, 'Aleatorio');

    await expect(page.getByTestId('planificador-sin-asignar').filter({ hasText: /Quedan \d+ estudiantes? sin asignar/ })).toHaveCount(0);
    await expect.poll(async () => (await asignaciones(api, ecoe)).filter((a) => a.planner).length).toBe(24);
    const asig = await asignaciones(api, ecoe);
    // Cada planificador tiene ≤ 4 y sus órdenes son 1…n, sin huecos ni repetidos.
    const porPlanner = new Map<string, number[]>();
    for (const a of asig) porPlanner.set(a.planner!, [...(porPlanner.get(a.planner!) ?? []), a.orden!]);
    for (const ordenes of porPlanner.values()) {
      expect(ordenes.length).toBeLessThanOrEqual(4);
      expect(ordenes.sort()).toEqual(ordenes.map((_, i) => i + 1));
    }
    // El orden resultante no coincide con A-Z ni con DNI (probabilidad de coincidir: 1/24!).
    const sigue = (orden: (a: Asignacion, b: Asignacion) => number) => {
      try {
        comprobarOrden(asig, [...asig].sort(orden), 4);
        return true;
      } catch {
        return false;
      }
    };
    expect(sigue(criterios[0].orden), 'El orden aleatorio coincide con A-Z').toBe(false);
    expect(sigue(criterios[2].orden), 'El orden aleatorio coincide con DNI').toBe(false);
    expect(porPlanner.size).toBe(6);
  });

  test('autoasignar más de 100 estudiantes los asigna a todos, en orden', async ({ page, api, nombre }) => {
    test.setTimeout(120_000);
    const ecoe = await api.crearEcoe(nombre('planificador'));
    // 2 rondas × 5 turnos = 10 planificadores de 13 plazas = 130 plazas para 130 estudiantes.
    await preparar(api, ecoe, { estaciones: 13, rondas: 2, turnos: 5, estudiantes: generarEstudiantes(130) });
    await page.goto(`/ecoe/${ecoe.id}/admin/planner`);
    await expect(avisoSinAsignar(page, 130)).toBeVisible();

    await autoasignar(page, 'Apellidos y nombre (A-Z)');

    await expect(page.getByTestId('planificador-sin-asignar').filter({ hasText: /Quedan \d+ estudiantes? sin asignar/ })).toHaveCount(0, { timeout: 60_000 });
    await expect.poll(async () => (await asignaciones(api, ecoe)).filter((a) => a.planner).length, { timeout: 60_000 }).toBe(130);
    const asig = await asignaciones(api, ecoe);
    comprobarOrden(asig, [...asig].sort((a, b) => a.surnames.localeCompare(b.surnames)), 13);
  });

  test('si no caben todos, avisa de los estudiantes sin plaza', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('planificador'));
    // Un solo planificador de 2 plazas para 5 estudiantes.
    await preparar(api, ecoe, { estaciones: 2, rondas: 1, turnos: 1, estudiantes: generarEstudiantes(5) });
    await page.goto(`/ecoe/${ecoe.id}/admin/planner`);

    await autoasignar(page, 'Apellidos y nombre (A-Z)');

    await expect(avisoSinAsignar(page, 3)).toBeVisible();
    await expect.poll(async () => (await asignaciones(api, ecoe)).filter((a) => a.planner).length).toBe(2);
    const asig = await asignaciones(api, ecoe);
    expect(asig.filter((a) => !a.planner)).toHaveLength(3);
    // Los dos primeros por apellido son los que tienen plaza.
    const primeros = [...asig].sort((a, b) => a.surnames.localeCompare(b.surnames)).slice(0, 2);
    expect(primeros.every((a) => a.planner)).toBe(true);
  });

  test('cancelar el modal de autoasignación no asigna nada', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('planificador'));
    await preparar(api, ecoe, { estaciones: 4, rondas: 1, turnos: 1, estudiantes: generarEstudiantes(4) });
    await page.goto(`/ecoe/${ecoe.id}/admin/planner`);

    await page.getByRole('button', { name: 'Autoasignación de Estudiantes' }).click();
    await expect(modal(page)).toContainText('Orden de la autoasignación');
    await modal(page).getByRole('button', { name: 'Cancelar' }).click();

    await expect(modal(page)).toBeHidden();
    await expect(avisoSinAsignar(page, 4)).toBeVisible();
    expect((await asignaciones(api, ecoe)).every((a) => a.planner === null)).toBe(true);
    // Tampoco se han creado planificadores para las rondas de esta ECOE.
    const rondasEcoe = (await api.listarRecurso('rounds', { ecoe: ecoe.id })).map((r: any) => r.$uri);
    const planners = await api.listarRecurso('planners');
    expect(planners.filter((p: any) => rondasEcoe.includes(p.round.$ref))).toEqual([]);
  });
});

test.describe('planificador · selector de estudiantes', () => {
  test('asignar estudiantes a mano y quitarlos', async ({ page, api, nombre }) => {
    const ecoe = await api.crearEcoe(nombre('planificador'));
    const { rondas, turnos } = await preparar(api, ecoe, {
      estaciones: 3,
      rondas: 1,
      turnos: 1,
      estudiantes: [
        { name: 'Ana', surnames: 'Zamora', dni: '30000001A' },
        { name: 'Beto', surnames: 'Alonso', dni: '20000002B' },
        { name: 'Carla', surnames: 'Medina', dni: '10000003C' },
      ],
    });
    const planner = await api.crearPlanificador(rondas[0], turnos[0]);
    await page.goto(`/ecoe/${ecoe.id}/admin/planner`);
    await expect(celdaPlanificador(page).first()).toContainText(/0\s*\/\s*3/);

    await celdaPlanificador(page).first().getByTestId('fila-editar').click();
    await page.getByTestId('selector-estudiantes').click();
    await page.locator('.ant-select-item-option').filter({ hasText: 'Zamora' }).click();
    await page.locator('.ant-select-item-option').filter({ hasText: 'Alonso' }).click();
    await page.keyboard.press('Escape');
    await modal(page).getByRole('button', { name: 'Guardar' }).click();

    // Lista del modal con los dos asignados y el contador.
    await expect(modal(page)).toContainText('Zamora, Ana');
    await expect(modal(page)).toContainText('Alonso, Beto');
    await expect(modal(page)).toContainText('2/3');
    let asig = await asignaciones(api, ecoe);
    expect(asig.filter((a) => a.planner === planner.$uri).map((a) => a.dni).sort()).toEqual(['20000002B', '30000001A']);
    expect(asig.find((a) => a.dni === '10000003C')!.planner).toBeNull();

    // Quitar a uno con su botón «Eliminar».
    await page.getByTestId('selector-quitar-30000001A').click();
    await expect(modal(page)).not.toContainText('Zamora, Ana');
    await modal(page).getByRole('button', { name: 'Cerrar' }).click();
    await expect(celdaPlanificador(page).first()).toContainText(/1\s*\/\s*3/);
    await expect
      .poll(async () => (await asignaciones(api, ecoe)).find((a) => a.dni === '30000001A')!.planner)
      .toBeNull();
    asig = await asignaciones(api, ecoe);
    expect(asig.find((a) => a.dni === '20000002B')!.planner).toBe(planner.$uri);
  });
});

test.describe('planificador · Excel', () => {
  /** Descarga el Excel de exportación. */
  async function exportar(page: Page, destino: string): Promise<void> {
    const [descarga] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('planificador-exportar').click(),
    ]);
    await descarga.saveAs(destino);
  }

  /** Prepara 3 planificadores (ronda × turno) con 6 estudiantes asignados. */
  async function conAsignacion(api: ClienteApi, ecoe: Ecoe) {
    const { rondas, turnos, estudiantes } = await preparar(api, ecoe, {
      estaciones: 2,
      rondas: 1,
      turnos: 3,
      estudiantes: generarEstudiantes(6),
    });
    const planners = [];
    for (const t of turnos) planners.push(await api.crearPlanificador(rondas[0], t));
    // Se reparte de forma no trivial: el orden dentro de cada planificador no es el de creación.
    const orden = [...estudiantes].sort((a, b) => a.surnames.localeCompare(b.surnames));
    for (let i = 0; i < orden.length; i++) {
      await api.asignarEstudiante(orden[i], planners[Math.floor(i / 2)], (i % 2) + 1);
    }
    return { planners, estudiantes };
  }

  const instantanea = async (api: ClienteApi, ecoe: Ecoe) =>
    (await asignaciones(api, ecoe)).map((a) => [a.dni, a.planner, a.orden].join('|')).sort();

  test('exportar e importar el mismo fichero devuelve la misma asignación', async ({ page, api, nombre }, testInfo) => {
    const ecoe = await api.crearEcoe(nombre('planificador'));
    const { estudiantes } = await conAsignacion(api, ecoe);
    const antes = await instantanea(api, ecoe);
    await page.goto(`/ecoe/${ecoe.id}/admin/planner`);

    const fichero = testInfo.outputPath('planificador.xlsx');
    await exportar(page, fichero);
    // El Excel exportado tiene una fila por estudiante, con turno, ronda y DNI.
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.readFile(fichero);
    const hoja = libro.worksheets[0];
    const cabecera = (hoja.getRow(1).values as any[]).slice(1).map(String);
    expect(cabecera).toEqual(expect.arrayContaining(['shift_code', 'round_code', 'dni', 'planner_order']));
    expect(hoja.rowCount - 1).toBe(estudiantes.length);

    // Se quita la asignación por la API y se importa el fichero: vuelve exactamente lo mismo.
    for (const e of estudiantes) await api.asignarEstudiante(e, null, null);
    expect((await asignaciones(api, ecoe)).every((a) => a.planner === null)).toBe(true);
    await page.reload();
    // La pantalla ya cargó sus datos: todos los estudiantes figuran sin asignar.
    await expect(avisoSinAsignar(page, estudiantes.length)).toBeVisible();
    await subirFichero(page, page.getByTestId('planificador-importar-fichero'), fichero);

    await expect.poll(() => instantanea(api, ecoe)).toEqual(antes);
    await expect(page.getByTestId('planificador-sin-asignar').filter({ hasText: /Quedan \d+ estudiantes? sin asignar/ })).toHaveCount(0);
  });

  test('importar un Excel con un DNI y un turno inexistentes da errores por fila y no cambia nada', async ({
    page,
    api,
    nombre,
    permitirConsola,
  }, testInfo) => {
    // La API responde con un error de validación (4xx) que el navegador registra en la consola.
    permitirConsola(/Failed to load resource/);
    const ecoe = await api.crearEcoe(nombre('planificador'));
    const { estudiantes } = await conAsignacion(api, ecoe);
    const antes = await instantanea(api, ecoe);
    await page.goto(`/ecoe/${ecoe.id}/admin/planner`);

    const bueno = testInfo.outputPath('planificador.xlsx');
    await exportar(page, bueno);
    // Fichero malo: se cambia el DNI de la 1.ª fila y el turno de la 2.ª por valores que no existen.
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.readFile(bueno);
    const hoja = libro.worksheets[0];
    const col = (n: string) => (hoja.getRow(1).values as any[]).indexOf(n);
    hoja.getRow(2).getCell(col('dni')).value = 'NO-EXISTE-99Z';
    hoja.getRow(3).getCell(col('shift_code')).value = 'TURNO-FANTASMA';
    const malo = testInfo.outputPath('planificador-malo.xlsx');
    await libro.xlsx.writeFile(malo);
    expect(fs.statSync(malo).size).toBeGreaterThan(0);

    await subirFichero(page, page.getByTestId('planificador-importar-fichero'), malo);

    // Panel de errores: un mensaje por fila errónea y nada importado.
    const errores = page.getByTestId('planificador-errores-importacion');
    await expect(errores).toContainText('no se ha importado nada');
    await expect(errores.getByText('Fila 2')).toBeVisible();
    await expect(errores).toContainText("El DNI 'NO-EXISTE-99Z' no existe en esta ECOE");
    await expect(errores.getByText('Fila 3')).toBeVisible();
    await expect(errores).toContainText("El turno 'TURNO-FANTASMA' no existe en esta ECOE");
    // La API no ha cambiado nada.
    expect(await instantanea(api, ecoe)).toEqual(antes);
    expect(estudiantes.length).toBe(6);
  });
});
