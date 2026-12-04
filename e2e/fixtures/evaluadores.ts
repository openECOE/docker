import fs from 'fs';
import path from 'path';

/** Evaluadores de las secciones de evaluación: los crea `tests/setup/evaluadores.setup.ts` y los borra su teardown. */
const DIR = path.join(__dirname, '..', '.auth');

export const EVALUADORES = {
  sinRol: { email: 'e2e-evaluador-sin-rol@e2e.test', estado: path.join(DIR, 'evaluador-sin-rol.json') },
  conRol: { email: 'e2e-evaluador-con-rol@e2e.test', estado: path.join(DIR, 'evaluador-con-rol.json') },
};

/** JSON con `{ sinRol: {email,password,uri}, conRol: {…} }` (ignorado por git). */
export const CREDENCIALES = path.join(DIR, 'evaluadores.json');
export const DIR_AUTH = DIR;

export type Quien = 'sinRol' | 'conRol';

/** Credenciales y URI de los evaluadores creados por `setup-evaluadores`. */
export const credenciales = (): Record<Quien, { email: string; password: string; uri: string }> =>
  JSON.parse(fs.readFileSync(CREDENCIALES, 'utf8'));
