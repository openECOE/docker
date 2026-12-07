import { test, expect } from '../../fixtures';
import { ClienteApi } from '../../fixtures/api';
import { crearEcoeCompleta, crearRespuestas, type EcoeCompleta } from '../../fixtures/ecoeCompleta';
import { credenciales, EVALUADORES, type Quien } from '../../fixtures/evaluadores';
import { iniciarSesion } from '../../fixtures/pantalla';

// Sección 15 · permisos. Los dos evaluadores (sin rol y con rol `evaluator`) los crea `setup-evaluadores`; cada uno
// tiene permiso solo sobre la estación 1 de la ECOE del test. Los administradores se crean por la API.
// La API es la fuente de verdad del permiso: se comprueba con el cliente de cada usuario (token propio).

const RAIZ = '/backend/api/v1';
const QUIENES: Quien[] = ['sinRol', 'conRol'];
const SIN_SESION = { cookies: [], origins: [] };
// Un 404/403 esperado de la API aparece como error de consola del navegador (y la WebUI registra además el fallo
// de la carga de la ECOE y una promesa no controlada con el mismo motivo).
const CARGA_DENEGADA = /Failed to load resource|Potion tried to retrieve|Error fetching ECOE|Error no controlado/;

/** ECOE completa publicada con respuestas y, si se pide, con el evaluador con permiso solo sobre la estación 1. */
async function ecoeConPermiso(api: ClienteApi, nombre: (s: string) => string, quien?: Quien): Promise<EcoeCompleta> {
  const c = await crearEcoeCompleta(api, nombre('permisos'));
  if (quien) {
    const permiso = await api.asignarEvaluador(credenciales()[quien].uri, c.estacionIds[0]);
    api.registrar(`borrar el permiso de evaluación ${permiso.$uri}`, () => api.borrarRecurso(permiso.$uri));
  }
  await crearRespuestas(api, c);
  await api.publicarEcoe(c.ecoe.id);
  return c;
}

/** Cliente de la API con el token del evaluador. */
async function comoEvaluador(baseURL: string, quien: Quien): Promise<ClienteApi> {
  const { email, password } = credenciales()[quien];
  return ClienteApi.crear(baseURL, email, password);
}

/** Crea un administrador de organización (rol `administrator`) y devuelve su cliente de la API y sus credenciales. */
async function crearAdministrador(api: ClienteApi, baseURL: string) {
  const email = `e2e-admin-${Date.now().toString(36)}@e2e.test`;
  const password = 'E2e-' + Math.random().toString(36).slice(2) + 'Aa1';
  const usuario = await api.crearUsuario(email, password, undefined, ['administrator']);
  return { email, password, usuario, cliente: await ClienteApi.crear(baseURL, email, password) };
}

/** Genera un trabajo de la ECOE (informe) con el superadministrador y espera a que termine. */
async function crearTrabajo(api: ClienteApi, c: EcoeCompleta): Promise<any> {
  await api.crearRecurso('templates', { ecoe: c.ecoe.id, html: '<html><body><p>{{ name }}</p></body></html>' });
  expect((await api.peticiones.post(`${RAIZ}/ecoes/${c.ecoe.id}/results/report`)).ok()).toBe(true);
  const trabajos = async () => (await api.listarRecurso('jobs')).filter((j) => String(j.description).includes(c.ecoe.name));
  await expect.poll(async () => (await trabajos()).map((j) => j.complete), { timeout: 60_000 }).toEqual([true]);
  return (await trabajos())[0];
}

for (const quien of QUIENES) {
  const etiqueta = quien === 'sinRol' ? 'evaluador sin rol' : 'evaluador con rol `evaluator`';

  test.describe(`permisos · ${etiqueta}`, () => {
    test.use({ storageState: EVALUADORES[quien].estado });

    test('solo ve su estación al elegir qué evaluar', async ({ page, api, nombre }) => {
      const c = await ecoeConPermiso(api, nombre, quien);
      await api.publicarConCronometro(c.ecoe).catch(() => undefined);
      expect(await api.estacionesEvaluables(credenciales()[quien].uri)).toEqual([c.estacionIds[0]]);

      await page.goto(`/ecoe/${c.ecoe.id}/eval`);
      await expect(page.getByRole('heading', { name: /^T1 - \d\d:\d\d/ })).toBeVisible();
      await expect(page.getByText('Estación uno')).toBeVisible();
      await expect(page.getByText('Estación dos')).toHaveCount(0);
    });

    test('la API le deniega los resultados, los informes y los cambios de estado de la ECOE', async ({ api, nombre, baseURL }) => {
      const c = await ecoeConPermiso(api, nombre, quien);
      const ev = await comoEvaluador(baseURL!, quien);
      try {
        const p = ev.peticiones;
        for (const ruta of ['results', 'results-csv', 'results/item-score', 'results/variables']) {
          expect((await p.get(`${RAIZ}/ecoes/${c.ecoe.id}/${ruta}`)).status(), `GET ${ruta}`).toBe(403);
        }
        expect((await p.post(`${RAIZ}/ecoes/${c.ecoe.id}/results/report`)).status()).toBe(403);
        expect((await p.post(`${RAIZ}/ecoes/${c.ecoe.id}/draft`)).status()).toBe(403);
        // Archivar es DELETE sobre la ECOE.
        expect((await p.delete(`${RAIZ}/ecoes/${c.ecoe.id}`)).status()).toBe(403);
        expect((await p.patch(`${RAIZ}/ecoes/${c.ecoe.id}`, { data: { name: 'otro' } })).status()).toBe(403);
      } finally {
        await ev.cerrar();
      }
    });

    test('no ve usuarios ni roles ajenos y no puede tocarlos', async ({ api, nombre, baseURL }) => {
      await ecoeConPermiso(api, nombre, quien);
      const yo = credenciales()[quien];
      const ev = await comoEvaluador(baseURL!, quien);
      try {
        const p = ev.peticiones;
        const usuarios = await (await p.get(`${RAIZ}/users`)).json();
        expect(usuarios.map((u: any) => u.email)).toEqual([yo.email]);
        const otro = await api.usuarioActual();
        expect((await p.get(otro.$uri)).status()).toBe(404);
        expect((await p.patch(otro.$uri, { data: { name: 'hack' } })).status()).toBe(404);
        expect((await p.delete(otro.$uri)).status()).toBe(404);
        const roles = await (await p.get(`${RAIZ}/roles`)).json();
        expect(roles.every((r: any) => r.user?.$ref === yo.uri)).toBe(true);
      } finally {
        await ev.cerrar();
      }
    });

    test('solo puede guardar respuestas de su estación', async ({ api, nombre, baseURL }) => {
      const c = await ecoeConPermiso(api, nombre, quien);
      const ev = await comoEvaluador(baseURL!, quien);
      try {
        const p = ev.peticiones;
        const otraPregunta = (await api.listarRecurso('questions', { station: c.estacionIds[1] }))[0];
        const ajena = await p.post(`${RAIZ}/answers`, {
          data: {
            student: { $ref: c.estudiantes[0].$uri },
            station: { $ref: c.estaciones[1].$uri },
            question: { $ref: otraPregunta.$uri },
            answer_schema: JSON.stringify({ type: 'radio', selected: { id_option: 2, points: 1 } }),
            points: 1,
          },
        });
        expect(ajena.status()).toBe(403);
        const respuestaAjena = (await api.listarRecurso('answers', { station: c.estacionIds[1] }))[0];
        if (respuestaAjena) expect((await p.patch(respuestaAjena.$uri, { data: { points: 1 } })).status()).toBe(403);
        expect(await api.listarRecurso('answers', { station: c.estacionIds[1] })).toHaveLength(0);
      } finally {
        await ev.cerrar();
      }
    });

    test('la API solo le devuelve las respuestas de su estación', async ({ api, nombre, baseURL }) => {
      const c = await ecoeConPermiso(api, nombre, quien);
      const otraPregunta = (await api.listarRecurso('questions', { station: c.estacionIds[1] }))[0];
      await api.crearRecurso('answers', {
        student: { $ref: c.estudiantes[0].$uri },
        station: { $ref: c.estaciones[1].$uri },
        question: { $ref: otraPregunta.$uri },
        answer_schema: JSON.stringify({ type: 'radio', selected: { id_option: 2, points: 1 } }),
        points: 1,
      });
      const ev = await comoEvaluador(baseURL!, quien);
      try {
        const respuestas = await (await ev.peticiones.get(`${RAIZ}/answers`)).json();
        expect([...new Set(respuestas.map((r: any) => r.station.$ref))]).toEqual([c.estaciones[0].$uri]);
      } finally {
        await ev.cerrar();
      }
    });

    if (quien === 'sinRol') {
      test('no ve los trabajos (informes y CSV) de otros usuarios ni los descarga', async ({ api, nombre, baseURL }) => {
        const c = await ecoeConPermiso(api, nombre, quien);
        const trabajo = await crearTrabajo(api, c);
        const ev = await comoEvaluador(baseURL!, quien);
        try {
          expect(await (await ev.peticiones.get(`${RAIZ}/jobs`)).json()).toEqual([]);
          expect((await ev.peticiones.get(`${RAIZ}/jobs/${String(trabajo.$uri).split('/').pop()}`)).ok()).toBe(false);
          expect((await ev.peticiones.get(`${trabajo.$uri}/download`)).ok()).toBe(false);
        } finally {
          await ev.cerrar();
        }
      });
    } else {
      test('no ve los trabajos (informes y CSV) de otros usuarios ni los descarga', async ({ api, nombre, baseURL }) => {
        const c = await ecoeConPermiso(api, nombre, quien);
        const trabajo = await crearTrabajo(api, c);
        const ev = await comoEvaluador(baseURL!, quien);
        try {
          expect(await (await ev.peticiones.get(`${RAIZ}/jobs`)).json()).toEqual([]);
          expect((await ev.peticiones.get(`${trabajo.$uri}/download`)).ok()).toBe(false);
        } finally {
          await ev.cerrar();
        }
      });
    }

    test('las rutas de administración redirigen al evaluador a la lista de ECOE sin enseñar sus datos', async ({ page, api, nombre, permitirConsola }) => {
      permitirConsola(CARGA_DENEGADA);
      // Sin permiso sobre la ECOE: ni siquiera la ve.
      const c = await ecoeConPermiso(api, nombre);
      // Panel de control: los usuarios y las organizaciones devuelven a la lista de ECOE.
      for (const ruta of ['users', 'organizations']) {
        await page.goto(`/control-panel/${ruta}`);
        await expect(page).toHaveURL(/\/ecoe$/);
      }
      // Pantallas de administración de la ECOE: la guarda devuelve al evaluador a /ecoe antes de pedir la ECOE y no se
      // ve ningún dato suyo.
      for (const ruta of ['admin', 'admin/stations', 'admin/students', 'results', 'results/grades']) {
        await page.goto(`/ecoe/${c.ecoe.id}/${ruta}`);
        await expect(page).toHaveURL(/\/ecoe$/);
        await expect(page.getByText(c.ecoe.name)).toHaveCount(0);
        await expect(page.getByText('Alonso')).toHaveCount(0);
      }
    });
  });
}

test.describe('permisos · administrador de organización', () => {
  test('gestiona su organización pero no ve ni toca las ECOE de otra', async ({ api, nombre, baseURL }) => {
    const propia = await ecoeConPermiso(api, nombre);
    const otraOrg = await api.organizacionAuxiliar();
    const ajena = await api.crearEcoeEn(otraOrg.$uri, nombre('permisos-ajena'));
    const admin = await crearAdministrador(api, baseURL!);
    try {
      const p = admin.cliente.peticiones;
      const ecoes = await (await p.get(`${RAIZ}/ecoes`)).json();
      expect(ecoes.map((e: any) => e.name)).toContain(propia.ecoe.name);
      expect(ecoes.map((e: any) => e.name)).not.toContain(ajena.name);
      expect((await p.get(`${RAIZ}/ecoes/${propia.ecoe.id}/results`)).status()).toBe(200);

      // Lo de la otra organización no existe para él.
      expect((await p.get(`${RAIZ}/ecoes/${ajena.id}`)).status()).toBe(404);
      expect((await p.get(`${RAIZ}/ecoes/${ajena.id}/results`)).status()).toBe(404);
      expect((await p.patch(`${RAIZ}/ecoes/${ajena.id}`, { data: { name: 'hack' } })).status()).toBe(404);
      expect((await p.delete(`${RAIZ}/ecoes/${ajena.id}`)).status()).toBe(404);
      const areas = await p.post(`${RAIZ}/areas`, { data: { name: 'hack', code: 'h', ecoe: { $ref: ajena.uri } } });
      expect(areas.status()).toBe(404);
      const estaciones = await api.listarRecurso('stations', { ecoe: ajena.id });
      expect(estaciones).toHaveLength(0);
    } finally {
      await admin.cliente.cerrar();
    }
  });

  test('no gestiona organizaciones: la API devuelve 403 y la pantalla no ofrece cambiarlas', async ({ page, browser, baseURL, api }) => {
    const otraOrg = await api.organizacionAuxiliar();
    const admin = await crearAdministrador(api, baseURL!);
    try {
      const p = admin.cliente.peticiones;
      expect((await p.post(`${RAIZ}/organizations`, { data: { name: 'E2E-no-debe-existir' } })).status()).toBe(403);
      expect([403, 404]).toContain((await p.patch(otraOrg.$uri, { data: { name: 'hack' } })).status());
      expect([403, 404]).toContain((await p.delete(otraOrg.$uri)).status());
      expect((await api.listarRecurso('organizations')).some((o) => o.name === 'E2E-no-debe-existir')).toBe(false);
    } finally {
      await admin.cliente.cerrar();
    }

    const contexto = await browser.newContext({ baseURL, ignoreHTTPSErrors: true, storageState: SIN_SESION });
    try {
      const otra = await contexto.newPage();
      await iniciarSesion(otra, admin.email, admin.password);
      await expect(otra.getByTestId('cambiar-organizacion')).toHaveCount(0);
      await otra.goto('/control-panel/organizations');
      await expect(otra).toHaveURL(/\/ecoe$/);
    } finally {
      await contexto.close();
    }
  });

  test('no puede crear ECOE en otra organización', async ({ api, nombre, baseURL }) => {
    const otraOrg = await api.organizacionAuxiliar();
    const admin = await crearAdministrador(api, baseURL!);
    try {
      const hack = nombre('permisos-hack');
      const r = await admin.cliente.peticiones.post(`${RAIZ}/ecoes`, { data: { name: hack, organization: { $ref: otraOrg.$uri } } });
      expect([403, 404]).toContain(r.status());
      expect((await api.listarRecurso('ecoes', { name: hack })).length).toBe(0);
    } finally {
      await admin.cliente.cerrar();
    }
  });

  test('no puede ver, crear ni modificar usuarios de otra organización', async ({ api, nombre, baseURL }) => {
    const otraOrg = await api.organizacionAuxiliar();
    const ajeno = await api.crearUsuario(`${nombre('permisos')}@e2e.test`.toLowerCase(), 'E2e-Aa1-' + Date.now(), otraOrg.$uri);
    const admin = await crearAdministrador(api, baseURL!);
    try {
      const p = admin.cliente.peticiones;
      expect([403, 404]).toContain((await p.get(ajeno.$uri)).status());
      expect([403, 404]).toContain((await p.patch(ajeno.$uri, { data: { name: 'hack' } })).status());
    } finally {
      await admin.cliente.cerrar();
    }
  });

  test('no puede darse el rol de superadministrador', async ({ api, nombre, baseURL }) => {
    const admin = await crearAdministrador(api, baseURL!);
    try {
      const p = admin.cliente.peticiones;
      const id = Number(String(admin.usuario.$uri).split('/').pop());
      expect((await p.post(`${RAIZ}/roles`, { data: { name: 'superadmin', user: id } })).status()).toBe(403);
      const yo = await (await p.get(`${RAIZ}/users/me`)).json();
      expect(yo.is_superadmin).not.toBe(true);
      const org = await p.post(`${RAIZ}/organizations`, { data: { name: nombre('permisos-org') } });
      try {
        expect(org.status()).toBe(403);
      } finally {
        if (org.ok()) await api.borrarRecurso((await org.json()).$uri);
      }
    } finally {
      await admin.cliente.cerrar();
    }
  });

  test('puede dar el rol de administrador a un usuario de su organización', async ({ api, nombre, baseURL }) => {
    const admin = await crearAdministrador(api, baseURL!);
    try {
      const propio = await api.crearUsuario(`${nombre('permisos')}@e2e.test`.toLowerCase(), 'E2e-Aa1-' + Date.now());
      const id = Number(String(propio.$uri).split('/').pop());
      const r = await admin.cliente.peticiones.post(`${RAIZ}/roles`, { data: { name: 'administrator', user: id } });
      expect(r.ok()).toBe(true);
      // Se borra con el superadministrador antes de borrar el usuario.
      await api.borrarRecurso((await r.json()).$uri);
    } finally {
      await admin.cliente.cerrar();
    }
  });

  test('no puede modificar ni borrar a un superadministrador de su organización', async ({ api, baseURL }) => {
    const superadmin = await api.usuarioActual();
    const admin = await crearAdministrador(api, baseURL!);
    try {
      // Misma organización que el superadministrador de la batería.
      expect((await (await admin.cliente.peticiones.get(`${RAIZ}/users/me`)).json()).organization.$ref).toBe(superadmin.organization.$ref);
      const p = admin.cliente.peticiones;
      const idSuper = Number(String(superadmin.$uri).split('/').pop());
      const idAdmin = Number(String(admin.usuario.$uri).split('/').pop());
      try {
        expect((await p.patch(superadmin.$uri, { data: { name: 'x' } })).status()).toBe(403);
        expect((await p.delete(superadmin.$uri)).status()).toBe(403);
        const permiso = await p.post(`${RAIZ}/permissions`, { data: { name: 'manage', object: 'users', id_object: idSuper, user: idAdmin } });
        expect(permiso.status()).toBe(403);
        if (permiso.ok()) await api.borrarRecurso((await permiso.json()).$uri);
      } finally {
        // Solo el nombre se toca en el test; se restaura por si la API lo hubiera aplicado.
        const actual = await (await api.peticiones.get(superadmin.$uri)).json();
        if (actual.name !== superadmin.name) await api.peticiones.patch(superadmin.$uri, { data: { name: superadmin.name } });
      }
    } finally {
      await admin.cliente.cerrar();
    }
  });

  test('no puede quedarse roles ajenos por la relación de usuario', async ({ api, baseURL }) => {
    const superadmin = await api.usuarioActual();
    const roles = await (await api.peticiones.get(`${superadmin.$uri}/roles`)).json();
    expect(roles.length).toBeGreaterThan(0);
    const rol = roles[0];
    expect(String(rol.$ref)).toMatch(/\/roles\/\d+$/);
    const admin = await crearAdministrador(api, baseURL!);
    try {
      const p = admin.cliente.peticiones;
      const r = await p.post(`${admin.usuario.$uri}/roles`, { data: { $ref: rol.$ref } });
      expect(r.ok()).toBe(false);
      // El rol sigue siendo del superadministrador y el administrador no es superadministrador.
      expect((await (await api.peticiones.get(rol.$ref)).json()).user.$ref).toBe(superadmin.$uri);
      expect((await (await p.get(`${RAIZ}/users/me`)).json()).is_superadmin).not.toBe(true);
    } finally {
      await admin.cliente.cerrar();
    }
  });
});

test.describe('permisos · superadministrador', () => {
  test('crea y ve ECOE de otra organización y las organizaciones y usuarios ajenos', async ({ api, nombre }) => {
    const otraOrg = await api.organizacionAuxiliar();
    const ajena = await api.crearEcoeEn(otraOrg.$uri, nombre('permisos-ajena'));
    const ajeno = await api.crearUsuario(`${nombre('permisos')}@e2e.test`.toLowerCase(), 'E2e-Aa1-' + Date.now(), otraOrg.$uri);

    // Ve las dos organizaciones y puede leer lo de la otra.
    const organizaciones = (await api.listarRecurso('organizations')).map((o) => o.name);
    expect(organizaciones).toEqual(expect.arrayContaining([await api.nombreOrganizacionActual(), otraOrg.name]));
    expect((await api.peticiones.get(`${RAIZ}/ecoes/${ajena.id}`)).status()).toBe(200);
    expect((await api.peticiones.get(ajeno.$uri)).status()).toBe(200);
    // Y modificar: usuarios ajenos y organizaciones.
    expect((await api.peticiones.patch(ajeno.$uri, { data: { name: 'Cambiado' } })).status()).toBe(200);
    const nueva = await api.crearOrganizacion(nombre('permisos-org'));
    expect((await api.peticiones.get(nueva.$uri)).status()).toBe(200);
  });

  test('la pantalla ofrece cambiar de organización y enseña las ECOE de la otra', async ({ page, api, nombre }) => {
    // Cambiar de organización se guarda en el servidor: se devuelve al usuario a la suya al terminar.
    api.restaurarOrganizacionAlTerminar(await api.organizacionActual());
    const otraOrg = await api.organizacionAuxiliar();
    const ajena = await api.crearEcoeEn(otraOrg.$uri, nombre('permisos-ajena'));

    await page.goto('/ecoe');
    await page.getByTestId('cambiar-organizacion').click();
    await page.locator('.ant-dropdown').getByText(otraOrg.name, { exact: true }).click();
    await expect(page.getByText(ajena.name)).toBeVisible();
    // Y accede al panel de organizaciones.
    await page.goto('/control-panel/organizations');
    await expect(page).toHaveURL(/\/control-panel\/organizations$/);
    await expect(page.getByRole('row').filter({ hasText: otraOrg.name })).toBeVisible();
  });
});

test.describe('permisos · solo ve su organización', () => {
  for (const quien of QUIENES) {
    test(`el evaluador (${quien}) lista solo su organización`, async ({ api, baseURL }) => {
      await api.organizacionAuxiliar();
      const ev = await comoEvaluador(baseURL!, quien);
      try {
        const organizaciones = await (await ev.peticiones.get(`${RAIZ}/organizations`)).json();
        expect(organizaciones).toHaveLength(1);
        expect(organizaciones[0].$uri).toBe(await ev.organizacionActual());
      } finally {
        await ev.cerrar();
      }
    });
  }
});

test.describe('permisos · cronómetro desde fuera', () => {
  test.use({ storageState: SIN_SESION });

  test('el control del cronómetro no es accesible sin sesión', async ({ playwright, baseURL }) => {
    const peticiones = await playwright.request.newContext({ baseURL, ignoreHTTPSErrors: true });
    try {
      expect((await peticiones.post('/chrono/load', { data: { ecoe: { id: 1 }, tfc: null } })).status(), 'POST load').toBe(404);
      expect((await peticiones.get('/chrono/admin')).status(), 'GET admin').toBe(404);
      expect((await peticiones.get('/chrono/1/1')).status(), 'GET 1/1').toBe(404);
      expect((await peticiones.post('/chrono/start/1')).status(), 'POST start').toBe(404);
      expect((await peticiones.post('/chrono/configurations', { data: {} })).status(), 'POST configurations').toBe(404);
    } finally {
      await peticiones.dispose();
    }
  });

  test('las configuraciones siguen siendo públicas', async ({ playwright, baseURL }) => {
    const peticiones = await playwright.request.newContext({ baseURL, ignoreHTTPSErrors: true });
    try {
      expect((await peticiones.get('/chrono/configurations')).status()).toBe(200);
    } finally {
      await peticiones.dispose();
    }
  });
});
