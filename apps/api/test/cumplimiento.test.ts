import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import ExcelJS from 'exceljs';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { leerIntervencionesAlCorte } from '../src/rutas/cumplimiento/registro.js';
import { cabecerasIndicadores, eventoSintetico, periodoSintetico, planSintetico, prepararRegistroSintetico } from './cumplimiento.fixture.js';
import { comprobarRutaReservada } from './ruta-reservada.js';

let db: Database.Database;
let app: ReturnType<typeof createApp>;

function iniciarBase(ultimoSeq?: bigint) {
  db = new Database(':memory:');
  app = createApp(db);
  prepararRegistroSintetico(db, ultimoSeq);
}

beforeEach(() => iniciarBase());
afterEach(() => db.close());

const indicadores = `/v2/indicadores?${periodoSintetico}`;
const exportar = `/v2/exportar?${periodoSintetico}`;
const sesion = { headers: cabecerasIndicadores };
const errorV2 = z.strictObject({ error: z.object({ codigo: z.string(), mensaje: z.string() }), peticionId: z.uuidv4() });

const columnas = {
  Exclusiones: ['intervencionId', 'empresa', 'sistema', 'inicioUtc', 'codigo', 'motivo'],
  Hallazgos: ['hallazgoId', 'intervencionId', 'empresa', 'sistema', 'clase', 'severidad', 'estado', 'descripcion', 'registradoEn', 'cerradoEn', 'evidenciaCantidad'],
  NoConformidades: ['hallazgoId', 'intervencionId', 'empresa', 'sistema', 'clase', 'severidad', 'estado', 'descripcion', 'registradoEn', 'cerradoEn', 'evidenciaCantidad'],
  Metadatos: ['desde', 'hasta', 'zonaHoraria', 'corteSeq', 'versionCriterio', 'criterio', 'inicioIndeterminado', 'exportacionVersion'],
} as const;

const esquemaCumplimiento = z.strictObject({
  empresa: z.string(), sistema: z.string(), programadas: z.int().nonnegative(),
  numerador: z.int().nonnegative(), denominador: z.int().nonnegative(), excluidas: z.int().nonnegative(),
  proporcion: z.number().min(0).max(1).nullable(), versionCriterio: z.literal('plan-aprobado-v1'),
  corteSeq: z.string().regex(/^\d+$/),
});
const esquemaHallazgo = z.strictObject({
  hallazgoId: z.string(), intervencionId: z.string(), empresa: z.string(), sistema: z.string(),
  clase: z.enum(['observacion', 'no_conformidad']), severidad: z.enum(['menor', 'mayor', 'crítica']),
  estado: z.enum(['abierto', 'cerrado']), descripcion: z.string(), registradoEn: z.iso.datetime(),
  cerradoEn: z.iso.datetime().nullable(), evidenciaCantidad: z.int().nonnegative(),
});
const esquemaInforme = z.strictObject({
  cumplimiento: z.array(esquemaCumplimiento),
  trabajos: z.array(z.strictObject({
    intervencionId: z.string(), referencia: z.string().nullable(), descripcion: z.string(), empresa: z.string(), sistema: z.string(),
    estado: z.enum(['aprobado', 'pendiente', 'cancelado', 'sin_hora']),
    estadoCustodia: z.enum(['planificada', 'entregada', 'recibida', 'verificada', 'aprobada', 'cancelada']),
  })),
  exclusiones: z.array(z.strictObject({
    intervencionId: z.string(), empresa: z.string(), sistema: z.string(), inicioUtc: z.iso.datetime().nullable(),
    codigo: z.enum(['CANCELADA', 'INICIO_INDETERMINADO']), motivo: z.string(),
  })),
  hallazgos: z.array(esquemaHallazgo), noConformidades: z.array(esquemaHallazgo),
  metadatos: z.strictObject({
    desde: z.iso.datetime(), hasta: z.iso.datetime(), zonaHoraria: z.literal('America/Guayaquil'),
    corteSeq: z.string().regex(/^\d+$/), versionCriterio: z.literal('plan-aprobado-v1'), criterio: z.string().min(1),
    inicioIndeterminado: z.int().nonnegative(), exportacionVersion: z.literal(2),
  }),
});

async function leerInforme(ruta = indicadores, contexto = sesion) {
  const respuesta = await app.request(ruta, contexto);
  expect(respuesta.status).toBe(200);
  expect(respuesta.headers.get('cache-control')).toBe('no-store');
  return esquemaInforme.parse(await respuesta.json());
}

test('conserva la reserva de v1', async () => {
  await comprobarRutaReservada('GET', '/cumplimiento', 'cumplimiento');
});

test('reconstruye todos los estados de custodia de C-SYNC al corte solicitado', async () => {
  eventoSintetico(db, '0002', 'entrega-registrada');
  eventoSintetico(db, '0002', 'recepcion-registrada');
  eventoSintetico(db, '0002', 'verificacion-registrada');
  eventoSintetico(db, '0002', 'aprobacion-registrada');

  const estados = [11n, 12n, 13n, 14n, 15n].map((corte) =>
    leerIntervencionesAlCorte(db, corte).find(({ id }) => id === '0002')?.estado,
  );
  expect(estados).toEqual(['planificada', 'entregada', 'recibida', 'verificada', 'aprobada']);
  const respuesta = await app.request(`${exportar}&corte=12`, sesion);
  expect(respuesta.status).toBe(200);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(await respuesta.arrayBuffer());
  expect(libro.getWorksheet('Trabajos')!.getCell('F3').value).toBe('Entregado, pendiente de aprobación');
});

test('reconstruye altas y replanificaciones importadas con zona de estación en texto libre', async () => {
  db.close();
  db = new Database(':memory:');
  app = createApp(db);
  const respuesta = await app.request('/v2/sesion', { headers: { 'X-Actor-Id': 'supervisor' } });
  expect(respuesta.status).toBe(200);
  const { servidorId, revisionPermisos } = await respuesta.json();
  const headers = { 'X-Actor-Id': 'supervisor', 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos };

  for (const sistema of ['Sistema inicial', 'Sistema ajustado']) {
    const libro = new ExcelJS.Workbook();
    libro.addWorksheet('zonas').addRows([
      ['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z-PRUEBA', 'Estación de prueba', 'estacion', 1],
    ]);
    libro.addWorksheet('intervenciones').addRows([
      ['numero_orden', 'empresa', 'tipo', 'fecha_inicio', 'hora_inicio', 'hora_fin', 'zona', 'zonas_estacion', 'descripcion', 'sistema'],
      ['ORD-CF', 'Empresa Ficticia', 'prueba', '2026-12-09', '21:00', '21:30', 'Z-PRUEBA', 'Andén y vestíbulo', 'Ensayo sintético', sistema],
    ]);
    const id = randomUUID();
    const cuerpo = new FormData();
    cuerpo.set('archivo', new Blob([new Uint8Array(await libro.xlsx.writeBuffer())]), 'prueba.xlsx');
    cuerpo.set('versionPlantilla', '1');
    cuerpo.set('id', id);
    const preparada = await app.request('/v2/importaciones', { method: 'POST', headers, body: cuerpo });
    expect(preparada.status).toBe(201);
    const { revision } = await preparada.json();
    const aplicada = await app.request(`/v2/importaciones/${id}/aplicar`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ revision }),
    });
    expect(aplicada.status).toBe(200);
  }
  expect((await leerInforme(indicadores, { headers })).cumplimiento).toMatchObject([{ sistema: 'Sistema ajustado', corteSeq: '2' }]);
  expect((await leerInforme(`${indicadores}&corte=1`, { headers })).cumplimiento).toMatchObject([{ sistema: 'Sistema inicial', corteSeq: '1' }]);
});

test('reconstruye el corte y concilia todas las celdas del XLSX con la misma consulta JSON', async () => {
  const anterior = await leerInforme();
  expect(anterior.metadatos).toMatchObject({ desde: '2026-12-09T05:00:00.000Z', hasta: '2026-12-11T05:00:00.000Z', corteSeq: '11', inicioIndeterminado: 1 });
  expect(anterior.cumplimiento[1]).toMatchObject({ programadas: 3, numerador: 1, denominador: 2, excluidas: 1, proporcion: 0.5 });
  expect(anterior.hallazgos).toMatchObject([{ hallazgoId: '007', descripcion: '=1+1', evidenciaCantidad: 2, estado: 'cerrado' }]);
  eventoSintetico(db, '0001', 'hallazgo-registrado', {
    hallazgoId: '008', clase: 'observacion', severidad: 'crítica', descripcion: 'Reapertura sintética',
  });
  expect((await leerInforme()).cumplimiento[1]?.numerador).toBe(0);
  expect(await leerInforme(`${indicadores}&corte=11`)).toEqual(anterior);

  const respuesta = await app.request(`${exportar}&corte=11`, sesion);
  expect(respuesta.status).toBe(200);
  expect(respuesta.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  expect(respuesta.headers.get('content-disposition')).toBe('attachment; filename="ventana-segura.xlsx"');
  expect(respuesta.headers.get('cache-control')).toBe('no-store');
  expect(respuesta.headers.get('x-content-type-options')).toBe('nosniff');
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(await respuesta.arrayBuffer());
  const resumen = libro.getWorksheet('Cumplimiento')!;
  expect(Object.values(resumen.getRow(1).values)).toEqual(['Empresa', 'Sistema', 'Aprobados', 'Programados elegibles', 'Sin aprobar',
    'Cancelados', 'Cumplimiento (%)', 'Versión del criterio', 'Corte']);
  expect(Object.values(resumen.getRow(3).values)).toEqual(['Empresa Ficticia', 'Sistema A', 1, 2, 1, 1, 0.5, 'plan-aprobado-v1', '11']);
  expect(Object.values(resumen.lastRow!.values)).toEqual(['Total', '', 1, 3, 2, 1, 1 / 3, 'plan-aprobado-v1', '11']);
  expect(resumen.lastRow?.getCell(7).numFmt).toBe('0.00%');
  const trabajos = libro.getWorksheet('Trabajos')!;
  expect(Object.values(trabajos.getRow(1).values)).toEqual(['ID de trabajo', 'Referencia', 'Descripción', 'Empresa', 'Sistema', 'Estado']);
  expect(trabajos.rowCount).toBe(anterior.trabajos.length + 1);
  expect(Object.values(trabajos.getColumn(6).values)).toEqual(['Estado', 'Aprobado', 'Sin entregar', 'Cancelado', 'Sin hora de inicio', 'Sin entregar']);
  expect(Object.values(trabajos.getRow(2).values)).toEqual(['0001', '0001', 'Trabajo sintético', 'Empresa Ficticia', 'Sistema A', 'Aprobado']);

  const hojas = {
    Exclusiones: anterior.exclusiones,
    Hallazgos: anterior.hallazgos,
    NoConformidades: anterior.noConformidades,
    Metadatos: [anterior.metadatos],
  } satisfies Record<keyof typeof columnas, readonly object[]>;
  expect(libro.worksheets.map(({ name }) => name)).toEqual(['Cumplimiento', 'Trabajos', ...Object.keys(hojas)]);
  for (const nombre of Object.keys(hojas) as (keyof typeof hojas)[]) {
    const hoja = libro.getWorksheet(nombre)!;
    expect(hoja.rowCount).toBe(hojas[nombre].length + 1);
    hojas[nombre].forEach((fila, i) => {
      expect(columnas[nombre].map((_, j) => hoja.getCell(i + 2, j + 1).value))
        .toEqual(columnas[nombre].map((columna) => Reflect.get(fila, columna)));
    });
  }
  expect(db.prepare('SELECT objetivo, resultado FROM auditoria_v2 WHERE accion = ?').all('exportar')).toEqual([{ objetivo: '11', resultado: 'aceptado' }]);
});

test.each(['/v2/indicadores', '/v2/exportar'])('%s aplica sesión, roles, rango y corte en las dos rutas', async (ruta) => {
  const completa = `${ruta}?${periodoSintetico}`;
  const casos: [string, HeadersInit, number, string][] = [
    [completa, {}, 401, 'ACTOR_NO_RECONOCIDO'],
    [completa, { ...cabecerasIndicadores, 'X-Actor-Id': 'operador' }, 403, 'ACCION_NO_PERMITIDA'],
    [completa, { ...cabecerasIndicadores, 'X-Servidor-Id': 'otro' }, 409, 'CONTEXTO_CAMBIO'],
    [ruta, cabecerasIndicadores, 400, 'SOLICITUD_INVALIDA'],
    [`${ruta}?desde=2026-02-29&hasta=2026-03-03`, cabecerasIndicadores, 400, 'SOLICITUD_INVALIDA'],
    [`${ruta}?desde=2026-01-01&hasta=2026-02-02`, cabecerasIndicadores, 400, 'SOLICITUD_INVALIDA'],
    [`${ruta}?desde=2026-12-09&hasta=2026-12-09`, cabecerasIndicadores, 400, 'SOLICITUD_INVALIDA'],
    [`${completa}&corte=12`, cabecerasIndicadores, 400, 'SOLICITUD_INVALIDA'],
    [`${completa}&corte=0&corte=11`, cabecerasIndicadores, 400, 'SOLICITUD_INVALIDA'],
  ];
  for (const [url, headers, estado, codigo] of casos) {
    const respuesta = await app.request(url, { headers });
    expect(respuesta.status, url).toBe(estado);
    expect(respuesta.headers.get('cache-control')).toBe('no-store');
    expect(errorV2.parse(await respuesta.json()).error.codigo).toBe(codigo);
  }
});

test('conserva cortes SQLite más allá de la precisión de number y admite corte cero', async () => {
  expect((await leerInforme(`${indicadores}&corte=0`)).cumplimiento).toEqual([]);
  db.close();
  iniciarBase(9007199254740993n);
  expect((await leerInforme()).metadatos.corteSeq).toBe('9007199254740993');
  expect((await leerInforme(`${indicadores}&corte=9007199254740992`)).hallazgos[0]?.estado).toBe('abierto');
});

test('rechaza resultados que superan 10 000 filas combinadas antes de responder o crear el libro', async () => {
  db.exec(`WITH RECURSIVE n(i) AS (VALUES (1) UNION ALL SELECT i + 1 FROM n WHERE i < 6000)
    INSERT INTO identidades_v2 (id, empresa_clave) SELECT 'extra-' || i, 'empresa ficticia' FROM n;`);
  db.prepare(`
    INSERT INTO eventos_v2 (id, intervencion_id, tipo, sincronizado_en, datos_json, version,
      esquema, actor_id, rol, revision_permisos, huella_solicitud, avisos_json)
    SELECT id, id, 'intervencion-planificada', '2026-12-10T03:00:00.000Z', ?,
      1, 2, 'supervisor', 'supervisor', '1', 'sintetico', '[]'
    FROM identidades_v2 WHERE id GLOB 'extra-*'`).run(JSON.stringify(planSintetico('orden-sintetica', null)));
  for (const ruta of [indicadores, exportar]) {
    const respuesta = await app.request(ruta, sesion);
    expect(respuesta.status).toBe(413);
    expect(errorV2.parse(await respuesta.json()).error.codigo).toBe('LIMITE_EXCEDIDO');
  }
});
