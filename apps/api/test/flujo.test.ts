import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AckV2Schema, SesionV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { createApp } from '../src/app.js';
import { flujo } from '../src/rutas/flujo.js';
import { sembrarCatalogoDePrueba, zonaSintetica } from './catalogo-sincronizacion.js';

let db: Database.Database;
let app: ReturnType<typeof createApp>;
const lectores = new Set<ReadableStreamDefaultReader<Uint8Array>>();

beforeEach(() => {
  db = new Database(':memory:');
  app = createApp(db).route('/', flujo);
  sembrarCatalogoDePrueba(db);
});
afterEach(async () => {
  await Promise.all([...lectores].map((lector) => lector.cancel()));
  lectores.clear();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  db.close();
});

test.each([['40', 40], ['501', 32], ['4e1', 32]])(
  'aplica el límite global configurado (%s) sin ampliar el cupo individual',
  async (valor, limite) => {
    vi.stubEnv('SSE_MAX_CONEXIONES', valor);
    const actores = Array.from({ length: limite + 1 }, (_, i) => `flujo-sintetico-${i}`);
    const insertar = db.prepare("INSERT INTO actores_v2 (id, rol) VALUES (?, 'supervisor')");
    for (const actor of actores) insertar.run(actor);
    const opciones = actores.map((actor) => sesion(actor).then(cabeceras));
    const headers = await Promise.all(opciones);
    const abiertas = [];
    for (const sesion of headers.slice(0, limite)) {
      abiertas.push(abrir(await app.request('/v2/flujo', { headers: sesion })));
    }
    const siguiente = { headers: headers[limite]! };
    const llena = await app.request('/v2/flujo', siguiente);
    expect(llena.status).toBe(503);
    expect(llena.headers.get('Retry-After')).toBe('2');
    await abiertas[0]!.cerrar();
    await abrir(await app.request('/v2/flujo', siguiente)).cerrar();
  },
);

async function sesion(actor: string) {
  const respuesta = await app.request('/v2/sesion', { headers: { 'X-Actor-Id': actor } });
  return SesionV2Schema.parse(await respuesta.json());
}

function cabeceras({ actor, servidorId, revisionPermisos }: Awaited<ReturnType<typeof sesion>>) {
  return {
    'X-Actor-Id': actor.id, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos,
    'Content-Type': 'application/json',
  };
}

function plan(numeroOrden: string, empresa = 'Empresa Ficticia') {
  return {
    id: randomUUID(), dispositivoId: randomUUID(), intervencionId: randomUUID(),
    versionBase: 0, capturadoEnDispositivo: new Date().toISOString(), tipo: 'intervencion-planificada',
    datos: { plan: { numeroOrden, empresa, tipo: 'inspeccion', descripcion: 'Prueba sintética de flujo',
      zona: zonaSintetica, inicio: { fecha: '2026-12-09', hora: '22:00' } } },
  };
}

function post(propuesta: unknown, headers: HeadersInit) {
  return app.request('/v2/eventos', { method: 'POST', headers, body: JSON.stringify(propuesta) });
}

async function alta(propuesta: ReturnType<typeof plan>, headers: HeadersInit) {
  const respuesta = await post(propuesta, headers);
  expect(respuesta.status).toBe(201);
  return AckV2Schema.parse(await respuesta.json()).evento;
}

function abrir(respuesta: Response) {
  expect(respuesta.status).toBe(200);
  expect(respuesta.headers.get('Content-Type')).toContain('text/event-stream');
  expect(respuesta.headers.get('Cache-Control')).toContain('no-store');
  const lector = respuesta.body!.getReader();
  const decoder = new TextDecoder();
  lectores.add(lector);
  let pendiente = '';
  return {
    cerrar: () => lector.cancel(),
    async leer() {
      while (!pendiente.includes('\n\n')) {
        const parte = await lector.read();
        if (parte.done) return undefined;
        pendiente += decoder.decode(parte.value, { stream: true });
      }
      const posicion = pendiente.indexOf('\n\n');
      const cuadro = pendiente.slice(0, posicion);
      pendiente = pendiente.slice(posicion + 2);
      const campos = new Map(cuadro.split('\n').map((linea) => {
        const separador = linea.indexOf(': ');
        return [linea.slice(0, separador), linea.slice(separador + 2)];
      }));
      return { evento: campos.get('event'), cursor: campos.get('id'), datos: JSON.parse(campos.get('data')!) };
    },
  };
}

test('emite únicamente cambios confirmados visibles y omite los reintentos idempotentes', async () => {
  const supervisor = cabeceras(await sesion('supervisor'));
  const mantenedor = await sesion('mantenedor');
  const query = new URLSearchParams({
    actorId: mantenedor.actor.id, servidorId: mantenedor.servidorId, revisionPermisos: mantenedor.revisionPermisos,
  });
  const privado = abrir(await app.request('/v2/flujo?' + query));
  const general = abrir(await app.request('/v2/flujo', { headers: supervisor }));
  expect(await privado.leer()).toMatchObject({ evento: 'listo', cursor: '0' });
  expect(await general.leer()).toMatchObject({ evento: 'listo', cursor: '0' });

  const ajena = await alta(plan('AJENA', 'Otra empresa'), supervisor);
  const propuesta = plan('PROPIA');
  const propio = await alta(propuesta, supervisor);
  expect((await post(propuesta, supervisor)).status).toBe(200);
  const rechazo = { ...propuesta, id: randomUUID(), tipo: 'intervencion-cancelada', datos: { motivo: 'Prueba' } };
  expect((await post(rechazo, supervisor)).status).toBe(409);
  const cancelacion = await post({ ...rechazo, versionBase: 1 }, supervisor);
  expect(cancelacion.status).toBe(201);
  const ultimo = AckV2Schema.parse(await cancelacion.json()).evento;

  expect(await general.leer()).toMatchObject({ cursor: ajena.seq, datos: { id: ajena.id } });
  expect(await general.leer()).toMatchObject({ cursor: propio.seq, datos: { id: propio.id } });
  expect(await privado.leer()).toEqual({ evento: 'message', cursor: propio.seq, datos: {
    id: propio.id, tipo: propio.tipo, intervencionId: propio.intervencionId, version: propio.version,
    momento: propio.sincronizadoEnServidor,
  } });
  expect(await privado.leer()).toMatchObject({ cursor: ultimo.seq, datos: { id: ultimo.id } });
  expect(await general.leer()).toMatchObject({ cursor: ultimo.seq, datos: { id: ultimo.id } });
});

test('reanuda en orden desde Last-Event-ID y conserva precisión por encima de Number.MAX_SAFE_INTEGER', async () => {
  const supervisor = cabeceras(await sesion('supervisor'));
  db.prepare("INSERT INTO sqlite_sequence(name, seq) VALUES ('eventos_v2', ?)").run(9007199254740991n);
  const anterior = await alta(plan('ANTERIOR'), supervisor);
  const ajena = await alta(plan('AJENA', 'Otra empresa'), supervisor);
  const posterior = await alta(plan('POSTERIOR'), supervisor);
  const c = abrir(await app.request('/v2/flujo?despues=0', {
    headers: { ...cabeceras(await sesion('mantenedor')), 'Last-Event-ID': anterior.seq },
  }));
  expect(await c.leer()).toMatchObject({ evento: 'listo', cursor: anterior.seq });
  expect(await c.leer()).toMatchObject({ cursor: posterior.seq, datos: { id: posterior.id } });
  const general = abrir(await app.request('/v2/flujo?despues=' + ajena.seq, { headers: supervisor }));
  expect(await general.leer()).toMatchObject({ evento: 'listo', cursor: ajena.seq });
  expect(await general.leer()).toMatchObject({ cursor: posterior.seq, datos: { id: posterior.id } });
});

test('rechaza sesiones, orígenes y cursores inválidos antes de reservar conexiones', async () => {
  const headers = cabeceras(await sesion('supervisor'));
  expect((await app.request('/v2/flujo')).status).toBe(401);
  expect((await app.request('/v2/flujo', { headers: { ...headers, 'X-Revision-Permisos': 'antigua' } })).status).toBe(409);
  expect((await app.request('/v2/flujo', { headers: { ...headers, 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403);
  for (const query of ['?despues=4', '?despues=00', '?despues=0&despues=0', '?empresa=otra']) {
    expect((await app.request('/v2/flujo' + query, { headers })).status).toBe(400);
  }
});

test('envía latidos cada 15 s, limita conexiones y recupera cupo al cancelar o revocar', async () => {
  vi.useFakeTimers();
  const headers = cabeceras(await sesion('supervisor'));
  const abrirFlujo = async () => abrir(await app.request('/v2/flujo', { headers }));
  const abiertas = await Promise.all(Array.from({ length: 6 }, () => abrirFlujo()));
  const limitada = await app.request('/v2/flujo', { headers });
  expect(limitada.status).toBe(503);
  expect(limitada.headers.get('Retry-After')).toBe('2');
  await abiertas[0]!.cerrar();
  const nueva = await abrirFlujo();
  await nueva.leer();
  const latido = nueva.leer();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await latido).toMatchObject({ evento: 'latido' });

  db.prepare("UPDATE meta_v2 SET valor='2' WHERE clave='revisionPermisos'").run();
  const cierre = nueva.leer();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await cierre).toBeUndefined();
  const otra = await app.request('/v2/flujo', { headers: cabeceras(await sesion('supervisor')) });
  await abrir(otra).cerrar();
});

test('HEAD no reserva cupo y abortar la petición libera un flujo activo', async () => {
  const headers = cabeceras(await sesion('supervisor'));
  for (let i = 0; i < 7; i++) {
    const respuesta = await app.request('/v2/flujo', { method: 'HEAD', headers });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toBeNull();
  }
  const abortador = new AbortController();
  const cancelable = abrir(await app.request('/v2/flujo', { headers, signal: abortador.signal }));
  await cancelable.leer();
  const espera = cancelable.leer();
  abortador.abort();
  expect(await espera).toBeUndefined();
  for (let i = 0; i < 6; i++) abrir(await app.request('/v2/flujo', { headers }));
});

test('valida solo al actor del flujo y vuelve a comprobar su empresa al leer', async () => {
  vi.useFakeTimers();
  const headers = cabeceras(await sesion('mantenedor'));
  const preparar = vi.spyOn(db, 'prepare');
  try {
    const canal = abrir(await app.request('/v2/flujo', { headers }));
    await canal.leer();
    const cierre = canal.leer();
    db.prepare("UPDATE actores_v2 SET empresa_clave='otra empresa' WHERE id='mantenedor'").run();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await cierre).toBeUndefined();
    // Las comprobaciones del flujo no requieren el catálogo completo de actores.
    expect(preparar.mock.calls.filter(([sql]) => /FROM actores_v2 ORDER BY id/i.test(sql))).toHaveLength(0);
  } finally {
    preparar.mockRestore();
  }
});

test('el flujo por empresa recorre primero el rango del cursor y evita ordenar todo el historial', async () => {
  const headers = cabeceras(await sesion('mantenedor'));
  const preparar = vi.spyOn(db, 'prepare');
  try {
    await abrir(await app.request('/v2/flujo', { headers })).cerrar();
    const sql = preparar.mock.calls.map(([sentencia]) => sentencia).find((sentencia) =>
      sentencia.includes('e.seq > @despues') && sentencia.includes('i.empresa_clave = @empresa'));
    expect(sql).toBeDefined();
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql!}`).all({
      despues: 1000n, hasta: 1200n, empresa: 'empresa ficticia', limite: 64,
    }) as Array<{ detail: string }>;
    expect(plan[0]?.detail).toMatch(/SEARCH e USING INTEGER PRIMARY KEY \(rowid>\? AND rowid<\?\)/);
    expect(plan.map(({ detail }) => detail).join('\n')).not.toContain('TEMP B-TREE');
  } finally {
    preparar.mockRestore();
  }
});

test('agrupa commits cercanos y reutiliza el lote entre lectores del mismo alcance y cursor', async () => {
  vi.useFakeTimers();
  const headers = cabeceras(await sesion('supervisor'));
  const preparar = vi.spyOn(db, 'prepare');
  try {
    const canales = await Promise.all(Array.from({ length: 2 }, async () =>
      abrir(await app.request('/v2/flujo', { headers }))));
    await Promise.all(canales.map((canal) => canal.leer()));
    const indice = preparar.mock.calls.findIndex(([sql]) => sql.includes('e.seq > @despues'));
    const consulta = vi.spyOn(preparar.mock.results[indice]!.value as Database.Statement, 'all');
    try {
      const primeras = canales.map((canal) => canal.leer());
      const primero = await alta(plan('LOTE-1'), headers);
      const segundo = await alta(plan('LOTE-2'), headers);
      await vi.advanceTimersByTimeAsync(50);
      for (const cuadro of await Promise.all(primeras)) expect(cuadro?.cursor).toBe(primero.seq);
      for (const canal of canales) expect((await canal.leer())?.cursor).toBe(segundo.seq);
      expect(consulta).toHaveBeenCalledTimes(1);
    } finally {
      consulta.mockRestore();
    }
  } finally {
    preparar.mockRestore();
  }
});
