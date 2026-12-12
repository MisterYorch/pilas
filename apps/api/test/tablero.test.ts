import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { expect, test, vi } from 'vitest';
import { AckV2Schema, ErrorV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { RespuestaActividadSchema, RespuestaTableroSchema } from '../../../packages/dominio/src/tablero/index.js';
import { migrar } from '../src/migraciones/index.js';
import { consultarTrabajos } from '../src/rutas/tablero/datos.js';
import type { EntornoApi } from '../src/entorno.js';
import { tablero } from '../src/rutas/tablero.js';
import { entornoEntrega, fotosEntrega } from './entrega-fixture.js';

const rango = '/v2/tablero?desde=2026-12-09&hasta=2026-12-10';

function montar({ db }: { db: Database.Database }) {
  return new Hono<EntornoApi>()
    .use('*', (c, next) => { c.set('db', db); return next(); })
    .route('/', tablero);
}

test('lee un tablero estricto por noche y por sesión, con evidencia del catálogo, riesgo y conflictos', async () => {
  const entorno = entornoEntrega();
  try {
    const { db, confirmar, cabeceras, propuesta, plan, id } = entorno;
    db.prepare(`UPDATE catalogos_v2 SET contenido = json_set(contenido, '$.actividades', json(?)) WHERE version=1`)
      .run(JSON.stringify([
        { codigo: 'ACT-DEMO', empresa: plan.empresa, duracionMin: 45 },
        { codigo: 'ACT-DEMO', empresa: 'Otra empresa ficticia', duracionMin: 90 },
      ]));
    db.prepare('INSERT INTO riesgo VALUES (?, ?, ?, ?, ?, ?)').run(plan.zona, 'soportes de prueba', 'fallas', '2026-12-09', 0, '{}');
    db.prepare('INSERT INTO riesgo VALUES (?, ?, ?, ?, ?, ?)').run(plan.zona, 'soportes de prueba', 'fallas', '2026-12-10', 4, '{}');
    const alta = await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: {
      plan: { ...plan, codigoActividad: 'ACT-DEMO', sistema: 'Soportes de prueba', categoriaRiesgo: 'alta' },
    } }));
    const otra = randomUUID();
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: {
      plan: { ...plan, empresa: 'Otra empresa ficticia', codigoActividad: 'ACT-DEMO' },
    } }, otra));
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: {
      plan: { ...plan, numeroIot: 'INCLUIDA', inicio: { fecha: '2026-12-09' }, fin: undefined },
    } }, randomUUID()));
    for (const [alias, fecha, hora] of [['FUERA-ANTES', '2026-12-09', '11:59'], ['FUERA-DESPUES', '2026-12-10', '12:00']]) {
      await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: {
        plan: { ...plan, numeroIot: alias, inicio: { fecha, hora }, fin: undefined },
      } }, randomUUID()));
    }
    const app = montar(entorno);
    const supervisor = await cabeceras('supervisor');
    const mantenedor = await cabeceras('mantenedor');
    const operador = await cabeceras('operador');
    expect((await app.request(rango)).status).toBe(401);
    expect((await app.request(`${rango}&rol=supervisor`, { headers: mantenedor })).status).toBe(403);
    expect((await app.request(`${rango}&rol=supervisor&rol=supervisor`, { headers: supervisor })).status).toBe(400);
    expect((await app.request('/v2/tablero?desde=2026-02-30', { headers: supervisor })).status).toBe(400);
    expect((await app.request('/v2/tablero?desde=2026-12-10&hasta=2026-12-09', { headers: supervisor })).status).toBe(400);
    expect((await app.request('/v2/tablero', { headers: { ...supervisor, 'X-Revision-Permisos': 'previa' } })).status).toBe(409);

    const respuesta = await app.request(rango, { headers: supervisor });
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get('Cache-Control')).toBe('no-store');
    const lista = RespuestaTableroSchema.parse(await respuesta.json());
    expect(lista).toMatchObject({ rol: 'supervisor', desde: '2026-12-09', hasta: '2026-12-10' });
    expect(lista.trabajos).toHaveLength(3);
    expect(lista.trabajos.find((trabajo) => trabajo.id === id)).toMatchObject({
      version: 1, actualizadoEn: alta.sincronizadoEnServidor, estimadoMin: 45, estado: 'planificada',
      prioridad: 'media', puntajeRiesgo: 58.33, venceA: '2026-12-10T10:30:00.000Z',
      conflictos: expect.arrayContaining([expect.objectContaining({ codigo: 'R01', con: otra })]),
      comentarios: 0, necesitaMiAccion: false,
    });
    expect(lista.trabajos.find((trabajo) => trabajo.id === otra)?.estimadoMin).toBe(90);
    const alcance = RespuestaTableroSchema.parse(await (await app.request(rango, { headers: mantenedor })).json());
    expect(alcance.trabajos.map(({ referencia }) => referencia)).toEqual(['IOT-DEMO-07', 'INCLUIDA']);
    expect(alcance.trabajos[0]).toMatchObject({ checklistPendiente: 1, necesitaMiAccion: true });
    expect(alcance.trabajos.flatMap(({ conflictos }) => conflictos.map(({ con }) => con))).not.toContain(otra);
    const alcanzaOperador = RespuestaTableroSchema.parse(await (await app.request(rango, { headers: operador })).json());
    expect(alcanzaOperador.trabajos).toHaveLength(3);

    vi.setSystemTime(new Date('2026-12-10T14:00:00.000Z'));
    const defecto = RespuestaTableroSchema.parse(await (await app.request('/v2/tablero', { headers: supervisor })).json());
    expect(defecto).toEqual(lista);
  } finally {
    vi.useRealTimers();
    entorno.cerrar();
  }
});

test('la actividad ordena eventos, muestras de custodia y comentarios, con el mismo alcance de lectura', async () => {
  const entorno = entornoEntrega();
  try {
    const { db, id, plan, confirmar, propuesta, subir, request, cabeceras } = entorno;
    const alta = await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan } }));
    await confirmar('mantenedor', propuesta(1, { tipo: 'intervencion-iniciada', datos: {} }));
    const foto = await subir('mantenedor', fotosEntrega.antes);
    await confirmar('mantenedor', propuesta(2, { tipo: 'entrega-registrada', datos: { evidencias: [foto] } }));
    const texto = 'Comentario sintético sobre la vía de prueba.';
    const operador = await cabeceras('operador');
    const comentarioId = randomUUID();
    expect((await request('/v2/eventos', {
      method: 'POST', headers: { ...operador, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: comentarioId, dispositivoId: alta.dispositivoId, capturadoEnDispositivo: alta.capturadoEnDispositivo,
        versionBase: 3, tipo: 'comentario-agregado', payload: { intervencionId: id, texto },
      }),
    })).status).toBe(201);

    db.prepare('INSERT INTO actores_v2 VALUES (?, ?, ?)').run('mantenedor-ajeno', 'mantenedor', 'segunda empresa');
    const app = montar(entorno);
    const ruta = `/v2/intervenciones/${id}/actividad`;
    const ajeno = await cabeceras('mantenedor-ajeno');
    expect((await app.request(ruta, { headers: ajeno })).status).toBe(404);
    expect((await app.request('/v2/intervenciones/invalido/actividad', { headers: operador })).status).toBe(400);
    const respuesta = await app.request(ruta, { headers: operador });
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get('Cache-Control')).toBe('no-store');
    expect(RespuestaActividadSchema.parse(await respuesta.json())).toMatchObject({
      id,
      eventos: [
        { tipo: 'intervencion-planificada', resumen: 'Planificó la intervención.' },
        { tipo: 'intervencion-iniciada', resumen: 'Inició el trabajo.', actor: { rol: 'mantenedor', empresa: 'Empresa Ficticia' } },
        { tipo: 'entrega-registrada', adjuntos: [{ tipo: 'foto', id: foto }] },
        { id: comentarioId, tipo: 'comentario-agregado', actor: { rol: 'operador', nombre: 'Operador', empresa: null },
          texto, adjuntos: [] },
      ],
    });
    const listado = RespuestaTableroSchema.parse(await (await app.request(rango, { headers: operador })).json());
    expect(listado.trabajos[0]).toMatchObject({ id, estado: 'entregada', comentarios: 1, necesitaMiAccion: true });
  } finally {
    entorno.cerrar();
  }
});

function duplicarTrabajos(
  db: Database.Database, id: string, cantidad: number, estado: 'cancelada' | 'planificada', empresa = 'empresa ficticia',
) {
  const insertarIdentidad = db.prepare('INSERT INTO identidades_v2 VALUES (?, ?)');
  const insertarEvento = db.prepare(`
    INSERT INTO eventos_v2 (id, intervencion_id, version, esquema, tipo, actor_id, rol, revision_permisos,
      sincronizado_en, huella_solicitud, datos_json, avisos_json)
    SELECT ?, ?, version, esquema, tipo, actor_id, rol, revision_permisos,
      sincronizado_en, huella_solicitud, datos_json, avisos_json
    FROM eventos_v2 WHERE intervencion_id = ? RETURNING seq
  `);
  const insertarProyeccion = db.prepare(`
    INSERT INTO proyecciones_v2
    SELECT @otro, version, @seq, catalogo_version, inicio_utc, fin_utc, zona, sistema_clave,
      @estado, json_set(estado_json, '$.id', @otro, '$.estado', @estado)
    FROM proyecciones_v2 WHERE intervencion_id = @id
  `);
  db.transaction(() => {
    for (let i = 0; i < cantidad; i++) {
      const otro = randomUUID();
      insertarIdentidad.run(otro, empresa);
      const { seq } = insertarEvento.get(randomUUID(), otro, id) as { seq: number };
      insertarProyeccion.run({ id, otro, seq, estado });
    }
  })();
}

test('acota los conflictos en una zona con mil trabajos simultáneos', async () => {
  const entorno = entornoEntrega();
  try {
    const { db, id, plan, confirmar, propuesta, cabeceras } = entorno;
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan } }));
    duplicarTrabajos(db, id, 999, 'planificada');
    const respuesta = await montar(entorno).request(rango, { headers: await cabeceras('supervisor') });
    expect(respuesta.status).toBe(200);
    const { trabajos } = RespuestaTableroSchema.parse(await respuesta.json());
    expect(trabajos).toHaveLength(1000);
    expect(trabajos.every(({ id, conflictos, etiquetas }) => conflictos.length <= 20
      && conflictos.some((conflicto) => conflicto.codigo === 'conflictos-truncados'
        && conflicto.con === id && conflicto.severidad === 'por-confirmar'
        && conflicto.regla.startsWith('Análisis parcial'))
      && etiquetas.includes('conflictos-truncados'))).toBe(true);
  } finally {
    entorno.cerrar();
  }
});

test('acepta 5000 trabajos visibles y devuelve 413 antes de procesar el excedente', async () => {
  const entorno = entornoEntrega();
  try {
    const { db, id, plan, confirmar, propuesta, cabeceras } = entorno;
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan } }));
    duplicarTrabajos(db, id, 4999, 'cancelada');
    duplicarTrabajos(db, id, 1, 'cancelada', 'empresa ajena');
    const app = montar(entorno);
    const supervisor = await cabeceras('supervisor');
    const mantenedor = await cabeceras('mantenedor');
    const exceso = await app.request(rango, { headers: supervisor });
    expect(exceso.status).toBe(413);
    expect(ErrorV2Schema.parse(await exceso.json()).error.codigo).toBe('LIMITE_EXCEDIDO');
    const justo = await app.request(rango, { headers: mantenedor });
    expect(justo.status).toBe(200);
    expect(RespuestaTableroSchema.parse(await justo.json()).trabajos).toHaveLength(5000);
  } finally {
    entorno.cerrar();
  }
});

test('el rango usa sus tres índices y conserva el solape y la hora imputada', async () => {
  const entorno = entornoEntrega();
  const preparar = vi.spyOn(entorno.db, 'prepare');
  try {
    const { db, plan, confirmar, propuesta, id } = entorno;
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: {
      plan: { ...plan, inicio: { fecha: '2026-12-09', hora: '11:00' }, fin: { fecha: '2026-12-09', hora: '13:00' } },
    } }));
    const imputado = randomUUID();
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: {
      plan: { ...plan, numeroIot: 'IOT-IMPUTADO', inicio: { fecha: '2026-12-09' }, fin: undefined },
    } }, imputado));
    db.prepare("UPDATE proyecciones_v2 SET inicio_utc = '2026-12-09T16:00:00.000Z' WHERE intervencion_id = ?").run(imputado);

    const trabajos = consultarTrabajos(db, { id: 'mantenedor', rol: 'mantenedor', empresa: 'empresa ficticia' },
      '2026-12-09', '2026-12-10');
    expect(trabajos.map(({ id, inicio }) => [id, inicio])).toEqual([[id, '2026-12-09T16:00:00.000Z'], [imputado, null]]);
    const consulta = preparar.mock.calls.find(([sql]) => sql.includes('SELECT t.id, t.inicio'))?.[0];
    expect(consulta).toBeDefined();
    const planSql = db.prepare(`EXPLAIN QUERY PLAN ${consulta}`).all({
      desde: '2026-12-09', hasta: '2026-12-10', inicio: '2026-12-09T17:00:00.000Z', fin: '2026-12-10T17:00:00.000Z',
      empresa: 'empresa ficticia', limite: 5001,
    }) as { detail: string }[];
    const detalle = planSql.map(({ detail }) => detail).join('\n');
    for (const indice of ['proy_inicio_v2', 'proy_tablero_fin_v2', 'proy_tablero_fecha_sin_hora_v2']) {
      expect(detalle).toMatch(new RegExp(`SEARCH p USING INDEX ${indice}`));
    }
    expect(detalle).not.toMatch(/SCAN p\b|TEMP B-TREE/);

    db.exec('DROP INDEX proy_tablero_fin_v2; DROP INDEX proy_tablero_fecha_sin_hora_v2;');
    expect(consultarTrabajos(db, { id: 'mantenedor', rol: 'mantenedor', empresa: 'empresa ficticia' },
      '2026-12-09', '2026-12-10')).toEqual(trabajos);
  } finally {
    preparar.mockRestore();
    entorno.cerrar();
  }
});

test('el ETag respeta el alcance y los cambios de SQLite en la misma conexión y en otra', async () => {
  const directorio = mkdtempSync(join(tmpdir(), 'compufest-tablero-'));
  const archivo = join(directorio, 'prueba.sqlite');
  const db = new Database(archivo);
  const otra = new Database(archivo);
  try {
    db.pragma('journal_mode = WAL');
    migrar(db);
    const app = montar({ db });
    const meta = db.prepare('SELECT clave, valor FROM meta_v2').all() as { clave: string; valor: string }[];
    const claves = Object.fromEntries(meta.map(({ clave, valor }) => [clave, valor]));
    const headers = {
      'X-Actor-Id': 'supervisor', 'X-Servidor-Id': claves.servidorId!, 'X-Revision-Permisos': claves.revisionPermisos!,
    };
    const inicial = await app.request(rango, { headers });
    expect(inicial.status).toBe(200);
    const etag = inicial.headers.get('ETag');
    expect(etag).toBeTruthy();
    const condicion = { ...headers, 'If-None-Match': `W/${etag}` };
    expect((await app.request(rango, { headers: condicion })).status).toBe(304);
    expect((await app.request(rango, { headers: { ...condicion, 'X-Actor-Id': 'mantenedor' } })).status).toBe(200);
    expect((await app.request(rango, { headers: { ...condicion, 'X-Actor-Id': 'sin-sesion' } })).status).toBe(401);
    vi.setSystemTime(new Date('2026-12-10T20:00:00.000Z'));
    otra.prepare("UPDATE noche_ventana SET cierre = '23:15' WHERE id = 1").run();
    const externo = await app.request(rango, { headers: condicion });
    expect(externo.status).toBe(200);
    expect((await externo.json()).generadoEn).toBe('2026-12-10T20:00:00.000Z');
    vi.setSystemTime(new Date('2026-12-10T20:01:00.000Z'));
    db.prepare("UPDATE noche_ventana SET apertura = '05:00' WHERE id = 1").run();
    const local = await app.request(rango, { headers: { ...headers, 'If-None-Match': externo.headers.get('ETag')! } });
    expect(local.status).toBe(200);
    expect((await local.json()).generadoEn).toBe('2026-12-10T20:01:00.000Z');
  } finally {
    vi.useRealTimers();
    otra.close();
    db.close();
    rmSync(directorio, { recursive: true, force: true });
  }
});

test('conserva en caché un tablero de más de 4 MiB y lo invalida al confirmar un comentario', async () => {
  const entorno = entornoEntrega();
  try {
    const { db, id, plan, confirmar, propuesta, cabeceras, request } = entorno;
    const descripcion = 'áéíóú'.repeat(400);
    const alta = await confirmar('supervisor', propuesta(0, {
      tipo: 'intervencion-planificada', datos: { plan: { ...plan, descripcion } },
    }));
    duplicarTrabajos(db, id, 999, 'cancelada');
    const app = montar(entorno);
    const headers = await cabeceras('supervisor');
    vi.setSystemTime(new Date('2026-12-10T20:00:00.000Z'));
    const primera = await app.request(rango, { headers });
    expect(primera.status).toBe(200);
    expect((await primera.arrayBuffer()).byteLength).toBeGreaterThan(4 * 1024 * 1024);
    const condicion = { ...headers, 'If-None-Match': primera.headers.get('ETag')! };

    vi.setSystemTime(new Date('2026-12-10T20:00:01.000Z'));
    expect((await app.request(rango, { headers: condicion })).status).toBe(304);

    const comentario = await request('/v2/eventos', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(), dispositivoId: alta.dispositivoId, capturadoEnDispositivo: alta.capturadoEnDispositivo,
        versionBase: 1, tipo: 'comentario-agregado', payload: { intervencionId: id, texto: 'Nota sintética.' },
      }),
    });
    expect(comentario.status).toBe(201);
    const actualizada = await app.request(rango, { headers: condicion });
    expect(actualizada.status).toBe(200);
    expect(actualizada.headers.get('ETag')).not.toBe(primera.headers.get('ETag'));
    const { trabajos } = RespuestaTableroSchema.parse(await actualizada.json());
    expect(trabajos.find((trabajo) => trabajo.id === id)).toMatchObject({ version: 1, comentarios: 1 });
  } finally {
    vi.useRealTimers();
    entorno.cerrar();
  }
});

test('la fecha de cierre de una cancelación se conserva tras un comentario', async () => {
  const entorno = entornoEntrega();
  try {
    const { id, confirmar, propuesta, plan, cabeceras, request } = entorno;
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan } }));
    vi.setSystemTime(new Date('2026-12-09T22:00:00.000Z'));
    const cierre = await confirmar('supervisor', propuesta(1, { tipo: 'intervencion-cancelada', datos: { motivo: 'Prueba sintética' } }));
    vi.setSystemTime(new Date('2026-12-10T23:00:00.000Z'));
    const publicado = await request('/v2/eventos', {
      method: 'POST', headers: { ...await cabeceras('supervisor'), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(), dispositivoId: cierre.dispositivoId, capturadoEnDispositivo: cierre.capturadoEnDispositivo,
        versionBase: 2, tipo: 'comentario-agregado', payload: { intervencionId: id, texto: 'Comentario sintético posterior al cierre.' },
      }),
    });
    expect(publicado.status).toBe(201);
    const { evento: comentario } = AckV2Schema.parse(await publicado.json());
    const respuesta = await montar(entorno).request(rango, { headers: await cabeceras('supervisor') });
    expect(respuesta.status).toBe(200);
    const { trabajos } = RespuestaTableroSchema.parse(await respuesta.json());
    expect(trabajos).toMatchObject([{
      estado: 'cancelada', cerradoEn: cierre.sincronizadoEnServidor, actualizadoEn: comentario.sincronizadoEnServidor,
    }]);
  } finally {
    vi.useRealTimers();
    entorno.cerrar();
  }
});
