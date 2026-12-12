import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, test, vi } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { proyeccionDemo } from '../src/rutas/inspeccion-demo.js';
import { comprobarRutaReservada } from './ruta-reservada.js';

let db: Database.Database;
let app: ReturnType<typeof createApp>;
let evidencias: string;
beforeEach(() => {
  evidencias = mkdtempSync(join(tmpdir(), 'evidencias-'));
  process.env.EVIDENCIAS_DIR = evidencias;
  db = new Database(':memory:');
  app = createApp(db);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  db.close();
  delete process.env.EVIDENCIAS_DIR;
  rmSync(evidencias, { recursive: true, force: true });
});

const ErrorV2Schema = z.object({
  error: z.object({ codigo: z.string(), mensaje: z.string().min(1), detalles: z.unknown().optional() }).strict(),
  peticionId: z.uuidv4(),
}).strict();

const ProyeccionSchema = z.object({
  id: z.string(),
  version: z.number().int().nonnegative(),
  ultimoSeq: z.string().regex(/^\d+$/),
  estado: z.string(),
  planResuelto: z.object({ entrada: z.object({ numeroIot: z.string(), empresa: z.string() }).passthrough(), supuestos: z.array(z.string()) }).passthrough(),
  versionCatalogo: z.number().int(),
  checklist: z.array(z.object({ orden: z.number(), item: z.string(), critico: z.boolean() }).passthrough()).min(1),
  respuestas: z.array(z.unknown()),
  hallazgos: z.array(z.unknown()),
  custodia: z.array(z.unknown()),
  evaluacionUltima: z.null(),
}).strict();

const mantenedor = { 'X-Actor-Id': 'mantenedor' };

// JPEG sintético completo de 8 × 8 px (generado con Pillow): tablas, barrido y datos de imagen.
const JPEG_SINTETICO = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDn6KKKok//2Q==', 'base64');

// Mismo JPEG completo con un comentario de relleno (otro hash) y las dimensiones declaradas en su SOF0.
function jpeg(ancho = 640, alto = 480, relleno = 1): Uint8Array {
  const bytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xfe, 0x00, 0x03, relleno, ...JPEG_SINTETICO.subarray(2)]);
  const sof = bytes.findIndex((byte, i) => byte === 0xff && bytes[i + 1] === 0xc0);
  bytes.set([alto >> 8, alto & 0xff, ancho >> 8, ancho & 0xff], sof + 5);
  return bytes;
}

// Solo encabezados: SOF0 sin tablas ni barrido. Parece un JPEG y no se puede ver (TMP-52 P2-5).
function soloEncabezados(ancho = 640, alto = 480): Uint8Array {
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, alto >> 8, alto & 0xff, ancho >> 8, ancho & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01];
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x01, 0x00, ...sof, 0xff, 0xd9]);
}
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

// Intervención registrada en el registro común: la escritura de evidencias exige sesión e intervención (TMP-52 P2-6).
async function sesion(actor: string): Promise<Record<string, string>> {
  const respuesta = await app.request('/v2/sesion', { headers: { 'X-Actor-Id': actor } });
  const { servidorId, revisionPermisos } = await respuesta.json() as { servidorId: string; revisionPermisos: string };
  return { 'X-Actor-Id': actor, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos };
}

async function registrarIntervencion(): Promise<string> {
  db.exec('CREATE TABLE IF NOT EXISTS catalogos_v2 (version INTEGER PRIMARY KEY, importacion_id TEXT, contenido TEXT NOT NULL)');
  const demo = proyeccionDemo();
  const plan = { ...demo.planResuelto.entrada, empresa: 'Empresa Ficticia' };
  db.prepare('INSERT OR IGNORE INTO catalogos_v2 (version, contenido) VALUES (1, ?)').run(JSON.stringify({
    zonas: [demo.planResuelto.zona], checklist: demo.checklist,
    actividades: [{ codigo: plan.codigoActividad, empresa: plan.empresa, sistema: plan.sistema, descripcion: plan.descripcion }],
  }));
  const intervencionId = randomUUID();
  const alta = await app.request('/v2/eventos', {
    method: 'POST', headers: { ...await sesion('supervisor'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: randomUUID(), dispositivoId: randomUUID(), intervencionId, versionBase: 0, capturadoEnDispositivo: new Date().toISOString(), tipo: 'intervencion-planificada', datos: { plan } }),
  });
  assert.equal(alta.status, 201);
  return intervencionId;
}

function subir(id: string, bytes: Uint8Array, encabezados: Record<string, string> = mantenedor, hash = sha(bytes)) {
  return app.request(`/v2/intervenciones/${id}/evidencias/${hash}`, {
    method: 'PUT', headers: { 'Content-Type': 'image/jpeg', ...encabezados }, body: bytes,
  });
}

async function error(respuesta: Response, estado: number, codigo: string) {
  assert.equal(respuesta.status, estado);
  assert.equal(respuesta.headers.get('cache-control'), 'no-store');
  assert.equal(ErrorV2Schema.parse(await respuesta.json()).error.codigo, codigo);
}

test('GET /inspeccion/sintetica conserva su reserva v1', async () => {
  await comprobarRutaReservada('GET', '/inspeccion/sintetica', 'inspeccion');
});

test('GET /v2/intervenciones/demo devuelve la proyección sintética con su checklist generada', async () => {
  const respuesta = await app.request('/v2/intervenciones/demo', { headers: mantenedor });
  assert.equal(respuesta.status, 200);
  assert.equal(respuesta.headers.get('cache-control'), 'no-store');
  const proyeccion = ProyeccionSchema.parse(await respuesta.json());
  assert.equal(proyeccion.estado, 'planificada');
  assert.ok(proyeccion.planResuelto.supuestos.includes('Datos inventados'));
  assert.ok(proyeccion.checklist.some(({ item }) => item.startsWith('Requisito de seguridad: ')));
  assert.deepEqual(proyeccion.checklist.map(({ orden }) => orden), proyeccion.checklist.map((_, i) => i + 1));
});

test('GET /v2/intervenciones exige actor reconocido y responde 404 fuera de alcance', async () => {
  await error(await app.request('/v2/intervenciones/demo'), 401, 'ACTOR_NO_RECONOCIDO');
  await error(await app.request('/v2/intervenciones/demo', { headers: { 'X-Actor-Id': 'desconocido' } }), 401, 'ACTOR_NO_RECONOCIDO');
  await error(await app.request('/v2/intervenciones/otra', { headers: mantenedor }), 409, 'CONTEXTO_CAMBIO');
});

test('PUT evidencia registra la subida una vez por actor e intervención', async () => {
  const bytes = jpeg();
  const intervencion = await registrarIntervencion();
  const deMantenedor = await sesion('mantenedor');
  const primera = await subir(intervencion, bytes, deMantenedor);
  assert.equal(primera.status, 201);
  assert.deepEqual(await primera.json(), { sha256: sha(bytes), bytes: bytes.byteLength });
  assert.equal((await subir(intervencion, bytes, deMantenedor)).status, 200);
  assert.equal((await subir(intervencion, bytes, await sesion('supervisor'))).status, 201);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM blobs_v2').pluck().get(), 1);
  assert.deepEqual(readdirSync(join(evidencias, sha(bytes).slice(0, 2))), [`${sha(bytes)}.jpg`]);
  assert.deepEqual(readdirSync(join(evidencias, '.tmp')), []);
  assert.deepEqual(db.prepare('SELECT actor_id FROM subidas_v2 WHERE intervencion_id = ? AND sha256 = ? ORDER BY actor_id').pluck().all(intervencion, sha(bytes)), ['mantenedor', 'supervisor']);
});

test('PUT evidencia limita las escrituras por actor y por instalación', async () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  vi.stubEnv('API_TASA_EVIDENCIAS_ACTOR', '1');
  vi.stubEnv('API_TASA_EVIDENCIAS_INSTALACION', '2');
  app = createApp(db);
  const id = await registrarIntervencion();
  const cabeceras = await sesion('mantenedor');
  assert.equal((await subir(id, jpeg(), cabeceras)).status, 201);
  const tasaActor = await subir(id, jpeg(640, 480, 2), cabeceras);
  assert.equal(tasaActor.headers.get('Retry-After'), '1');
  await error(tasaActor, 429, 'TASA_EXCEDIDA');
  assert.equal((await subir(id, jpeg(), await sesion('supervisor'))).status, 201);
  const tasaInstalacion = await subir(id, jpeg(), await sesion('operador'));
  assert.equal(tasaInstalacion.headers.get('Retry-After'), '1');
  await error(tasaInstalacion, 429, 'TASA_EXCEDIDA');
  assert.equal(db.prepare('SELECT COUNT(*) FROM blobs_v2').pluck().get(), 1);
});

test('la cuota devuelve 507, conserva los reintentos idempotentes y cuenta las fotos existentes al reiniciar', async () => {
  const bytes = jpeg();
  vi.stubEnv('API_EVIDENCIAS_CUOTA_BYTES', String(bytes.byteLength));
  app = createApp(db);
  const id = await registrarIntervencion();
  const cabeceras = await sesion('mantenedor');
  assert.equal((await subir(id, bytes, cabeceras)).status, 201);
  app = createApp(db);
  assert.equal((await subir(id, bytes, cabeceras)).status, 200);
  const respuesta = await subir(id, jpeg(640, 480, 2), cabeceras);
  assert.equal(respuesta.headers.get('Retry-After'), '300');
  await error(respuesta, 507, 'CUOTA_EVIDENCIAS');
  assert.equal(db.prepare('SELECT COUNT(*) FROM blobs_v2').pluck().get(), 1);
  assert.deepEqual(readdirSync(join(evidencias, '.tmp')), []);
});

test('la reserva de espacio libre devuelve 507 antes de escribir la evidencia', async () => {
  vi.stubEnv('API_EVIDENCIAS_RESERVA_BYTES', String(Number.MAX_SAFE_INTEGER));
  app = createApp(db);
  const id = await registrarIntervencion();
  const respuesta = await subir(id, jpeg(), await sesion('mantenedor'));
  assert.equal(respuesta.headers.get('Retry-After'), '300');
  await error(respuesta, 507, 'CUOTA_EVIDENCIAS');
  assert.equal(db.prepare('SELECT COUNT(*) FROM blobs_v2').pluck().get(), 0);
  assert.deepEqual(readdirSync(evidencias), []);
});

test('al iniciar elimina temporales, archivos sin referencia y subidas vencidas, y conserva las pendientes recientes', async () => {
  const id = await registrarIntervencion();
  const cabeceras = await sesion('mantenedor');
  const vigente = jpeg();
  const vencida = jpeg(640, 480, 2);
  assert.equal((await subir(id, vigente, cabeceras)).status, 201);
  assert.equal((await subir(id, vencida, cabeceras)).status, 201);
  db.prepare("UPDATE subidas_v2 SET recibida_en = '2000-01-01T00:00:00Z' WHERE sha256 = ?").run(sha(vencida));

  const sinRegistro = sha(jpeg(640, 480, 3));
  const rutaFoto = (hash: string) => join(evidencias, hash.slice(0, 2), `${hash}.jpg`);
  mkdirSync(join(evidencias, sinRegistro.slice(0, 2)), { recursive: true });
  writeFileSync(rutaFoto(sinRegistro), jpeg(640, 480, 3));
  const temporal = join(evidencias, '.tmp', `${sinRegistro}.${randomUUID()}.part`);
  writeFileSync(temporal, vigente);

  app = createApp(db);
  assert.equal(existsSync(temporal), false);
  assert.equal(existsSync(rutaFoto(sinRegistro)), false);
  assert.equal(existsSync(rutaFoto(sha(vencida))), false);
  assert.equal(existsSync(rutaFoto(sha(vigente))), true);
  assert.deepEqual(db.prepare('SELECT sha256 FROM blobs_v2').pluck().all(), [sha(vigente)]);
  assert.equal((await subir(id, vigente, cabeceras)).status, 200);
});

test('PUT evidencia en la demo sintética no escribe custodia: exige una intervención registrada', async () => {
  const bytes = jpeg();
  await error(await subir('demo', bytes), 409, 'CONTEXTO_CAMBIO');
  await error(await subir('demo', bytes, await sesion('mantenedor')), 404, 'NO_ENCONTRADO');
  assert.equal(db.prepare('SELECT COUNT(*) FROM subidas_v2').pluck().get(), 0);
  assert.equal(db.prepare('SELECT COUNT(*) FROM blobs_v2').pluck().get(), 0);
  assert.deepEqual(readdirSync(evidencias), []);
});

test('PUT evidencia sin raíz de evidencias configurada falla explícita y no escribe nada', async () => {
  const intervencion = await registrarIntervencion();
  delete process.env.EVIDENCIAS_DIR;
  app = createApp(db);
  await error(await subir(intervencion, jpeg(), await sesion('mantenedor')), 503, 'REINTENTAR');
  assert.equal(db.prepare('SELECT COUNT(*) FROM blobs_v2').pluck().get(), 0);
});

test('PUT evidencia rechaza operador, tipo, estructura, tamaño, dimensiones y hash', async () => {
  const bytes = jpeg();
  const id = await registrarIntervencion();
  const deMantenedor = await sesion('mantenedor');
  await error(await subir(id, bytes, await sesion('operador')), 403, 'ACCION_NO_PERMITIDA');
  await error(await subir('otra', bytes), 409, 'CONTEXTO_CAMBIO');
  await error(await subir(id, bytes, deMantenedor, 'A'.repeat(64)), 400, 'SOLICITUD_INVALIDA');
  await error(await app.request(`/v2/intervenciones/${id}/evidencias/${sha(bytes)}`, {
    method: 'PUT', headers: { 'Content-Type': 'image/png', ...deMantenedor }, body: bytes,
  }), 415, 'FORMATO_NO_ADMITIDO');
  const sinSof = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
  await error(await subir(id, sinSof, deMantenedor), 415, 'FORMATO_NO_ADMITIDO');
  // Encabezados sin tablas ni datos de imagen: el hash coincidiría y la foto no se podría ver.
  await error(await subir(id, soloEncabezados(), deMantenedor), 415, 'FORMATO_NO_ADMITIDO');
  // Recortado antes del fin de imagen.
  await error(await subir(id, jpeg().subarray(0, -40), deMantenedor), 415, 'FORMATO_NO_ADMITIDO');
  await error(await subir(id, jpeg(1601, 900), deMantenedor), 413, 'LIMITE_EXCEDIDO');
  const grande = new Uint8Array(2 * 1024 * 1024 + 1);
  grande.set(jpeg());
  await error(await subir(id, grande, deMantenedor), 413, 'LIMITE_EXCEDIDO');
  const porTrozos = new ReadableStream<Uint8Array>({
    start(controlador) {
      for (let i = 0; i < 3; i++) controlador.enqueue(new Uint8Array(1024 * 1024));
      controlador.close();
    },
  });
  await error(await app.request(`/v2/intervenciones/${id}/evidencias/${sha(bytes)}`, {
    method: 'PUT', headers: { 'Content-Type': 'image/jpeg', ...deMantenedor }, body: porTrozos, duplex: 'half',
  } as RequestInit), 413, 'LIMITE_EXCEDIDO');
  await error(await subir(id, bytes, deMantenedor, sha(jpeg(640, 480, 2))), 422, 'HASH_NO_COINCIDE');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM blobs_v2').pluck().get(), 0);
});
