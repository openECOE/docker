import type { ClienteApi, Ecoe } from './api';

/**
 * ECOE completa creada por la API para las secciones de cronómetro y evaluación:
 * 2 estaciones (la 1 con una pregunta de cada tipo), una fase corta, un turno de hoy, una ronda con su planificador
 * y 2 estudiantes asignados.
 */
export interface EcoeCompleta {
  ecoe: Ecoe;
  area: any;
  estaciones: any[];
  /** Ids numéricos de las estaciones. */
  estacionIds: number[];
  /** Preguntas de la estación 1, por tipo. */
  preguntas: { radio: any; checkbox: any; range: any; grid: any };
  fase: any;
  ronda: any;
  turno: any;
  planner: any;
  estudiantes: any[];
}

export const idDe = (r: { $uri: string }): number => Number(String(r.$uri).split('/').pop());

export interface OpcionesEcoe {
  /** Duración de la fase en segundos (por defecto 4: una ronda termina en pocos segundos). */
  duracionFase?: number;
}

/** Sonido de cada evento: ninguno (el sonido se prueba en la sección 07). */
export async function crearEcoeCompleta(
  api: ClienteApi,
  nombreEcoe: string,
  opciones: OpcionesEcoe = {},
): Promise<EcoeCompleta> {
  const duracion = opciones.duracionFase ?? 4;
  const ecoe = await api.crearEcoe(nombreEcoe);
  const area = await api.crearArea(ecoe, 'Anamnesis', '1');
  const e1 = await api.crearEstacion(ecoe, 'Estación uno', 1);
  const e2 = await api.crearEstacion(ecoe, 'Estación dos', 2);

  const opcion = (i: number, p: number) => ({ id_option: i, label: `Opción ${i}`, order: i, points: p });
  const bloque = await api.crearBloque(e1, 'Bloque uno', 1);
  const radio = await api.crearPregunta(
    e1, bloque, area, 1,
    { type: 'radio', reference: 'U1', description: 'Pregunta única', options: [opcion(1, 0), opcion(2, 3)] },
    3,
  );
  const checkbox = await api.crearPregunta(
    e1, bloque, area, 2,
    { type: 'checkbox', reference: 'M1', description: 'Pregunta múltiple', _options: [opcion(1, 2), opcion(2, 1)] },
    3,
  );
  const range = await api.crearPregunta(
    e1, bloque, area, 3,
    { type: 'range', reference: 'G1', description: 'Pregunta de rango', range: 5, _max_points: 5 },
    5,
  );
  const grid = await api.crearPregunta(
    e1, bloque, area, 4,
    { type: 'grid', reference: 'Q1', description: 'Pregunta de cuadrícula', options: [opcion(1, 0), opcion(2, 4)] },
    4,
  );
  // La estación 2 tiene una pregunta: el evaluador sin permiso sobre ella no debe verla.
  const bloque2 = await api.crearBloque(e2, 'Bloque dos', 1);
  await api.crearPregunta(
    e2, bloque2, area, 1,
    { type: 'radio', reference: 'X1', description: 'Pregunta de la otra estación', options: [opcion(1, 0), opcion(2, 1)] },
    1,
  );

  const fase = await api.crearFase(ecoe, 'Fase corta', 0, duracion);
  await api.crearEvento(fase, 0, 'Iniciar');
  await api.crearEvento(fase, duracion, 'Fin');

  const hoy = new Date();
  hoy.setHours(10, 0, 0, 0);
  const turno = await api.crearTurno(ecoe, 'T1', hoy);
  const ronda = await api.crearRonda(ecoe, 'R1', 'Ronda uno');
  const planner = await api.crearPlanificador(ronda, turno);
  const estudiantes = await api.crearEstudiantes(ecoe, [
    { name: 'Ana', surnames: 'Alonso', dni: '11000001A' },
    { name: 'Beto', surnames: 'Bravo', dni: '11000002B' },
  ]);
  await api.asignarEstudiante(estudiantes[0], planner, 1);
  await api.asignarEstudiante(estudiantes[1], planner, 2);

  return {
    ecoe, area, estaciones: [e1, e2], estacionIds: [idDe(e1), idDe(e2)],
    preguntas: { radio, checkbox, range, grid }, fase, ronda, turno, planner, estudiantes,
  };
}

/** Respuesta guardada (la que crea la pantalla de evaluación): `selected` según el tipo de pregunta. */
async function responder(api: ClienteApi, c: EcoeCompleta, estudiante: any, pregunta: any, schema: object, puntos: number): Promise<void> {
  await api.crearRecurso('answers', {
    student: { $ref: estudiante.$uri },
    station: { $ref: c.estaciones[0].$uri },
    question: { $ref: pregunta.$uri },
    answer_schema: JSON.stringify(schema),
    points: puntos,
  });
}

/**
 * Respuestas de la estación 1 por la API (todo lo que no se responde puntúa 0). Máximo de la ECOE: 16 puntos
 * (única 3, múltiple 3, rango 5, cuadrícula 4 y 1 de la estación 2).
 *  - Ana: única opción 2 (3), múltiple opción 1 (2), rango 4 (4), cuadrícula opción 2 (4) → 13 puntos.
 *  - Beto: única opción 1 (0) y rango 2 (2) → 2 puntos.
 */
export async function crearRespuestas(api: ClienteApi, c: EcoeCompleta): Promise<void> {
  const [ana, beto] = c.estudiantes;
  const { radio, checkbox, range, grid } = c.preguntas;
  await responder(api, c, ana, radio, { type: 'radio', selected: { id_option: 2, points: 3 } }, 3);
  await responder(api, c, ana, checkbox, { type: 'checkbox', selected: [{ id_option: 1 }] }, 2);
  await responder(api, c, ana, range, { type: 'range', selected: 4 }, 4);
  await responder(api, c, ana, grid, { type: 'grid', selected: { id_option: 2, points: 4 } }, 4);
  await responder(api, c, beto, radio, { type: 'radio', selected: { id_option: 1, points: 0 } }, 0);
  await responder(api, c, beto, range, { type: 'range', selected: 2 }, 2);
}
