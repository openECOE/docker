import { APIRequestContext, APIResponse, request } from '@playwright/test';
import { FORMATO_E2E, generarNombre } from './nombre';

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
 * en orden inverso y aunque el test falle. Las ECOE se archivan (`DELETE /ecoes/<id>`) y después se borran
 * definitivamente (`DELETE /ecoes/archive/<id>`, F27). Contra una API sin F27 (404/405) se quedan archivadas.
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

  /** ¿El usuario de la sesión es superadministrador? (campo `is_superadmin` o rol `superadmin` de `users/me`). */
  async esSuperadmin(): Promise<boolean> {
    const yo = await this.usuarioActual();
    if (yo.is_superadmin === true) return true;
    return (await this.rolesDe(yo.$uri)).includes('superadmin');
  }

  /** Nombre de la organización activa del usuario de la sesión. */
  async nombreOrganizacionActual(): Promise<string> {
    return (await this.leerRecurso(await this.organizacionActual())).name;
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
  private async todasLasPaginas(ruta: string, accion: string, hasta?: (todos: any[]) => boolean): Promise<any[]> {
    const POR_PAGINA = 200;
    const todos: any[] = [];
    for (let pagina = 1; ; pagina++) {
      const sep = ruta.includes('?') ? '&' : '?';
      const r = await this.ctx.get(`${ruta}${sep}page=${pagina}&per_page=${POR_PAGINA}`);
      if (r.status() === 404 && pagina > 1) return todos;
      await this.ok(r, accion);
      const datos: any[] = await r.json();
      todos.push(...datos);
      if (hasta?.(todos)) return todos;
      const total = Number(r.headers()['x-total-count']);
      if (datos.length < POR_PAGINA || (Number.isFinite(total) && todos.length >= total)) return todos;
    }
  }

  async listarEcoes(): Promise<Ecoe[]> {
    return (await this.todasLasPaginas(`${RAIZ}/ecoes`, 'Listar ECOE')).map(aEcoe);
  }

  /** ECOE activas (no archivadas) de la organización activa del usuario de la sesión: las que muestra la portada. */
  async listarEcoesDeMiOrganizacion(): Promise<Ecoe[]> {
    const org = await this.organizacionActual();
    const todas = await this.todasLasPaginas(`${RAIZ}/ecoes`, 'Listar ECOE');
    return todas.filter((e) => e.organization?.$ref === org).map(aEcoe);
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
    this.registrar(`borrar ECOE ${nombre}`, async () => {
      const e = await this.ecoePorNombre(nombre);
      if (e) await this.descartarEcoe(e);
    });
  }

  /**
   * Crea `cantidad` ECOE con nombres `<prefijo>-NNN` (en paralelo, de 10 en 10) y, si `archivar`, las archiva.
   * La limpieza es una sola: al terminar archiva y borra definitivamente las que tengan ese prefijo.
   */
  async crearEcoesEnLote(prefijo: string, cantidad: number, archivar = false): Promise<Ecoe[]> {
    const org = await this.organizacionActual();
    this.registrar(`borrar las ECOE «${prefijo}-…»`, async () => {
      const propias = (x: Ecoe) => x.name?.startsWith(`${prefijo}-`);
      const todas = [...(await this.listarEcoes()).filter(propias), ...(await this.listarArchivadas()).filter(propias)];
      await this.enLotes(todas, 10, (e) => this.descartarEcoe(e));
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

  /** Archiva (no borra). Si está publicada, la pasa antes a borrador. */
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

  /** Si la API tiene el borrado definitivo (F27). Se descubre con el primer 404/405 y deja de intentarse. */
  private static borradoDefinitivo = true;

  /**
   * Borra definitivamente una ECOE ARCHIVADA (`DELETE /ecoes/archive/<id>`). Devuelve la respuesta sin lanzar.
   */
  async borrarDefinitivamente(id: number): Promise<APIResponse> {
    return this.ctx.delete(`${RAIZ}/ecoes/archive/${id}`);
  }

  /**
   * Limpieza de una ECOE: la archiva si hace falta y la borra definitivamente. Si la API no tiene el borrado
   * (404/405: sin F27) se queda archivada, sin fallar. Un 409 por trabajo en curso se reintenta unos segundos
   * (salvo con `reintentar = false`).
   */
  async descartarEcoe(e: { id: number; status: Ecoe['status'] }, reintentar = true): Promise<void> {
    if (e.status !== 'ARCHIVED') await this.archivarEcoe(e.id);
    if (!ClienteApi.borradoDefinitivo) return;
    for (let intento = 0; ; intento++) {
      const r = await this.borrarDefinitivamente(e.id);
      if (r.ok()) return;
      // Sin F27 la ruta no existe (404 con la ECOE archivada que acabamos de comprobar) o no admite DELETE (405).
      if (r.status() === 405 || r.status() === 404) {
        if (r.status() === 405 || (await this.ctx.get(`${RAIZ}/ecoes/archive/${e.id}`)).ok()) ClienteApi.borradoDefinitivo = false;
        return;
      }
      if (r.status() === 409 && (await r.text()).includes('trabajo en curso') && reintentar && intento < 15) {
        await new Promise((x) => setTimeout(x, 2000));
        continue;
      }
      throw new Error(`Borrar definitivamente la ECOE ${e.id} falló: ${r.status()} ${await r.text()}`);
    }
  }

  /** Ejecuta `fn` sobre los elementos de `n` en `n`, en paralelo dentro de cada tanda. */
  private async enLotes<T>(items: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
    for (let i = 0; i < items.length; i += n) await Promise.all(items.slice(i, i + n).map(fn));
  }

  /**
   * ¿Tiene la API el borrado definitivo (F27)? Lo prueba con una ECOE propia: la crea, la archiva y la borra.
   * Sin F27 (404/405) la ECOE queda archivada y la limpieza del test la deja así.
   */
  async tieneBorradoDefinitivo(): Promise<boolean> {
    const ecoe = await this.crearEcoe(generarNombre('f27'));
    await this.archivarEcoe(ecoe.id);
    const r = await this.borrarDefinitivamente(ecoe.id);
    const tiene = r.status() !== 404 && r.status() !== 405;
    if (!tiene) ClienteApi.borradoDefinitivo = false;
    return tiene;
  }

  /**
   * Limpia lo que hayan dejado ejecuciones anteriores, solo en la organización de la sesión y solo con el formato
   * de nombre de la batería (`E2E-AAAAMMDD-HHMMSS-…`): archiva las ECOE activas y borra definitivamente las
   * archivadas (como mucho `MAX_BORRADAS` por pasada, para no alargar el arranque; sin paginar el resto).
   * Un fallo en una ECOE se avisa y se sigue; no reintenta los 409. Devuelve cuántas activas ha archivado.
   */
  async limpiarRestos(): Promise<number> {
    const MAX_BORRADAS = 200;
    const org = await this.organizacionActual();
    const propia = (e: any) => e.organization?.$ref === org && FORMATO_E2E.test(e.name ?? '');
    const avisar = (e: Ecoe, accion: string) => (err: unknown) =>
      console.warn(`Aviso: no se pudo ${accion} la ECOE ${e.id} «${e.name}»: ${(err as Error).message}`);

    const restos = (await this.todasLasPaginas(`${RAIZ}/ecoes`, 'Listar ECOE')).filter(propia).map(aEcoe);
    let archivadas = 0;
    for (const e of restos) {
      try {
        await this.archivarEcoe(e.id);
        archivadas++;
      } catch (err) {
        avisar(e, 'archivar')(err);
      }
    }
    const viejas = (
      await this.todasLasPaginas(
        `${RAIZ}/ecoes/archive`,
        'Listar ECOE archivadas',
        (todos) => todos.filter(propia).length >= MAX_BORRADAS,
      )
    )
      .filter(propia)
      .slice(0, MAX_BORRADAS)
      .map(aEcoe);
    await this.enLotes(viejas, 5, (e) => this.descartarEcoe(e, false).catch(avisar(e, 'borrar')));
    return archivadas;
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

  // Los hijos de una ECOE (áreas, estaciones, bloques, preguntas) se van con ella al borrarla (o quedan archivados
  // con ella si la API no tiene F27): no necesitan limpieza propia. Solo usuarios y organizaciones, que son externos a la ECOE, se borran.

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

  /** Fase del cronograma con su `schedule` (los eventos «Iniciar» y «Fin» los crea la pantalla, no la API). */
  async crearFase(ecoe: Ecoe, name: string, order: number, durationSeg: number): Promise<any> {
    const stage = await this.crearRecurso('stages', { ecoe: { $ref: ecoe.uri }, name, order, duration: durationSeg });
    const schedule = await this.crearRecurso('schedules', { ecoe: { $ref: ecoe.uri }, stage: { $ref: stage.$uri } });
    return { ...stage, schedule };
  }

  async crearEvento(
    fase: { schedule: { $uri: string } },
    time: number,
    text: string,
    sound: string | null = null,
    isCountdown = false,
  ): Promise<any> {
    return this.crearRecurso('events', {
      schedule: { $ref: fase.schedule.$uri },
      time,
      text,
      sound,
      is_countdown: isCountdown,
    });
  }

  async crearEstudiante(ecoe: Ecoe, name: string, surnames: string, dni: string | null): Promise<any> {
    return this.crearRecurso('students', { ecoe: { $ref: ecoe.uri }, name, surnames, dni });
  }

  /** Crea `datos.length` estudiantes en paralelo (de 20 en 20); devuelve los creados en el mismo orden. */
  async crearEstudiantes(ecoe: Ecoe, datos: Array<{ name: string; surnames: string; dni: string | null }>): Promise<any[]> {
    const creados: any[] = [];
    for (let i = 0; i < datos.length; i += 20) {
      creados.push(
        ...(await Promise.all(datos.slice(i, i + 20).map((d) => this.crearEstudiante(ecoe, d.name, d.surnames, d.dni)))),
      );
    }
    return creados;
  }

  async crearRonda(ecoe: Ecoe, round_code: string, description: string): Promise<any> {
    return this.crearRecurso('rounds', { ecoe: { $ref: ecoe.uri }, round_code, description });
  }

  async crearTurno(ecoe: Ecoe, shift_code: string, inicio: Date): Promise<any> {
    return this.crearRecurso('shifts', {
      ecoe: { $ref: ecoe.uri },
      shift_code,
      time_start: { $date: inicio.getTime() },
    });
  }

  /** Planificador = pareja ronda × turno (grupo de estudiantes). */
  async crearPlanificador(ronda: { $uri: string }, turno: { $uri: string }): Promise<any> {
    return this.crearRecurso('planners', { round: { $ref: ronda.$uri }, shift: { $ref: turno.$uri } });
  }

  /** Asigna o quita (planner = null) estudiantes a un planificador, por URI. */
  async asignarEstudiante(estudiante: { $uri: string }, planner: { $uri: string } | null, orden: number | null): Promise<void> {
    await this.ok(
      await this.ctx.patch(estudiante.$uri, {
        data: { planner: planner ? { $ref: planner.$uri } : null, planner_order: orden },
      }),
      `Asignar ${estudiante.$uri}`,
    );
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

  /** Permisos de evaluación (`evaluate` sobre estaciones) de un usuario: ids de estación, ordenados. */
  async estacionesEvaluables(usuarioUri: string): Promise<number[]> {
    const id = Number(usuarioUri.split('/').pop());
    return (await this.listarRecurso('permissions', { user: id }))
      .filter((p) => p.name === 'evaluate' && p.object === 'stations')
      .map((p) => p.id_object as number)
      .sort((a, b) => a - b);
  }

  /** Da permiso de evaluar una estación a un usuario (como lo hace la pantalla de evaluadores). */
  async asignarEvaluador(usuarioUri: string, estacionId: number): Promise<any> {
    return this.crearRecurso('permissions', {
      user: { $ref: usuarioUri },
      name: 'evaluate',
      id_object: estacionId,
      object: 'stations',
    });
  }

  // ------------------------------------------------ cronómetro

  /** Llamada del cronómetro de la ECOE (`start`, `play`, `pause`, `abort`, `loop`); devuelve la respuesta sin lanzar. */
  async cronometro(ecoeId: number, accion: 'start' | 'play' | 'pause' | 'abort' | 'loop', data?: object): Promise<APIResponse> {
    return this.ctx.post(`${RAIZ}/ecoes/${ecoeId}/${accion}`, data ? { data } : {});
  }

  /** Estado de cada ronda (`CREATED`, `RUNNING`, `PAUSED`, `FINISHED`, `ABORTED`) según el cronómetro: `{ <idRonda>: estado }`. */
  async estadoRondas(ecoeId: number): Promise<Record<string, string>> {
    const r = await this.ctx.get('/chrono/rounds-status/' + ecoeId);
    return r.ok() ? r.json() : {};
  }

  /**
   * Registra que, al terminar el test, se aborte el cronómetro de la ECOE antes de archivarla (la limpieza se
   * ejecuta en orden inverso: llamar a esto DESPUÉS de crear la ECOE). Si no, una ronda en marcha impide archivarla.
   */
  abortarCronometroAlTerminar(ecoe: Ecoe): void {
    this.registrar(`abortar el cronómetro de la ECOE ${ecoe.id}`, async () => {
      await this.ctx.post(`${RAIZ}/ecoes/${ecoe.id}/abort`);
    });
  }

  /** Publica la ECOE (carga su configuración en el cronómetro) y registra que se aborte el cronómetro al terminar. */
  async publicarConCronometro(ecoe: Ecoe): Promise<void> {
    await this.publicarEcoe(ecoe.id);
    this.abortarCronometroAlTerminar(ecoe);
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
    // El test puede haberla archivado o borrado ya: se mira cómo está al terminar.
    this.registrar(`borrar ECOE ${nombre}`, async () => {
      if ((await this.ctx.get(`${RAIZ}/ecoes/archive/${ecoe.id}`)).ok()) return this.descartarEcoe({ id: ecoe.id, status: 'ARCHIVED' });
      const activa = await this.ctx.get(`${RAIZ}/ecoes/${ecoe.id}`);
      if (activa.ok()) await this.descartarEcoe({ id: ecoe.id, status: (await activa.json()).status });
    });
    return ecoe;
  }
}
