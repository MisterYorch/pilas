import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.ts';
import { openDatabase } from '../src/database.ts';

test('crea la carpeta local de SQLite si aún no existe', () => {
  const root = mkdtempSync(join(tmpdir(), 'compufest-sqlite-'));
  const databasePath = join(root, 'datos', 'app.db');
  let db: Database.Database | undefined;
  try {
    db = openDatabase(databasePath);
    assert.equal(existsSync(databasePath), true);
  } finally {
    db?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('salud, inserción idempotente y filtrado de eventos por fecha', async () => {
  const db = new Database(':memory:');
  const app = createApp(db);
  const salud = await app.request('/salud');
  assert.equal(salud.status, 200);
  const evento = { id: 'evt-sintetico-1', tipo: 'hallazgo', payload: { origen: 'fixture sintético' }, creadoEn: '2026-12-09T22:00:00.000Z' };
  assert.equal((await app.request('/eventos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(evento) })).status, 201);
  const repetido = await app.request('/eventos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...evento, payload: { origen: 'cambio descartado' } }) });
  assert.equal(repetido.status, 200);
  assert.equal((await repetido.json()).duplicado, true);
  const eventos = await app.request('/eventos?desde=2026-12-09T21%3A00%3A00.000Z');
  assert.equal((await eventos.json()).length, 1);
  const desplazado = await app.request('/eventos?desde=2026-12-09T20%3A00%3A00-05%3A00');
  assert.equal((await desplazado.json()).length, 0);
  const lista = await app.request('/eventos');
  assert.deepEqual((await lista.json())[0]?.payload, evento.payload);
  db.close();
});

test('rechaza cuerpos inválidos y fecha desde mal formada', async () => {
  const db = new Database(':memory:');
  const app = createApp(db);
  assert.equal((await app.request('/eventos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })).status, 400);
  assert.equal((await app.request('/eventos?desde=no-fecha')).status, 400);
  assert.equal((await app.request('/eventos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'sin-payload', tipo: 'hallazgo' }) })).status, 400);
  db.close();
});

test('acota una captura legada a 64 KiB con y sin longitud declarada', async () => {
  const db = new Database(':memory:');
  try {
    const app = createApp(db);
    const evento = (longitud: number) => JSON.stringify({ id: 'inventado', tipo: 'nota', payload: 'a'.repeat(longitud) });
    const maximo = 64 * 1024;
    const bytesDeCabecera = Buffer.byteLength(evento(0));
    const valido = await app.request('/eventos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': String(maximo) },
      body: evento(maximo - bytesDeCabecera),
    });
    assert.equal(valido.status, 201);

    for (const longitudDeclarada of [false, true]) {
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (longitudDeclarada) headers.set('Content-Length', String(maximo + 1));
      const respuesta = await app.request('/eventos', {
        method: 'POST', headers, body: evento(maximo + 1 - bytesDeCabecera),
      });
      assert.equal(respuesta.status, 413);
    }
    assert.deepEqual(db.prepare('SELECT count(*) AS total FROM eventos').get(), { total: 1 });
  } finally {
    db.close();
  }
});

test('el historial legado conserva el filtro de fecha y acota el número de filas', async () => {
  const db = new Database(':memory:');
  try {
    const app = createApp(db);
    const guardar = db.prepare('INSERT INTO eventos (id, tipo, payload, creado_en) VALUES (?, ?, ?, ?)');
    db.transaction(() => {
      for (let i = 0; i < 1000; i++) guardar.run(`nota-${i}`, 'nota', '{}', '2026-12-09T22:00:00.000Z');
      guardar.run('ultima', 'nota', '{}', '2026-12-10T22:00:00.000Z');
    })();
    assert.equal((await app.request('/eventos')).status, 413);
    const reciente = await app.request('/eventos?desde=2026-12-10T00:00:00.000Z');
    assert.equal(reciente.status, 200);
    assert.deepEqual((await reciente.json()).map(({ id }: { id: string }) => id), ['ultima']);
  } finally {
    db.close();
  }
});

test('el historial legado también acota el tamaño total de la respuesta', async () => {
  const db = new Database(':memory:');
  try {
    const app = createApp(db);
    const guardar = db.prepare('INSERT INTO eventos (id, tipo, payload, creado_en) VALUES (?, ?, ?, ?)');
    const payload = JSON.stringify('ñ'.repeat(24 * 1024));
    db.transaction(() => {
      for (let i = 0; i < 192; i++) guardar.run(`nota-${i}`, 'nota', payload, '2026-12-09T22:00:00.000Z');
    })();
    assert.equal((await app.request('/eventos')).status, 413);
  } finally {
    db.close();
  }
});

test('la política HTTP de la API cubre lecturas y errores fuera de v2', async () => {
  const db = new Database(':memory:');
  try {
    const app = createApp(db);
    for (const [ruta, estado] of [['/eventos', 200], ['/eventos?desde=invalida', 400], ['/inexistente', 404]] as const) {
      const respuesta = await app.request(ruta);
      assert.equal(respuesta.status, estado);
      assert.equal(respuesta.headers.get('Cache-Control'), 'no-store');
      assert.equal(respuesta.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.equal(respuesta.headers.get('X-Frame-Options'), 'DENY');
      assert.equal(respuesta.headers.get('Content-Security-Policy'), "default-src 'none'; frame-ancestors 'none'");
      assert.equal(respuesta.headers.get('Access-Control-Allow-Origin'), null);
    }
  } finally {
    db.close();
  }
});

test('la migración conserva la tabla de eventos del esqueleto y se registra una sola vez', async () => {
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE eventos (id TEXT PRIMARY KEY, tipo TEXT NOT NULL, payload TEXT NOT NULL, creado_en TEXT NOT NULL);
      INSERT INTO eventos VALUES ('anterior', 'sintetico', '{}', '2026-12-09T22:00:00.000Z');
    `);
    createApp(db);
    const registradas = db.prepare('SELECT archivo FROM migraciones ORDER BY archivo');
    const primeraAplicacion = registradas.all();
    assert.ok(primeraAplicacion.some((fila) => (fila as { archivo: string }).archivo === '001-eventos.sql'));
    const app = createApp(db);
    assert.deepEqual(await (await app.request('/eventos')).json(), [
      { id: 'anterior', tipo: 'sintetico', payload: {}, creadoEn: '2026-12-09T22:00:00.000Z' },
    ]);
    // Reabrir no vuelve a aplicar nada: los cortes añaden sus series (010–089) sin romper esta prueba.
    assert.deepEqual(registradas.all(), primeraAplicacion);
  } finally {
    db.close();
  }
});

test('salud identifica el proceso que inició el lanzador sin cambiar el formato por defecto', async () => {
  const db = new Database(':memory:');
  try {
    vi.stubEnv('PILAS_API_INSTANCIA', undefined);
    const otra = createApp(db);
    vi.stubEnv('PILAS_API_INSTANCIA', 'instancia-sintetica');
    const demo = createApp(db);
    assert.deepEqual(await (await demo.request('/salud')).json(), { estado: 'ok', instancia: 'instancia-sintetica' });
    assert.deepEqual(await (await otra.request('/salud')).json(), { estado: 'ok' });
  } finally {
    vi.unstubAllEnvs();
    db.close();
  }
});

test('el registro legado exige JSON y rechaza anidación excesiva sin guardar el evento', async () => {
  const db = new Database(':memory:');
  try {
    const app = createApp(db);
    const evento = { id: 'prueba-legada', tipo: 'nota', payload: {} };
    const contenido = (body: string, tipo: string) => app.request('/eventos', {
      method: 'POST', headers: { 'Content-Type': tipo }, body,
    });
    const formato = await contenido(JSON.stringify(evento), 'text/plain');
    assert.equal(formato.status, 415);
    assert.match((await formato.json()).error, /application\/json/);
    const profundo = await contenido(
      `{"id":"prueba-legada","tipo":"nota","payload":${'['.repeat(5000)}0${']'.repeat(5000)}}`,
      'application/json',
    );
    assert.equal(profundo.status, 400);
    assert.match((await profundo.json()).error, /anidad/);
    assert.equal(db.prepare('SELECT count(*) FROM eventos').pluck().get(), 0);
    assert.equal((await contenido(JSON.stringify(evento), 'application/json; charset=utf-8')).status, 201);
  } finally {
    db.close();
  }
});

test('el límite de escritura legado es de toda la instalación', async () => {
  const db = new Database(':memory:');
  try {
    vi.stubEnv('API_TASA_LEGADO_INSTALACION', '1');
    const app = createApp(db);
    const post = (id: string) => app.request('/eventos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Actor-Id': id },
      body: JSON.stringify({ id, tipo: 'nota', payload: {} }),
    });
    assert.equal((await post('primero')).status, 201);
    const segundo = await post('segundo');
    assert.equal(segundo.status, 429);
    assert.ok(Number(segundo.headers.get('Retry-After')) > 0);
    assert.match((await segundo.json()).error.mensaje, /instalación/);
    assert.equal(db.prepare('SELECT count(*) FROM eventos').pluck().get(), 1);
  } finally {
    vi.unstubAllEnvs();
    db.close();
  }
});

test('el registro legado admite 120 escrituras por instalación cada 10 s por defecto', async () => {
  const db = new Database(':memory:');
  try {
    vi.stubEnv('API_TASA_LEGADO_INSTALACION', undefined);
    const reloj = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const app = createApp(db);
    const post = (numero: number) => app.request('/eventos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: `nota-${numero}`, tipo: 'nota', payload: {} }),
    });
    for (let numero = 1; numero <= 120; numero++) {
      assert.equal((await post(numero)).status, 201);
    }
    const limitada = await post(121);
    assert.equal(limitada.status, 429);
    assert.equal(limitada.headers.get('Retry-After'), '10');
    assert.equal((await limitada.json()).error.codigo, 'TASA_EXCEDIDA');
    assert.equal(db.prepare('SELECT count(*) FROM eventos').pluck().get(), 120);

    reloj.mockReturnValue(11_000);
    assert.equal((await post(121)).status, 201);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    db.close();
  }
});
