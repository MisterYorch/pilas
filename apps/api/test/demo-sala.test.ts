import { randomUUID } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';
import { bomba, corte, generarLibro } from '../../../fixtures/sinteticos/guion-demo/libro.js';
import { SesionV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/database.js';

const noche = '2026-02-20';
const empresa = 'Empresa Nube';
type App = ReturnType<typeof createApp>;

async function sesion(app: App, actor: 'supervisor' | 'mantenedor') {
  const respuesta = await app.request('/v2/sesion', { headers: { 'X-Actor-Id': actor } });
  expect(respuesta.status).toBe(200);
  const datos = SesionV2Schema.parse(await respuesta.json());
  return { datos, headers: {
    'X-Actor-Id': actor, 'X-Servidor-Id': datos.servidorId, 'X-Revision-Permisos': datos.revisionPermisos,
  } };
}

async function importar(app: App, empresaBomba = empresa) {
  const { headers } = await sesion(app, 'supervisor');
  const archivo = new FormData();
  archivo.set('archivo', new Blob([new Uint8Array(await generarLibro({ fecha: noche, empresa: empresaBomba }))]), 'sala-inventada.xlsx');
  archivo.set('id', randomUUID());
  archivo.set('versionPlantilla', '1');
  const previa = await app.request('/v2/importaciones', { method: 'POST', headers, body: archivo });
  expect(previa.status).toBe(201);
  const { id, revision } = await previa.json();
  const aplicada = await app.request(`/v2/importaciones/${id}/aplicar`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ revision }),
  });
  expect(aplicada.status).toBe(200);
}

afterEach(() => vi.unstubAllEnvs());

test.each([
  { configurada: undefined, propia: bomba, ajena: corte },
  { configurada: corte.empresa, propia: corte, ajena: bomba },
])('Línea y el tablero se limitan a $propia.empresa', async ({ configurada, propia, ajena }) => {
  vi.stubEnv('PILAS_EMPRESA_MANTENEDOR', configurada);
  vi.stubEnv('PILAS_NOCHE_DEMO', noche);
  const db = openDatabase(':memory:');
  try {
    const app = createApp(db);
    await importar(app, bomba.empresa);
    const supervisor = await sesion(app, 'supervisor');
    const completa = await app.request('/noche', { headers: supervisor.headers });
    expect(completa.status).toBe(200);
    expect(await completa.json()).toMatchObject({ fecha: noche, resumen: { trabajos: 2, empresas: 2, conflictos: 1 } });

    const { datos, headers } = await sesion(app, 'mantenedor');
    if (configurada) expect(datos.empresaMantenedor).toBe(propia.empresa);
    else expect(datos).not.toHaveProperty('empresaMantenedor');
    const respuesta = await app.request('/noche', { headers });
    expect(respuesta.status).toBe(200);
    expect(await respuesta.json()).toMatchObject({
      fecha: noche, empresas: [propia.empresa], conflictos: [],
      trabajos: [expect.objectContaining({ numeroIot: propia.iot })],
      resumen: { trabajos: 1, trabajosVisibles: 1, empresas: 1, conflictos: 0 },
    });

    const filtrada = await app.request(`/noche?${new URLSearchParams({ empresa: ajena.empresa })}`, { headers });
    expect(filtrada.status).toBe(200);
    expect(await filtrada.json()).toMatchObject({ empresas: [propia.empresa], trabajos: [], conflictos: [] });

    for (const consulta of ['', `?desde=${noche}`]) {
      const tablero = await app.request(`/v2/tablero${consulta}`, { headers });
      expect(tablero.status).toBe(200);
      expect(await tablero.json()).toMatchObject({
        desde: noche,
        trabajos: [expect.objectContaining({ referencia: propia.iot, empresa: propia.empresa, conflictos: [] })],
      });
    }
  } finally {
    db.close();
  }
});

test('inscribe la empresa en una base existente y cambia la revisión solo cuando cambia el alcance', async () => {
  vi.stubEnv('PILAS_EMPRESA_MANTENEDOR', undefined);
  const db = openDatabase(':memory:');
  try {
    const inicial = createApp(db);
    await importar(inicial);
    const anterior = await sesion(inicial, 'mantenedor');
    expect(anterior.datos.actor.empresa).toBe('empresa ficticia');
    vi.stubEnv('PILAS_EMPRESA_MANTENEDOR', '  Empresa Nube  ');
    const app = createApp(db);
    const { datos, headers } = await sesion(app, 'mantenedor');
    expect(datos.actor.empresa).toBe('empresa nube');
    expect(datos).toMatchObject({ empresaMantenedor: empresa });
    expect(datos.revisionPermisos).not.toBe(anterior.datos.revisionPermisos);
    expect((await app.request('/v2/eventos', { headers: anterior.headers })).status).toBe(409);
    expect((await sesion(createApp(db), 'mantenedor')).datos.revisionPermisos).toBe(datos.revisionPermisos);

    const supervisor = await sesion(app, 'supervisor');
    const respuesta = await app.request(`/v2/tablero?desde=${noche}`, { headers: supervisor.headers });
    const { trabajos } = await respuesta.json() as { trabajos: Array<{ id: string; empresa: string }> };
    const propio = trabajos.find((trabajo) => trabajo.empresa === empresa)!;
    const ajeno = trabajos.find((trabajo) => trabajo.empresa === corte.empresa)!;
    expect((await app.request(`/v2/intervenciones/${propio.id}`, { headers })).status).toBe(200);
    expect((await app.request(`/v2/intervenciones/${ajeno.id}`, { headers })).status).toBe(404);
    const escrituraAjena = await app.request('/v2/eventos', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(), dispositivoId: randomUUID(), intervencionId: ajeno.id, versionBase: 1,
        capturadoEnDispositivo: new Date().toISOString(), tipo: 'intervencion-iniciada', datos: {},
      }),
    });
    expect(escrituraAjena.status).toBe(404);
    const cambios = await (await app.request('/v2/eventos', { headers })).json();
    expect(cambios.eventos.map(({ intervencionId }: { intervencionId: string }) => intervencionId)).toEqual([propio.id]);

    vi.stubEnv('PILAS_EMPRESA_MANTENEDOR', undefined);
    const restaurada = await sesion(createApp(db), 'mantenedor');
    expect(restaurada.datos.actor.empresa).toBe('empresa ficticia');
    expect(restaurada.datos.revisionPermisos).not.toBe(datos.revisionPermisos);
    expect(restaurada.datos.revisionPermisos).not.toBe(anterior.datos.revisionPermisos);
  } finally {
    db.close();
  }
});

test('ancla la fecha inicial del tablero, Línea y avisos sin cambiar las marcas del registro', async () => {
  vi.stubEnv('PILAS_NOCHE_DEMO', noche);
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T20:00:00Z') });
  const db = openDatabase(':memory:');
  try {
    const app = createApp(db);
    await importar(app);
    const { datos, headers } = await sesion(app, 'supervisor');
    expect(datos).toMatchObject({ nocheDemo: noche });
    expect(await (await app.request('/v2/tablero', { headers })).json()).toMatchObject({
      desde: noche, hasta: '2026-02-21', generadoEn: '2026-12-10T20:00:00.000Z', trabajos: { length: 2 },
    });
    const linea = await (await app.request('/noche')).json();
    expect(linea).toMatchObject({ fecha: noche, conflictos: [expect.objectContaining({
      reglas: expect.arrayContaining([expect.objectContaining({ reglaId: 'R01' })]),
    })] });
    expect(await (await app.request('/noche?fecha=2026-02-21')).json()).toMatchObject({ fecha: '2026-02-21', trabajos: [] });
    expect(await (await app.request('/v2/tablero?desde=2026-02-21', { headers })).json()).toMatchObject({
      desde: '2026-02-21', trabajos: [],
    });
    const avisos = '/v2/avisos?rol=supervisor';
    expect(await (await app.request(avisos, { headers })).json()).toMatchObject({ avisos: expect.arrayContaining([
      expect.objectContaining({ id: expect.stringMatching(/^conflicto-nuevo:\["R01",/), momento: '2026-12-10T20:00:00.000Z' }),
    ]) });
    vi.stubEnv('PILAS_NOCHE_DEMO', '2026-02-21');
    expect(await (await createApp(db).request(avisos, { headers })).json()).toEqual({ avisos: [] });

    vi.stubEnv('PILAS_NOCHE_DEMO', undefined);
    const normal = createApp(db);
    expect((await sesion(normal, 'supervisor')).datos).not.toHaveProperty('nocheDemo');
    expect(await (await normal.request('/v2/tablero', { headers })).json()).toMatchObject({ desde: '2026-12-10' });
  } finally {
    vi.useRealTimers();
    db.close();
  }
});
