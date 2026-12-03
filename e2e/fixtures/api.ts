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

  /** Usuario de la sesión (`users/me`). */
  async usuarioActual(): Promise<any> {
    return (await this.ok(await this.ctx.get(`${RAIZ}/users/me`), 'Leer el usuario actual')).json();
  }

  /** Organización activa del usuario de la sesión (cambiarla desde la pantalla la modifica en el servidor). */
  async organizacionActual(): Promise<string> {
    return (await this.usuarioActual()).organization.$ref;
  }

  /** Devuelve al usuario de la sesión a la organización indicada al terminar el test. */
  restaurarOrganizacionAlTerminar(org: string): void {
    this.registrar(`restaurar organización activa ${org}`, async () => {
      const yo = await this.usuarioActual();
      await this.ok(
        await this.ctx.patch(yo.$uri, { data: { organization: { $ref: org } } }),
        'Restaurar la organización activa',
      );
    });
  }

  /**
   * Recorre todas las páginas de un listado (la API admite como máximo 200 por página).
   * Termina con una página incompleta, al leer `X-Total-Count` elementos o con un 404 en una página > 1
   * (Flask-Potion responde 404, no una lista vacía, al pedir una página que no existe). Un 404 en la página 1 es un error.
   */
  private async todasLasPaginas(ruta: string, accion: string): Promise<any[]> {
    const POR_PAGINA = 200;
    const todos: any[] = [];
    for (let pagina = 1; ; pagina++) {
      const sep = ruta.includes('?') ? '&' : '?';
      const r = await this.ctx.get(`${ruta}${sep}page=${pagina}&per_page=${POR_PAGINA}`);
      if (r.status() === 404 && pagina > 1) return todos;
      await this.ok(r, accion);
      const datos: any[] = await r.json();
      todos.push(...datos);
      const total = Number(r.headers()['x-total-count']);
      if (datos.length < POR_PAGINA || (Number.isFinite(total) && todos.length >= total)) return todos;
    }
  }

  async listarEcoes(): Promise<Ecoe[]> {
    return (await this.todasLasPaginas(`${RAIZ}/ecoes`, 'Listar ECOE')).map(aEcoe);
  }

  async listarArchivadas(): Promise<Ecoe[]> {
    return (await this.todasLasPaginas(`${RAIZ}/ecoes/archive`, 'Listar ECOE archivadas')).map(aEcoe);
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

  /**
   * Crea `cantidad` ECOE con nombres `<prefijo>-NNN` (en paralelo, de 10 en 10) y, si `archivar`, las archiva.
   * La limpieza es una sola: archiva al terminar las que sigan activas con ese prefijo.
   */
  async crearEcoesEnLote(prefijo: string, cantidad: number, archivar = false): Promise<Ecoe[]> {
    const org = await this.organizacionActual();
    this.registrar(`archivar las ECOE «${prefijo}-…»`, async () => {
      for (const e of (await this.listarEcoes()).filter((x) => x.name.startsWith(`${prefijo}-`))) {
        await this.archivarEcoe(e.id);
      }
    });
    const creadas: Ecoe[] = [];
    for (let i = 0; i < cantidad; i += 10) {
      const lote = await Promise.all(
        Array.from({ length: Math.min(10, cantidad - i) }, async (_, k) => {
          const nombre = `${prefijo}-${String(i + k + 1).padStart(3, '0')}`;
          const r = await this.ok(
            await this.ctx.post(`${RAIZ}/ecoes`, { data: { name: nombre, organization: { $ref: org } } }),
            `Crear ECOE ${nombre}`,
          );
          const ecoe = aEcoe(await r.json());
          if (archivar) await this.ok(await this.ctx.delete(`${RAIZ}/ecoes/${ecoe.id}`), `Archivar ECOE ${ecoe.id}`);
          return ecoe;
        }),
      );
      creadas.push(...lote);
    }
    return creadas;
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

  // ------------------------------------------- recursos genéricos

  /** Crea un recurso (POST) y devuelve su cuerpo; no registra limpieza. */
  async crearRecurso(recurso: string, data: object): Promise<any> {
    const r = await this.ok(await this.ctx.post(`${RAIZ}/${recurso}`, { data }), `Crear ${recurso}`);
    return r.json();
  }

  async listarRecurso(recurso: string, donde: object = {}): Promise<any[]> {
    const q = Object.keys(donde).length ? `?where=${encodeURIComponent(JSON.stringify(donde))}` : '';
    return this.todasLasPaginas(`${RAIZ}/${recurso}${q}`, `Listar ${recurso}`);
  }

  async leerRecurso(uri: string): Promise<any> {
    return (await this.ok(await this.ctx.get(uri), `Leer ${uri}`)).json();
  }

  /** Borra por URI; no falla si ya no existe. */
  async borrarRecurso(uri: string): Promise<void> {
    const r = await this.ctx.delete(uri);
    if (!r.ok() && r.status() !== 404) throw new Error(`Borrar ${uri} falló: ${r.status()}`);
  }

  // Los hijos de una ECOE (áreas, estaciones, bloques, preguntas) quedan con ella al archivarla:
  // no necesitan limpieza propia. Solo usuarios y organizaciones, que son externos a la ECOE, se borran.

  async crearArea(ecoe: Ecoe, name: string, code: string): Promise<any> {
    return this.crearRecurso('areas', { ecoe: { $ref: ecoe.uri }, name, code });
  }

  async crearEstacion(ecoe: Ecoe, name: string, order: number, padre?: { $uri: string }): Promise<any> {
    return this.crearRecurso('stations', {
      ecoe: { $ref: ecoe.uri },
      name,
      order,
      ...(padre ? { parent_station: { $ref: padre.$uri } } : {}),
    });
  }

  async crearBloque(estacion: { $uri: string }, name: string, order: number): Promise<any> {
    return this.crearRecurso('blocks', { station: { $ref: estacion.$uri }, name, order });
  }

  /** `schema` es el objeto de `question_schema` (se serializa aquí). */
  async crearPregunta(
    estacion: { $uri: string },
    bloque: { $uri: string },
    area: { $uri: string },
    order: number,
    schema: object,
    maxPoints: number,
  ): Promise<any> {
    return this.crearRecurso('questions', {
      station: { $ref: estacion.$uri },
      block: { $ref: bloque.$uri },
      area: { $ref: area.$uri },
      order,
      question_schema: JSON.stringify(schema),
      max_points: maxPoints,
    });
  }

  /** Crea un usuario (con roles opcionales) en la organización indicada y lo borra al terminar. */
  async crearUsuario(email: string, password: string, org?: string, roles: string[] = []): Promise<any> {
    const u = await this.crearRecurso('users', {
      email,
      password,
      name: 'E2E',
      surname: 'Prueba',
      organization: { $ref: org ?? (await this.organizacionActual()) },
    });
    this.registrar(`borrar usuario ${email}`, () => this.borrarRecurso(u.$uri));
    for (const name of roles) {
      await this.crearRecurso('roles', { name, user: Number(String(u.$uri).split('/').pop()) });
    }
    return u;
  }

  /** Registra el borrado del usuario con ese correo (creado desde la pantalla). */
  limpiarUsuario(email: string): void {
    this.registrar(`borrar usuario ${email}`, async () => {
      for (const u of await this.listarRecurso('users')) {
        if (u.email === email) await this.borrarRecurso(u.$uri);
      }
    });
  }

  /** Nombres de los roles de un usuario (ordenados). */
  async rolesDe(usuarioUri: string): Promise<string[]> {
    const id = Number(usuarioUri.split('/').pop());
    return (await this.listarRecurso('roles', { user: id })).map((r) => r.name).sort();
  }

  /** Cambia la contraseña de un usuario (restaurarla tras un test que la cambia). */
  async cambiarPassword(uri: string, password: string): Promise<void> {
    await this.ok(await this.ctx.patch(uri, { data: { password } }), `Cambiar contraseña de ${uri}`);
  }

  /** Comprueba si el correo y la contraseña dan un token válido (true) o 401 (false). */
  async credencialesValidas(email: string, password: string): Promise<boolean> {
    const r = await this.ctx.post('/backend/auth/tokens', {
      headers: { Authorization: 'Basic ' + Buffer.from(`${email}:${password}`).toString('base64') },
    });
    return r.ok();
  }

  /** Crea una organización y la borra al terminar (junto con lo que cuelgue de ella). */
  async crearOrganizacion(name: string): Promise<any> {
    const o = await this.crearRecurso('organizations', { name });
    this.limpiarOrganizacion(o.$uri);
    return o;
  }

  /**
   * Organización fija `E2E-Org-auxiliar` (la crea si no existe). La API no deja borrar organizaciones con ECOE
   * (ni archivadas), así que se reutiliza en vez de crear una nueva por ejecución.
   */
  async organizacionAuxiliar(): Promise<any> {
    const existente = (await this.listarRecurso('organizations')).find((o) => o.name === 'E2E-Org-auxiliar');
    return existente ?? this.crearRecurso('organizations', { name: 'E2E-Org-auxiliar' });
  }

  /** Registra el borrado de una organización (creada desde la pantalla). */
  limpiarOrganizacion(uri: string): void {
    this.registrar(`borrar organización ${uri}`, async () => {
      const r = await this.ctx.delete(uri);
      // La API no deja borrar una organización que tenga ECOE (ni archivadas) y no se puede archivar:
      // queda como resto (solo con `Conflict`), por lo que no se da por fallo del test.
      if (r.status() === 409) console.warn(`Aviso: la organización ${uri} no se puede borrar (tiene ECOE); queda como resto.`);
      else if (!r.ok() && r.status() !== 404) throw new Error(`Borrar ${uri} falló: ${r.status()}`);
    });
  }

  /** Crea una ECOE en otra organización (solo superadministrador). */
  async crearEcoeEn(org: string, nombre: string): Promise<Ecoe> {
    const r = await this.ok(
      await this.ctx.post(`${RAIZ}/ecoes`, { data: { name: nombre, organization: { $ref: org } } }),
      `Crear ECOE ${nombre}`,
    );
    const ecoe = aEcoe(await r.json());
    this.registrar(`archivar ECOE ${nombre}`, () => this.archivarEcoe(ecoe.id));
    return ecoe;
  }
}
