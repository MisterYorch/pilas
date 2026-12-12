import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'vitest';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { createApp } from '../src/app.js';
import { evaluarAprobacion } from '../src/rutas/guardas-v2.js';
import { LIMITE_CANDIDATAS, LIMITE_CANDIDATAS_V2, RespuestaConflictosSchema, RespuestaNocheSchema } from '../src/rutas/noche.js';
import type { ProyeccionV2 } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { sembrarCatalogoDePrueba } from './catalogo-sincronizacion.js';

// Fixture sintético (TMP-30, «Datos inventados»): 2 eventos heredados, 60 intervenciones en 7 noches y 30 zonas.
type EventoV1 = { id: string; tipo: string; creadoEn: string; payload: unknown };
const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/sinteticos/intervenciones.json', import.meta.url), 'utf8')) as { eventos: EventoV1[] };
const catalogoZonas = JSON.parse(readFileSync(new URL('../../../fixtures/sinteticos/zonas.json', import.meta.url), 'utf8')) as { marca: string; zonas: unknown[] };
const eventoCatalogo: EventoV1 = {
  id: 'evt-catalogo-zonas-sintetico', tipo: 'catalogo-zonas', creadoEn: '2026-12-09T19:00:00.000Z',
  payload: { version: 1, marca: catalogoZonas.marca, zonas: catalogoZonas.zonas },
};
const sembrados = [eventoCatalogo, ...fixture.eventos];

const abiertas: Database.Database[] = [];
afterEach(() => { for (const db of abiertas.splice(0)) db.close(); });

function sembrar(eventos: EventoV1[] = sembrados) {
  const db = new Database(':memory:');
  abiertas.push(db);
  const app = createApp(db);
  const insertar = db.prepare('INSERT INTO eventos (id, tipo, payload, creado_en) VALUES (?, ?, ?, ?)');
  db.transaction(() => { for (const evento of eventos) insertar.run(evento.id, evento.tipo, JSON.stringify(evento.payload), evento.creadoEn); })();
  return { db, app };
}

/** Cabeceras del registro común v2: actor inscrito y contexto de sesión, como en /v2/indicadores. */
async function cabecerasV2(app: ReturnType<typeof createApp>, actor = 'supervisor'): Promise<Record<string, string>> {
  const sesion = await (await app.request('/v2/sesion', { headers: { 'X-Actor-Id': 'supervisor' } })).json() as { servidorId: string; revisionPermisos: string };
  return { 'X-Actor-Id': actor, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos };
}

async function leerNoche(app: ReturnType<typeof createApp>, consulta: string, cabeceras: Record<string, string> = {}) {
  const respuesta = await app.request(`/noche${consulta}`, { headers: cabeceras });
  return { respuesta, cuerpo: respuesta.ok ? RespuestaNocheSchema.parse(await respuesta.json()) : await respuesta.json() };
}

test('GET /noche compone la noche pedida con su esquema, ventana configurada y conflictos explicados', async () => {
  const { app } = sembrar();
  const { respuesta, cuerpo } = await leerNoche(app, '?fecha=2026-12-10');
  assert.equal(respuesta.status, 200);
  assert.equal(respuesta.headers.get('cache-control'), 'no-store');
  const noche = RespuestaNocheSchema.parse(cuerpo);
  assert.deepEqual(noche.ventana, { cierre: '23:00', apertura: '05:30' });
  assert.equal(noche.origenVentana, 'configuracion');
  assert.equal(noche.sintetico, true);
  assert.equal(noche.zonas.length, 30);
  assert.equal(noche.noches.length, 8);
  assert.deepEqual(noche.conflictos.map((conflicto) => [conflicto.codigo, conflicto.trabajos]), [
    ['C-1', ['evt-plan-IOT-S-001', 'evt-plan-IOT-S-002']],
    ['C-2', ['evt-plan-IOT-S-003', 'evt-plan-IOT-S-004']],
  ]);
  assert.match(noche.conflictos[0]!.frase, /^IOT-S-001 pide corte de tracción mientras IOT-S-002 necesita energía/);
});

test('GET /noche cambia la apertura por consulta y valida la ventana', async () => {
  const { app } = sembrar();
  const { cuerpo } = await leerNoche(app, '?fecha=2026-12-10&apertura=05:00');
  const noche = RespuestaNocheSchema.parse(cuerpo);
  assert.equal(noche.origenVentana, 'consulta');
  assert.ok(noche.conflictos.some((conflicto) => conflicto.reglas[0]!.reglaId === 'R04' && conflicto.ordenes[0] === 'IOT-S-005'));
  const invalida = await app.request('/noche?apertura=23:30');
  assert.equal(invalida.status, 400);
  assert.equal((await invalida.json()).error.detalles.campos[0].ruta, 'apertura');
});

test('la ventana por defecto sale de la tabla de configuración de la serie 020', async () => {
  const { db, app } = sembrar();
  db.prepare("UPDATE noche_ventana SET apertura = '05:00' WHERE id = 1").run();
  const noche = RespuestaNocheSchema.parse((await leerNoche(app, '?fecha=2026-12-10')).cuerpo);
  assert.deepEqual(noche.ventana, { cierre: '23:00', apertura: '05:00' });
  assert.equal(noche.apertura, '2026-12-11T05:00');
});

test('GET /noche filtra por empresa, zona y confianza sin perder la contraparte del choque', async () => {
  const { app } = sembrar();
  const porEmpresa = RespuestaNocheSchema.parse((await leerNoche(app, '?fecha=2026-12-10&empresa=Empresa%20Se%C3%B1ales')).cuerpo);
  assert.deepEqual(porEmpresa.conflictos.map((conflicto) => conflicto.codigo), ['C-1']);
  assert.ok(porEmpresa.trabajos.some((trabajo) => trabajo.empresa === 'Empresa Energía'));
  const pendiente = RespuestaNocheSchema.parse((await leerNoche(app, '?fecha=2026-12-14')).cuerpo);
  assert.equal(pendiente.conflictos.length, 0);
  assert.equal(pendiente.resumen.ocultosPorConfianza, 1);
  const conBaja = RespuestaNocheSchema.parse((await leerNoche(app, '?fecha=2026-12-14&confianza=baja')).cuerpo);
  assert.equal(conBaja.conflictos[0]?.decision, 'indeterminado');
  assert.equal((await app.request('/noche?confianza=total')).status, 400);
});

test('sin catálogo, el eje son las zonas de la noche; con catalogos_v2, sus zonas; la marca sale del propio dato', async () => {
  const { db, app } = sembrar(fixture.eventos);
  const sinCatalogo = RespuestaNocheSchema.parse((await leerNoche(app, '?fecha=2026-12-10')).cuerpo);
  assert.equal(sinCatalogo.zonas.length, 10);
  assert.equal(sinCatalogo.sintetico, true);
  const heredada = RespuestaNocheSchema.parse((await leerNoche(app, '?fecha=2026-12-09')).cuerpo);
  assert.deepEqual(heredada.zonas.map((zona) => zona.codigo), ['INT-A-B']);
  // Forma que escribe la importación (010): zonas en camelCase, más actividades y checklist; un nulo no tumba el eje.
  const zonasConNulo = catalogoZonas.zonas.map((zona, posicion) => (posicion === 0 ? { ...(zona as object), estacionPadre: null } : zona));
  db.prepare('INSERT INTO catalogos_v2 (version, importacion_id, contenido) VALUES (1, NULL, ?)')
    .run(JSON.stringify({ zonas: zonasConNulo, actividades: [], checklist: [] }));
  const conCatalogo = RespuestaNocheSchema.parse((await leerNoche(app, '?fecha=2026-12-10')).cuerpo);
  assert.equal(conCatalogo.zonas.length, 30);
});

test('GET /noche sin datos responde una noche vacía; el mantenedor la lee en solo lectura', async () => {
  const { app } = sembrar([]);
  const vacia = RespuestaNocheSchema.parse((await leerNoche(app, '?fecha=2026-12-10')).cuerpo);
  assert.deepEqual([vacia.trabajos.length, vacia.conflictos.length, vacia.noches.length], [0, 0, 0]);
  const mantenedor = await app.request('/noche', { headers: { 'X-Rol-Simulado': 'mantenedor' } });
  assert.equal(mantenedor.status, 200);
  assert.equal((await app.request('/noche', { headers: { 'X-Rol-Simulado': 'invitado' } })).status, 400);
  assert.equal((await app.request('/noche?fecha=2026-02-30')).status, 400);
});

test('GET /v2/conflictos devuelve decisiones por regla con su esquema, IDs de origen y sin caché', async () => {
  const { app } = sembrar();
  const respuesta = await app.request('/v2/conflictos?desde=2026-12-10&hasta=2026-12-12', { headers: await cabecerasV2(app, 'operador') });
  assert.equal(respuesta.status, 200);
  assert.equal(respuesta.headers.get('cache-control'), 'no-store');
  const cuerpo = RespuestaConflictosSchema.parse(await respuesta.json());
  assert.equal(cuerpo.versionCatalogoReglas, 1);
  assert.equal(cuerpo.corteSeq, String(sembrados.length));
  assert.deepEqual(cuerpo.decisiones.map((decision) => [decision.reglaId, decision.decision, decision.intervencionIds]), [
    ['R01', 'conflicto', ['evt-plan-IOT-S-001', 'evt-plan-IOT-S-002']],
    ['R02', 'conflicto', ['evt-plan-IOT-S-001', 'evt-plan-IOT-S-002']],
    ['R01', 'conflicto', ['evt-plan-IOT-S-003', 'evt-plan-IOT-S-004']],
    ['R01', 'conflicto', ['evt-plan-IOT-S-013', 'evt-plan-IOT-S-014']],
  ]);
});

test('P2-2 · GET /v2/conflictos usa la ventana configurada y la forma de aprobación, incluidas las indeterminadas', async () => {
  const { db, app } = sembrar();
  const cabeceras = await cabecerasV2(app);
  const consultar = async () => {
    const respuesta = await app.request('/v2/conflictos?desde=2026-12-10&hasta=2026-12-17', { headers: cabeceras });
    assert.equal(respuesta.status, 200);
    return RespuestaConflictosSchema.parse(await respuesta.json()).decisiones;
  };
  const decisiones = await consultar();
  const pendiente = decisiones.find((decision) => decision.reglaId === 'R04' && decision.decision === 'indeterminado');
  assert.ok(pendiente);
  assert.deepEqual(Object.keys(pendiente).sort(), ['decision', 'explicacion', 'intervencionIds', 'parametros', 'reglaId', 'severidad']);

  const invadeApertura = (decision: typeof pendiente) => decision.reglaId === 'R04'
    && decision.decision === 'conflicto' && decision.intervencionIds.includes('evt-plan-IOT-S-005');
  assert.equal(decisiones.some(invadeApertura), false);
  db.prepare("UPDATE noche_ventana SET apertura = '05:00' WHERE id = 1").run();
  assert.ok((await consultar()).some(invadeApertura));
});

test.each([
  ['', 'desde'],
  ['?desde=2026-12-10', 'hasta'],
  ['?desde=2026-12-10&hasta=2026-12-10', 'hasta'],
  ['?desde=2026-12-01&hasta=2027-01-02', 'hasta'],
  ...['confianza=alta', 'empresa=Empresa', 'zona=EST-R', 'apertura=05:00', 'cierre=22:00', 'corte=0']
    .map((parametro) => [`?desde=2026-12-10&hasta=2026-12-11&${parametro}`, parametro.split('=')[0]]),
])('GET /v2/conflictos%s responde 400 con el sobre v2', async (consulta, ruta) => {
  const { app } = sembrar([]);
  const respuesta = await app.request(`/v2/conflictos${consulta}`, { headers: await cabecerasV2(app) });
  assert.equal(respuesta.status, 400);
  assert.equal(respuesta.headers.get('cache-control'), 'no-store');
  const cuerpo = await respuesta.json() as { error: { codigo: string; detalles: { campos: Array<{ ruta: string }> } }; peticionId: string };
  assert.equal(cuerpo.error.codigo, 'SOLICITUD_INVALIDA');
  assert.equal(cuerpo.error.detalles.campos[0]?.ruta, ruta);
  assert.match(cuerpo.peticionId, /^[0-9a-f-]{36}$/);
});

test('P2-2 · GET /v2/conflictos exige el actor inscrito y el contexto del registro común; el rol simulado no vale', async () => {
  const { app } = sembrar();
  const pedir = async (cabeceras: Record<string, string>) => {
    const respuesta = await app.request('/v2/conflictos?desde=2026-12-10&hasta=2026-12-11', { headers: cabeceras });
    return [respuesta.status, respuesta.ok ? 'ok' : ((await respuesta.json()) as { error: { codigo: string } }).error.codigo];
  };
  assert.deepEqual(await pedir({}), [401, 'ACTOR_NO_RECONOCIDO']);
  assert.deepEqual(await pedir({ 'X-Rol-Simulado': 'supervisor' }), [401, 'ACTOR_NO_RECONOCIDO']);
  assert.deepEqual(await pedir({ 'X-Actor-Id': 'operador' }), [409, 'CONTEXTO_CAMBIO']);
  assert.deepEqual(await pedir(await cabecerasV2(app, 'operador')), [200, 'ok']);
  assert.deepEqual(await pedir(await cabecerasV2(app, 'supervisor')), [200, 'ok']);
  assert.deepEqual(await pedir(await cabecerasV2(app, 'mantenedor')), [403, 'ACCION_NO_PERMITIDA']);
  assert.deepEqual(await pedir(await cabecerasV2(app, 'desconocido')), [401, 'ACTOR_NO_RECONOCIDO']);
});

test('lee las intervenciones del registro común y limita los conflictos v2 a trabajos activos', async () => {
  const { db, app } = sembrar([]);
  sembrarCatalogoDePrueba(db);
  const sesion = await (await app.request('/v2/sesion', { headers: { 'X-Actor-Id': 'supervisor' } })).json() as { servidorId: string; revisionPermisos: string };
  const cabeceras = { 'X-Actor-Id': 'supervisor', 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos, 'Content-Type': 'application/json' };
  const planificar = async (numeroIot: string, extra: Record<string, unknown>) => {
    const propuesta = {
      id: randomUUID(), dispositivoId: randomUUID(), intervencionId: randomUUID(), versionBase: 0,
      capturadoEnDispositivo: '2026-12-10T21:30:00-05:00', tipo: 'intervencion-planificada',
      datos: { plan: { numeroIot, empresa: 'Empresa Prueba', tipo: 'prueba', descripcion: 'Sintético', zona: 'INT-A-B', via: '1',
        inicio: { fecha: '2026-12-10', hora: '23:10' }, fin: { fecha: '2026-12-10', hora: '23:50' }, ...extra } },
    };
    const respuesta = await app.request('/v2/eventos', { method: 'POST', headers: cabeceras, body: JSON.stringify(propuesta) });
    assert.equal(respuesta.status, 201);
    return propuesta;
  };
  const corte = await planificar('SINT-A', { requiereCorteTraccion: true });
  const energia = await planificar('SINT-B', { requiereEnergia: true });
  const cancelada = await planificar('SINT-C', {});
  const cancelacion = { ...cancelada, id: randomUUID(), versionBase: 1, tipo: 'intervencion-cancelada', datos: { motivo: 'Prueba' } };
  assert.equal((await app.request('/v2/eventos', { method: 'POST', headers: cabeceras, body: JSON.stringify(cancelacion) })).status, 201);
  const aprobada = await planificar('SINT-D', {});
  db.prepare("UPDATE proyecciones_v2 SET estado = 'aprobada', estado_json = json_set(estado_json, '$.estado', 'aprobada') WHERE intervencion_id = ?")
    .run(aprobada.intervencionId);

  const cuerpo = RespuestaConflictosSchema.parse(await (await app.request('/v2/conflictos?desde=2026-12-10&hasta=2026-12-11', { headers: await cabecerasV2(app) })).json());
  assert.equal(cuerpo.corteSeq, '5');
  assert.deepEqual(cuerpo.decisiones.map((decision) => [decision.reglaId, decision.intervencionIds]), [
    ['R01', [corte.intervencionId, energia.intervencionId]],
    ['R02', [corte.intervencionId, energia.intervencionId]],
  ]);
  const noche = RespuestaNocheSchema.parse((await leerNoche(app, '?fecha=2026-12-10')).cuerpo);
  assert.deepEqual(noche.trabajos.map((trabajo) => trabajo.orden), ['SINT-A', 'SINT-B', 'SINT-D']);
});

test('P2-2 · /v2/conflictos responde 413 por encima de 1 000 candidatas (contrato); /noche dibuja 3 000 en una noche', async () => {
  const zona = { codigo: 'EST-P', nombre: 'Estación Prueba', tipo: 'estacion', ordenLineal: 1 };
  const masivas = (cantidad: number) => Array.from({ length: cantidad }, (_, posicion) => ({
    id: `evt-masiva-${posicion}`, tipo: 'intervencion-programada', creadoEn: '2026-12-09T20:00:00.000Z',
    payload: {
      numeroIot: `SINT-${posicion}`, empresa: `Empresa ${posicion % 5}`, tipo: 'mantenimiento', descripcion: 'Carga sintética',
      inicio: { fecha: `2026-12-${String(10 + (posicion % 14)).padStart(2, '0')}`, hora: '23:00' }, fin: { hora: '23:40' },
      zona: { ...zona, codigo: `EST-P${posicion % 60}`, ordenLineal: posicion % 60 }, via: '1',
    },
  }));
  assert.equal(LIMITE_CANDIDATAS_V2, 1000);
  const { app } = sembrar(masivas(LIMITE_CANDIDATAS_V2));
  const inicio = performance.now();
  const respuesta = await app.request('/v2/conflictos?desde=2026-12-10&hasta=2027-01-09', { headers: await cabecerasV2(app) });
  assert.equal(respuesta.status, 200);
  assert.ok(performance.now() - inicio < 3000);
  assert.ok(RespuestaConflictosSchema.parse(await respuesta.json()).decisiones.length > 0);

  const { app: v2Excedida } = sembrar(masivas(LIMITE_CANDIDATAS_V2 + 1));
  const excedida = await v2Excedida.request('/v2/conflictos?desde=2026-12-10&hasta=2027-01-09', { headers: await cabecerasV2(v2Excedida) });
  assert.equal(excedida.status, 413);
  assert.equal((await excedida.json()).error.codigo, 'LIMITE_EXCEDIDO');

  // Una zona propia por trabajo: esta prueba mide el tope de la pantalla, no el coste de los choques (eso lo mide el dominio y el E2E).
  const enUnaNoche = (cantidad: number) => masivas(cantidad).map((evento, posicion) => ({
    ...evento, payload: { ...evento.payload, inicio: { fecha: '2026-12-10', hora: '23:00' }, zona: { ...zona, codigo: `EST-U${posicion}`, ordenLineal: posicion * 10 } },
  }));
  const { app: pantalla } = sembrar(enUnaNoche(3000));
  const noche = await pantalla.request('/noche?fecha=2026-12-10');
  assert.equal(noche.status, 200);
  assert.equal(RespuestaNocheSchema.parse(await noche.json()).resumen.trabajos, 3000);
  const { app: saturada } = sembrar(enUnaNoche(LIMITE_CANDIDATAS + 1));
  assert.equal((await saturada.request('/noche?fecha=2026-12-10')).status, 413);
});

/** Registro común v2 con la sesión del supervisor: planifica planes sintéticos por `POST /v2/eventos`. */
async function registroV2(app: ReturnType<typeof createApp>) {
  const sesion = await (await app.request('/v2/sesion', { headers: { 'X-Actor-Id': 'supervisor' } })).json() as { servidorId: string; revisionPermisos: string };
  const cabeceras = { 'X-Actor-Id': 'supervisor', 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos, 'Content-Type': 'application/json' };
  return async (plan: Record<string, unknown>) => {
    const propuesta = {
      id: randomUUID(), dispositivoId: randomUUID(), intervencionId: randomUUID(), versionBase: 0,
      capturadoEnDispositivo: '2026-12-10T21:30:00-05:00', tipo: 'intervencion-planificada',
      datos: { plan: { empresa: 'Empresa Prueba', tipo: 'prueba', descripcion: 'Sintético', zona: 'INT-A-B', via: '1', ...plan } },
    };
    const respuesta = await app.request('/v2/eventos', { method: 'POST', headers: cabeceras, body: JSON.stringify(propuesta) });
    assert.equal(respuesta.status, 201, await respuesta.clone().text());
    return propuesta.intervencionId;
  };
}

test('P1-1 · un plan v2 con zonasEstacion aparece en la noche y su choque llega a /v2/conflictos', async () => {
  const { db, app } = sembrar([]);
  sembrarCatalogoDePrueba(db);
  const planificar = await registroV2(app);
  const horario = { inicio: { fecha: '2026-12-10', hora: '23:10' }, fin: { fecha: '2026-12-10', hora: '23:50' } };
  const corte = await planificar({ numeroIot: 'SINT-ANDEN', zonasEstacion: ['Andén norte', 'Cuarto técnico'], requiereCorteTraccion: true, ...horario });
  const energia = await planificar({ numeroIot: 'SINT-ENERGIA', requiereEnergia: true, ...horario });
  const noche = RespuestaNocheSchema.parse((await leerNoche(app, '?fecha=2026-12-10')).cuerpo);
  assert.deepEqual(noche.trabajos.map((trabajo) => [trabajo.id, trabajo.orden]), [[corte, 'SINT-ANDEN'], [energia, 'SINT-ENERGIA']]);
  assert.deepEqual(noche.conflictos.map((conflicto) => conflicto.reglas.map((regla) => regla.reglaId)), [['R02', 'R01']]);
  const v2 = RespuestaConflictosSchema.parse(await (await app.request('/v2/conflictos?desde=2026-12-10&hasta=2026-12-11', { headers: await cabecerasV2(app) })).json());
  assert.ok(v2.decisiones.some((decision) => decision.reglaId === 'R02' && decision.decision === 'conflicto' && decision.intervencionIds.join() === [corte, energia].join()));
});

test('P1-2 · la guarda de aprobación no cambia por tener un vecino en otra vía: R04 no entra por el bucle de pares', async () => {
  const { db, app } = sembrar([]);
  sembrarCatalogoDePrueba(db);
  const planificar = await registroV2(app);
  const proyeccion = (id: string) => JSON.parse((db.prepare('SELECT estado_json FROM proyecciones_v2 WHERE intervencion_id = ?').get(id) as { estado_json: string }).estado_json) as ProyeccionV2;
  const tarde = await planificar({ numeroIot: 'SINT-TARDE', inicio: { fecha: '2026-12-11', hora: '04:30' }, fin: { fecha: '2026-12-11', hora: '05:45' } });
  assert.deepEqual(evaluarAprobacion(db, proyeccion(tarde)).decisiones, []);
  await planificar({ numeroIot: 'SINT-VIA2', via: '2', inicio: { fecha: '2026-12-11', hora: '04:00' }, fin: { fecha: '2026-12-11', hora: '05:00' } });
  assert.deepEqual(evaluarAprobacion(db, proyeccion(tarde)).decisiones, []);
});

test('Línea proyecta trabajos, empresas y conflictos dentro de la empresa de la sesión', async () => {
  const { app, db } = sembrar();
  db.prepare('UPDATE actores_v2 SET empresa_clave = ? WHERE id = ?').run('empresa señales', 'mantenedor');
  const cabeceras = await cabecerasV2(app, 'mantenedor');
  const ruta = '/noche?fecha=2026-12-10&confianza=baja';
  const respuesta = await app.request(ruta, { headers: { ...cabeceras, 'X-Rol-Simulado': 'supervisor' } });
  assert.equal(respuesta.status, 200);
  const propia = RespuestaNocheSchema.parse(await respuesta.json());
  assert.deepEqual(propia.empresas, ['Empresa Señales']);
  assert.ok(propia.trabajos.length > 0 && propia.trabajos.every(({ empresa }) => empresa === 'Empresa Señales'));
  assert.ok(propia.conflictos.every(({ ordenes }) => !ordenes.includes('IOT-S-001')));
  const ajena = RespuestaNocheSchema.parse(await (await app.request(`${ruta}&empresa=Empresa%20Energ%C3%ADa`, { headers: cabeceras })).json());
  assert.equal(ajena.trabajos.length, 0);
  assert.equal((await app.request(ruta, { headers: { ...cabeceras, 'X-Revision-Permisos': 'previa' } })).status, 409);
  const general = RespuestaNocheSchema.parse(await (await app.request(ruta, { headers: await cabecerasV2(app, 'operador') })).json());
  assert.ok(general.empresas.includes('Empresa Señales') && general.empresas.includes('Empresa Energía'));
});
