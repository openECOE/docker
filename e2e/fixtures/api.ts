import { APIRequestContext, APIResponse, request } from '@playwright/test';
import { PREFIJO } from './nombre';

const RAIZ = '/backend/api/v1';

export interface Ecoe {
  id: number;
  uri: string;
  name: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
}

function aEcoe(r: any): Ecoe {
  return { id: Number(String(r.$uri).split('/').pop()), uri: r.$uri, name: r.name, status: r.status };
}

/**
 * Cliente de la API con token y limpieza automática.
 *
 * Todo lo que se crea (o se registra con `registrar`) se deshace al terminar el test,
 * en orden inverso y aunque el test falle. Las ECOE no se pueden borrar en la API:
 * se archivan (DELETE = archivar).
 */
export class ClienteApi {
  private limpiezas: Array<{ descripcion: string; fn: () => Promise<void> }> = [];

  private constructor(private ctx: APIRequestContext, private token: string) {}

  static async crear(baseURL: string, email: string, password: string): Promise<ClienteApi> {
    const basico = await request.newContext({ baseURL, ignoreHTTPSErrors: true });
    const r = await basico.post('/backend/auth/tokens', {
      headers: { Authorization: 'Basic ' + Buffer.from(`${email}:${password}`).toString('base64') },
    });
    if (!r.ok()) throw new Error(`No se pudo obtener el token de la API (${r.status()}).`);
    const { token } = await r.json();
    await basico.dispose();
    const ctx = await request.newContext({
      baseURL,
      ignoreHTTPSErrors: true,
      extraHTTPHeaders: { Authorization: `Bearer ${token}` },
    });
    return new ClienteApi(ctx, token);
  }

  /** Acceso directo al `APIRequestContext` para comprobaciones puntuales. */
  get peticiones(): APIRequestContext {
    return this.ctx;
  }

  /** Registra una limpieza que se ejecutará al terminar el test (en orden inverso). */
  registrar(descripcion: string, fn: () => Promise<void>): void {
    this.limpiezas.push({ descripcion, fn });
  }

  /** Ejecuta las limpiezas pendientes; devuelve los errores (no lanza). */
  async limpiar(): Promise<string[]> {
    const errores: string[] = [];
    while (this.limpiezas.length) {
      const l = this.limpiezas.pop()!;
      try {
        await l.fn();
      } catch (e) {
        errores.push(`${l.descripcion}: ${(e as Error).message}`);
      }
    }
    return errores;
  }

  async cerrar(): Promise<void> {
    await this.ctx.dispose();
  }

  private async ok(r: APIResponse, accion: string): Promise<APIResponse> {
    if (!r.ok()) throw new Error(`${accion} falló: ${r.status()} ${await r.text()}`);
    return r;
  }

  // ---------------------------------------------------------------- ECOE

  async organizacionActual(): Promise<string> {
    const r = await this.ok(await this.ctx.get(`${RAIZ}/organizations`), 'Listar organizaciones');
    const orgs = await r.json();
    return orgs[0].$uri;
  }

  async listarEcoes(): Promise<Ecoe[]> {
    const r = await this.ok(await this.ctx.get(`${RAIZ}/ecoes?per_page=200`), 'Listar ECOE');
    return (await r.json()).map(aEcoe);
  }

  async listarArchivadas(): Promise<Ecoe[]> {
    const r = await this.ok(await this.ctx.get(`${RAIZ}/ecoes/archive?per_page=200`), 'Listar ECOE archivadas');
    return (await r.json()).map(aEcoe);
  }

  /** Busca una ECOE por nombre exacto, entre las activas y las archivadas. */
  async ecoePorNombre(nombre: string): Promise<Ecoe | undefined> {
    const todas = [...(await this.listarEcoes()), ...(await this.listarArchivadas())];
    return todas.find((e) => e.name === nombre);
  }

  /** Crea una ECOE (borrador) y registra su limpieza. */
  async crearEcoe(nombre: string): Promise<Ecoe> {
    const org = await this.organizacionActual();
    const r = await this.ok(
      await this.ctx.post(`${RAIZ}/ecoes`, { data: { name: nombre, organization: { $ref: org } } }),
      `Crear ECOE ${nombre}`,
    );
    const ecoe = aEcoe(await r.json());
    this.limpiarEcoe(ecoe.name);
    return ecoe;
  }

  /** Registra que la ECOE con ese nombre (creada desde la pantalla) debe limpiarse al terminar. */
  limpiarEcoe(nombre: string): void {
    this.registrar(`archivar ECOE ${nombre}`, async () => {
      const e = await this.ecoePorNombre(nombre);
      if (e && e.status !== 'ARCHIVED') await this.archivarEcoe(e.id);
    });
  }

  async publicarEcoe(id: number): Promise<void> {
    await this.ok(await this.ctx.post(`${RAIZ}/ecoes/${id}/publish`), `Publicar ECOE ${id}`);
  }

  async ponerEnBorrador(id: number): Promise<void> {
    await this.ok(await this.ctx.post(`${RAIZ}/ecoes/${id}/draft`), `Pasar a borrador ECOE ${id}`);
  }

  /** Archiva (las ECOE no se pueden borrar). Si está publicada, la pasa antes a borrador. */
  async archivarEcoe(id: number): Promise<void> {
    const r = await this.ctx.get(`${RAIZ}/ecoes/${id}`);
    if (r.ok() && (await r.json()).status === 'PUBLISHED') await this.ponerEnBorrador(id);
    await this.ok(await this.ctx.delete(`${RAIZ}/ecoes/${id}`), `Archivar ECOE ${id}`);
  }

  async restaurarEcoe(id: number): Promise<void> {
    await this.ok(await this.ctx.post(`${RAIZ}/ecoes/archive/${id}/restore`), `Restaurar ECOE ${id}`);
  }

  async estadoEcoe(nombre: string): Promise<Ecoe['status'] | undefined> {
    return (await this.ecoePorNombre(nombre))?.status;
  }

  /** Archiva las ECOE activas con prefijo `E2E-` que hayan quedado de ejecuciones anteriores. */
  async limpiarRestos(): Promise<number> {
    const restos = (await this.listarEcoes()).filter((e) => e.name?.startsWith(PREFIJO));
    for (const e of restos) await this.archivarEcoe(e.id);
    return restos.length;
  }

  // Fase 2: crear/borrar áreas, estaciones, etc. con `registrar` para su limpieza.
}
