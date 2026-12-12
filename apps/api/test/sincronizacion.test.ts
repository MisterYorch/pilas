import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AckV2Schema, PaginaV2Schema, SesionV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { createApp } from '../src/app.js';
import { crearTablaCatalogosDePrueba, sembrarCatalogoDePrueba, zonaSintetica } from './catalogo-sincronizacion.js';

let db: Database.Database;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  db = new Database(':memory:');
  app = createApp(db);
  sembrarCatalogoDePrueba(db);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  db.close();
});

async function cabeceras(actor = 'supervisor') {
  const sesion = await app.request('/v2/sesion', { headers: { 'X-Actor-Id': actor } });
  expect(sesion.status).toBe(200);
  expect(sesion.headers.get('Cache-Control')).toBe('no-store');
  const contexto = SesionV2Schema.parse(await sesion.json());
  return {
    'X-Actor-Id': actor, 'X-Servidor-Id': contexto.servidorId,
    'X-Revision-Permisos': contexto.revisionPermisos, 'Content-Type': 'application/json',
  };
}

function plan(numeroOrden = 'S-01', empresa = 'Empresa Ficticia') {
  return {
    id: randomUUID(), dispositivoId: randomUUID(), intervencionId: randomUUID(),
    versionBase: 0, capturadoEnDispositivo: '2026-12-09T21:30:00-05:00',
    tipo: 'intervencion-planificada',
    datos: { plan: { numeroOrden, empresa, tipo: 'inspeccion', descripcion: 'Prueba sintética',
      zona: zonaSintetica, inicio: { fecha: '2026-12-09', hora: '22:00' } } },
  };
}

function post(propuesta: unknown, headers: HeadersInit) {
  return app.request('/v2/eventos', { method: 'POST', headers, body: JSON.stringify(propuesta) });
}

test('limita eventos por actor y por instalación, con un reintento idempotente tras la espera', async () => {
  vi.stubEnv('API_TASA_EVENTOS_ACTOR', '1');
  vi.stubEnv('API_TASA_EVENTOS_INSTALACION', '2');
  vi.useFakeTimers({ toFake: ['performance'] });
  app = createApp(db);
  const supervisor = await cabeceras();
  const alta = plan();
  expect((await post(alta, supervisor)).status).toBe(201);
  const espera = await post({ ...alta, dispositivoId: randomUUID() }, supervisor);
  expect(espera.status).toBe(429);
  expect(espera.headers.get('Retry-After')).toBe('1');
  expect(await espera.json()).toMatchObject({ error: { codigo: 'TASA_EXCEDIDA', mensaje: expect.stringMatching(/actor/) } });

  expect((await post(plan('S-02'), await cabeceras('mantenedor'))).status).toBe(403);
  const llena = await post(plan('S-03'), await cabeceras('operador'));
  expect(llena.status).toBe(429);
  expect(llena.headers.get('Retry-After')).toBe('1');
  expect(await llena.json()).toMatchObject({ error: { codigo: 'TASA_EXCEDIDA', mensaje: expect.stringMatching(/instalación/) } });
  expect(db.prepare('SELECT count(*) AS total FROM eventos_v2').get()).toEqual({ total: 1 });

  vi.advanceTimersByTime(1_000);
  const ack = await post(alta, supervisor);
  expect(ack.status).toBe(200);
  expect(await ack.json()).toMatchObject({ duplicado: true });
});

test('el límite de tamaño de eventos devuelve 413 con un mensaje', async () => {
  const respuesta = await post({ captura: 'a'.repeat(64 * 1024) }, await cabeceras());
  expect(respuesta.status).toBe(413);
  expect(await respuesta.json()).toMatchObject({ error: { codigo: 'LIMITE_EXCEDIDO', mensaje: expect.stringMatching(/64 KiB/) } });
});

test.each(['sin tabla', 'sin filas'])('requiere un catálogo importado (%s) antes de planificar', async (caso) => {
  db.exec('DROP TABLE catalogos_v2');
  if (caso === 'sin filas') crearTablaCatalogosDePrueba(db);
  const respuesta = await post(plan(), await cabeceras());
  expect(respuesta.status).toBe(422);
  expect(await respuesta.json()).toMatchObject({ error: {
    codigo: 'DATOS_INVALIDOS', mensaje: 'Importa el catálogo antes de planificar: la zona no consta.',
  } });
  expect(db.prepare('SELECT count(*) AS total FROM eventos_v2').get()).toEqual({ total: 0 });
  expect(db.prepare('SELECT count(*) AS total FROM identidades_v2').get()).toEqual({ total: 0 });
});

test('el mantenedor no puede dar de alta ni escribir en el trabajo de otra empresa', async () => {
  const ajena = plan('S-TMP-114', 'Otra empresa sintética');
  const mantenedor = await cabeceras('mantenedor');
  const rechazada = await post(ajena, mantenedor);
  expect(rechazada.status).toBe(403);
  expect(await rechazada.json()).toMatchObject({ error: { codigo: 'ACCION_NO_PERMITIDA' } });
  expect(db.prepare('SELECT count(*) AS total FROM identidades_v2').get()).toEqual({ total: 0 });

  expect((await post(ajena, await cabeceras())).status).toBe(201);
  const intento = { ...ajena, id: randomUUID(), tipo: 'intervencion-iniciada', versionBase: 1, datos: {} };
  const fueraDeEmpresa = await post(intento, mantenedor);
  expect(fueraDeEmpresa.status).toBe(404);
  expect(await fueraDeEmpresa.json()).toMatchObject({ error: { codigo: 'NO_ENCONTRADO' } });
  expect(db.prepare('SELECT count(*) AS total FROM eventos_v2').get()).toEqual({ total: 1 });
});

test('el catálogo para el alta exige la sesión de supervisor', async () => {
  const leer = async (rol: string) => app.request('/v2/catalogo-planificacion', { headers: await cabeceras(rol) });
  const supervisor = await leer('supervisor');
  expect(supervisor.status).toBe(200);
  expect(supervisor.headers.get('Cache-Control')).toBe('no-store');
  expect(await supervisor.json()).toMatchObject({ zonas: [{ codigo: zonaSintetica }], actividades: [] });
  expect((await leer('mantenedor')).status).toBe(403);
});

test('devuelve el ACK original después de avanzar la versión y rechaza reutilizar el ID', async () => {
  const headers = await cabeceras();
  const alta = plan();
  const respuesta = await post(alta, headers);
  expect(respuesta.status).toBe(201);
  const ack = AckV2Schema.parse(await respuesta.json());
  expect(ack.evento).toMatchObject({ version: 1, seq: '1', datos: { versionCatalogo: 1 }, capturadoEnDispositivo: '2026-12-10T02:30:00.000Z' });
  const cancelacion = { ...alta, id: randomUUID(), versionBase: 1, tipo: 'intervencion-cancelada', datos: { motivo: 'Prueba' } };
  expect((await post(cancelacion, headers)).status).toBe(201);

  const repetido = await post({ ...alta, capturadoEnDispositivo: '2026-12-10T02:30:00Z' }, headers);
  expect(repetido.status).toBe(200);
  expect(AckV2Schema.parse(await repetido.json())).toEqual({ duplicado: true, evento: ack.evento });
  const colision = await post({ ...alta, datos: { plan: { ...alta.datos.plan, descripcion: 'Otro cuerpo' } } }, headers);
  expect(colision.status).toBe(409);
  expect(await colision.json()).toMatchObject({ error: { codigo: 'ID_REUTILIZADO' } });
  expect(db.prepare('SELECT COUNT(*) AS total FROM auditoria_v2 WHERE resultado=?').get('aceptado')).toEqual({ total: 2 });
});

test('no sobrescribe una versión aceptada y revierte identidad y alias si el append falla', async () => {
  const headers = await cabeceras();
  const alta = plan();
  expect((await post(alta, headers)).status).toBe(201);
  const cambiar = { ...alta, id: randomUUID(), tipo: 'intervencion-replanificada', versionBase: 1 };
  expect((await post(cambiar, headers)).status).toBe(201);
  const conflicto = await post({ ...cambiar, id: randomUUID(), tipo: 'intervencion-cancelada', datos: { motivo: 'Prueba' } }, headers);
  expect(conflicto.status).toBe(409);
  expect(await conflicto.json()).toMatchObject({ error: { codigo: 'VERSION_DESACTUALIZADA',
    detalles: { intervencionId: alta.intervencionId, versionActual: 2, ultimoSeq: '2' } } });

  db.exec("CREATE TRIGGER prueba_fallo BEFORE INSERT ON proyecciones_v2 BEGIN SELECT RAISE(ABORT, 'fallo sintético'); END");
  const otra = plan('S-02');
  expect((await post(otra, headers)).status).toBe(500);
  expect(db.prepare('SELECT id FROM identidades_v2 ORDER BY id').all()).toEqual([{ id: alta.intervencionId }]);
  expect(db.prepare('SELECT valor FROM alias_v2').all()).toEqual([{ valor: 's-01' }]);
  expect(db.prepare('SELECT count(*) AS total FROM eventos_v2').get()).toEqual({ total: 2 });
});

test('pagina por seq con corte fijo, aplica el alcance y mantiene precisión SQLite', async () => {
  const supervisor = await cabeceras();
  const mantenedor = await cabeceras('mantenedor');
  db.prepare("INSERT INTO sqlite_sequence(name, seq) VALUES ('eventos_v2', ?)").run(9007199254740991n);
  expect((await post(plan('S-01'), supervisor)).status).toBe(201);
  expect((await post(plan('S-02'), supervisor)).status).toBe(201);
  expect((await post(plan('S-03', 'Otra empresa'), supervisor)).status).toBe(201);
  const leer = async (query: string) => {
    const r = await app.request('/v2/eventos?' + query, { headers: mantenedor });
    expect(r.status).toBe(200);
    return PaginaV2Schema.parse(await r.json());
  };
  const primera = await leer('limite=1');
  expect(primera).toMatchObject({ hasta: '9007199254740994', siguiente: '9007199254740992', hayMas: true });
  expect((await post(plan('S-04'), supervisor)).status).toBe(201);
  const segunda = await leer(`despues=${primera.siguiente}&hasta=${primera.hasta}&limite=1`);
  expect(segunda).toMatchObject({ hasta: primera.hasta, siguiente: primera.hasta, hayMas: false });
  expect(segunda.eventos.map(({ seq }) => seq)).toEqual(['9007199254740993']);
  expect((await leer(`despues=${segunda.siguiente}`)).eventos.map(({ seq }) => seq)).toEqual(['9007199254740995']);
  expect((await app.request('/v2/eventos?despues=9223372036854775808', { headers: mantenedor })).status).toBe(400);
});

test('resuelve la sesión, valida términos del protocolo y oculta objetivos ajenos', async () => {
  expect((await app.request('/v2/sesion')).status).toBe(401);
  expect((await app.request('/v2/eventos', { headers: { 'X-Actor-Id': 'supervisor' } })).status).toBe(409);
  const headers = await cabeceras();
  const alta = plan('S-01', 'Otra empresa');
  expect((await post(alta, headers)).status).toBe(201);
  const otro = await cabeceras('mantenedor');
  expect((await post({ ...alta, tipo: 'intervencion-cancelada', datos: { motivo: 'Ajenos' } }, otro)).status).toBe(404);
  expect((await post({ ...plan(), version: 99 }, headers)).status).toBe(422);
  expect((await post({ ...plan(), datos: { plan: { ...alta.datos.plan, numeroOrden: 'S-99', zona: 'Zona inexistente' } } }, headers)).status).toBe(422);
  expect((await post('x'.repeat(65536), headers)).status).toBe(413);
  expect((await app.request('/v2/eventos?limite=0', { headers })).status).toBe(400);
});

test('revisar el estado vigente no equivale a aceptar un hallazgo ni a saltar una etapa', async () => {
  const supervisor = await cabeceras();
  const mantenedor = await cabeceras('mantenedor');
  const operador = await cabeceras('operador');
  const alta = plan();
  expect((await post(alta, supervisor)).status).toBe(201);
  const hallazgoId = randomUUID();
  const hallazgo = {
    ...alta, id: randomUUID(), versionBase: 1, tipo: 'hallazgo-registrado',
    datos: { hallazgoId, clase: 'no_conformidad', severidad: 'crítica', descripcion: 'Hallazgo sintético' },
  };
  expect((await post(hallazgo, operador)).status).toBe(403);
  expect((await post(hallazgo, mantenedor)).status).toBe(201);

  // El crítico no retiene la recepción (acta CUX2-L2 r2): sin entrega, la recepción salta una etapa.
  const recepcion = { ...hallazgo, id: randomUUID(), versionBase: 2, tipo: 'recepcion-registrada', datos: {} };
  const saltada = await post(recepcion, operador);
  expect(saltada.status).toBe(409);
  expect(await saltada.json()).toMatchObject({ error: { codigo: 'ETAPA_INVALIDA' } });
  const verificacion = { ...recepcion, id: randomUUID(), tipo: 'verificacion-registrada' };
  const bloqueada = await post(verificacion, supervisor);
  expect(bloqueada.status).toBe(409);
  expect(await bloqueada.json()).toMatchObject({ error: { codigo: 'HALLAZGO_CRITICO_ABIERTO', detalles: { hallazgoIds: [hallazgoId] } } });
  const snapshot = db.prepare('SELECT estado_json FROM proyecciones_v2 WHERE intervencion_id=?')
    .get(alta.intervencionId) as { estado_json: string };
  expect(JSON.parse(snapshot.estado_json)).toMatchObject({
    estado: 'planificada', version: 2, hallazgos: [{ hallazgoId, abierto: true }],
  });
});
