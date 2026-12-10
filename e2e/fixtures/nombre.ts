/** Genera nombres únicos con el prefijo `E2E-`: `E2E-<AAAAMMDD-HHMMSS>-<sección>-<aleatorio>`. */
export function generarNombre(seccion: string): string {
  const d = new Date();
  const dos = (n: number) => String(n).padStart(2, '0');
  const fecha = `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}`;
  const hora = `${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`;
  const aleatorio = Math.random().toString(36).slice(2, 8);
  return `E2E-${fecha}-${hora}-${seccion}-${aleatorio}`;
}

export const PREFIJO = 'E2E-';

/** Formato completo de los nombres que genera la batería: `E2E-AAAAMMDD-HHMMSS-…`. */
export const FORMATO_E2E = /^E2E-\d{8}-\d{6}-/;
