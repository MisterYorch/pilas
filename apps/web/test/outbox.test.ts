import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, expect, test, vi } from 'vitest';
import { abrirBaseLocal } from '../src/datos/base-local.js';
import { encolar, guardarCaptura, obtenerDispositivoId, sincronizar } from '../src/datos/outbox.js';

const evento = (id: string) => ({ id, tipo: 'prueba-sintetica', payload: { referencia: 'Sintética' } });

afterEach(() => vi.unstubAllGlobals());

test('migrar a IndexedDB v3 conserva la lectura v1 y los pendientes de la cola anterior', async () => {
  const anterior = await openDB('ventana-segura', 1, {
    upgrade(db) { db.createObjectStore('offline'); },
  });
  await anterior.put('offline', ['evento sintético anterior'], 'eventos');
  anterior.close();

  const intermedia = await openDB('ventana-segura', 2, {
    upgrade(db) {
      db.createObjectStore('outbox', { autoIncrement: true }).createIndex('porId', 'id', { unique: true });
    },
  });
  const pendiente = { ...evento('sintetico-anterior'), creadoEn: '2026-12-09T22:00:00.000Z' };
  await intermedia.add('outbox', pendiente);
  intermedia.close();

  const actual = await abrirBaseLocal();
  expect(await actual.get('offline', 'eventos')).toEqual(['evento sintético anterior']);
  expect(await actual.getAll('outboxLegado')).toEqual([pendiente]);
  expect(await actual.count('outbox')).toBe(0);
  expect([...actual.objectStoreNames]).toEqual(['blobs', 'meta', 'offline', 'outbox', 'outboxLegado', 'proyecciones']);
  expect(actual.transaction('outbox').store.index('porIntervencion').keyPath).toEqual(['alcance', 'propuesta.intervencionId', 'ordenLocal']);
  expect(actual.transaction('outbox').store.index('porProximoIntento').keyPath).toEqual(['alcance', 'proximoIntento']);
  await actual.clear('outboxLegado');
});

test('reintenta en orden, conserva eventos por confirmar y descarta duplicados locales', async () => {
  const post = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('Sin conexión'));
  vi.stubGlobal('fetch', post);
  await encolar(evento('sintetico-z'));
  await encolar({ ...evento('sintetico-z'), payload: { referencia: 'Evento repetido' } });
  await encolar(evento('sintetico-a'));

  expect(await sincronizar()).toEqual({ enviados: 0, pendientes: 2 });
  post.mockResolvedValueOnce(Response.json({ id: 'ajeno', duplicado: false }, { status: 201 }));
  expect(await sincronizar()).toEqual({ enviados: 0, pendientes: 2 });

  post.mockResolvedValueOnce(Response.json({ id: 'sintetico-z', duplicado: true }, { status: 200 }));
  post.mockResolvedValueOnce(Response.json({ id: 'sintetico-a', duplicado: false }, { status: 201 }));
  const intento = sincronizar();
  expect(sincronizar()).toBe(intento);
  expect(await intento).toEqual({ enviados: 2, pendientes: 0 });
  expect(post.mock.calls.map(([url, opciones]) => {
    expect(url).toBe('/api/eventos');
    const body = JSON.parse(opciones?.body as string);
    expect(body.payload).toEqual({ referencia: 'Sintética' });
    expect(body.creadoEn).toEqual(expect.any(String));
    return body.id;
  })).toEqual(['sintetico-z', 'sintetico-z', 'sintetico-z', 'sintetico-a']);
});

test('la cola legada respeta Retry-After y conserva el evento hasta que llega el acuse', async () => {
  const id = 'reintento-legado';
  const ahora = Date.now();
  const reloj = vi.spyOn(Date, 'now').mockReturnValue(ahora);
  const post = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '10' } }))
    .mockResolvedValueOnce(Response.json({ id, duplicado: false }, { status: 201 }));
  vi.stubGlobal('fetch', post);
  try {
    await encolar(evento(id));
    expect(await sincronizar()).toEqual({ enviados: 0, pendientes: 1 });
    reloj.mockReturnValue(ahora + 9_999);
    expect(await sincronizar()).toEqual({ enviados: 0, pendientes: 1 });
    expect(post).toHaveBeenCalledTimes(1);
    reloj.mockReturnValue(ahora + 10_000);
    expect(await sincronizar()).toEqual({ enviados: 1, pendientes: 0 });
    expect(post).toHaveBeenCalledTimes(2);
  } finally {
    reloj.mockRestore();
  }
});

test('guarda una captura v2 con su foto e identifica las operaciones pendientes por alcance', async () => {
  const dispositivoId = await obtenerDispositivoId();
  expect(await obtenerDispositivoId()).toBe(dispositivoId);
  const alcance = { servidorId: 'servidor-sintetico', actorId: 'actora-sintetica', revisionPermisos: '1', dispositivoId };
  const propuesta = {
    id: crypto.randomUUID(),
    dispositivoId,
    intervencionId: crypto.randomUUID(),
    versionBase: 2,
    capturadoEnDispositivo: '2026-12-09T23:30:00-05:00',
    tipo: 'hallazgo-registrado',
    datos: { descripcion: 'Hallazgo sintético' },
    predecesores: [crypto.randomUUID()],
  };
  const sha256 = '1'.repeat(64);
  const foto = { sha256, bytes: new Blob(['Foto sintética'], { type: 'image/jpeg' }) };
  const fetchV2 = vi.fn<typeof fetch>(async () =>
    Response.json({ eventos: [], hasta: '0', siguiente: '0', hayMas: false }));
  vi.stubGlobal('fetch', fetchV2);

  const captura = await guardarCaptura(alcance, propuesta, [foto]);
  await guardarCaptura(alcance, { ...propuesta, versionBase: 3 }, []);
  const db = await abrirBaseLocal();
  expect(await db.get('outbox', [captura.alcance, propuesta.id])).toMatchObject({
    propuesta: { versionBase: 2, capturadoEnDispositivo: '2026-12-10T04:30:00.000Z' },
    sincronizadoEnServidor: null,
    predecesores: propuesta.predecesores,
    fotos: [sha256],
  });
  expect(await (await db.get('blobs', [captura.alcance, sha256]))?.bytes.text()).toBe('Foto sintética');
  expect(await sincronizar(alcance)).toEqual({ enviados: 0, pendientes: 1 });
  expect(await sincronizar({ ...alcance, actorId: 'otra-actora-sintetica' })).toEqual({ enviados: 0, pendientes: 0 });
  expect(await sincronizar()).toEqual({ enviados: 0, pendientes: 0 });
  expect(fetchV2.mock.calls.map(([url]) => url)).toEqual([
    '/api/v2/eventos?despues=0', '/api/v2/eventos?despues=0',
  ]);
});
