import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { Hono } from 'hono';
import {
  AckV2Schema, ErrorV2Schema, type PlanEntradaV2,
} from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { ColaTrabajosSchema } from '../../../packages/dominio/src/sincronizacion/trabajos.js';
import type { EntornoApi } from '../src/entorno.js';
import { registrar, resolverSesion } from '../src/rutas/registro-v2.js';
import { sembrarCatalogoDePrueba, zonaSintetica } from './catalogo-sincronizacion.js';
import { trabajos } from '../src/rutas/trabajos.js';
import { VistaEntregaSchema } from '../../../packages/dominio/src/entrega/contrato.js';
import { entornoEntrega, fotosEntrega } from './entrega-fixture.js';

test('la noche cruza medianoche y el alcance de cada cola lo decide la sesión', async () => {
  const entorno = entornoEntrega();
  try {
    const { db, confirmar, propuesta, publicar, subir, cabeceras, id, plan } = entorno;
    const consulta = new Hono<EntornoApi>().use('*', (c, next) => {
      c.set('db', db);
      return next();
    }).route('/', trabajos);
    const ruta = '/v2/trabajos?noche=2026-12-09';
    const cola = async (actor: 'supervisor' | 'mantenedor' | 'operador') => {
      const respuesta = await consulta.request(`${ruta}&rol=${actor}`, { headers: await cabeceras(actor) });
      expect(respuesta.status).toBe(200);
      expect(respuesta.headers.get('Cache-Control')).toBe('no-store');
      return ColaTrabajosSchema.parse(await respuesta.json());
    };
    const alta = (entrada: PlanEntradaV2, objetivo = randomUUID()) => confirmar('supervisor', propuesta(0, {
      tipo: 'intervencion-planificada', datos: { plan: entrada },
    }, objetivo));
    await alta({ ...plan, codigoActividad: 'ACT-DEMO', sistema: 'Sistema de prueba' }, id);
    const otraEmpresa = await alta({ ...plan, empresa: 'Otra empresa ficticia', via: '2', inicio: { fecha: '2026-12-09' }, fin: undefined });
    await alta({ ...plan, numeroIot: 'IOT-FUERA', via: '2',
      inicio: { fecha: '2026-12-10', hora: '12:00' }, fin: { fecha: '2026-12-10', hora: '12:15' } });
    await alta({ ...plan, numeroIot: 'IOT-PRIMERA', via: '2',
      inicio: { fecha: '2026-12-09', hora: '12:00' }, fin: { fecha: '2026-12-09', hora: '12:15' } });
    await alta({ ...plan, numeroIot: 'IOT-ANTES', via: '2',
      inicio: { fecha: '2026-12-09', hora: '11:59' }, fin: { fecha: '2026-12-09', hora: '12:00' } });

    expect((await consulta.request('/v2/trabajos')).status).toBe(401);
    expect((await consulta.request(`${ruta}&rol=supervisor`)).status).toBe(401);
    expect((await consulta.request(`${ruta}&rol=supervisor`, { headers: await cabeceras('mantenedor') })).status).toBe(403);
    expect((await consulta.request('/v2/trabajos?noche=2026-02-30&rol=supervisor',
      { headers: await cabeceras('supervisor') })).status).toBe(400);
    expect((await consulta.request(`${ruta}&rol=supervisor&rol=supervisor`,
      { headers: await cabeceras('supervisor') })).status).toBe(400);

    const inicial = await cola('supervisor');
    expect(inicial.grupos.find(({ estado }) => estado === 'planificada')).toMatchObject({
      total: 3, trabajos: [
        { referencia: 'IOT-PRIMERA' }, { id, checklistPendiente: 1 }, { id: otraEmpresa.intervencionId, hora: null },
      ],
    });
    expect((await cola('mantenedor')).grupos.flatMap((grupo) => grupo.trabajos).map(({ referencia }) => referencia))
      .toEqual(['IOT-PRIMERA', 'IOT-DEMO-07']);
    const operador = (await cola('operador')).grupos;
    expect(operador.map(({ estado, total }) => [estado, total])).toEqual([
      ['entregada', 0], ['planificada', 3], ['en_curso', 0], ['recibida', 0],
      ['verificada', 0], ['aprobada', 0], ['cancelada', 0],
    ]);
    expect(operador[1]?.trabajos.map(({ checklistPendiente }) => checklistPendiente)).toEqual([null, null, null]);

    const inicio = propuesta(1, { tipo: 'intervencion-iniciada', datos: {} });
    expect((await publicar('supervisor', inicio)).status).toBe(403);
    expect((await publicar('operador', inicio)).status).toBe(403);
    expect((await publicar('mantenedor', { ...inicio, intervencionId: otraEmpresa.intervencionId })).status).toBe(404);
    expect((await entorno.request('/v2/eventos', {
      method: 'POST', headers: { ...await cabeceras('mantenedor'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...inicio, datos: { observacion: 'extra' } }),
    })).status).toBe(422);
    const confirmado = await confirmar('mantenedor', inicio);
    expect(confirmado).toMatchObject({ tipo: 'intervencion-iniciada', version: 2, avisos: [] });
    const duplicado = await publicar('mantenedor', inicio);
    expect(duplicado.status).toBe(200);
    expect(AckV2Schema.parse(await duplicado.json())).toEqual({ duplicado: true, evento: confirmado });
    const carrera = await publicar('mantenedor', { ...inicio, id: randomUUID() });
    expect(carrera.status).toBe(409);
    expect(ErrorV2Schema.parse(await carrera.json()).error.codigo).toBe('VERSION_DESACTUALIZADA');
    const segundo = await publicar('mantenedor', { ...inicio, id: randomUUID(), versionBase: 2 });
    expect(segundo.status).toBe(409);
    expect(ErrorV2Schema.parse(await segundo.json()).error.codigo).toBe('ETAPA_INVALIDA');
    expect((await cola('supervisor')).grupos.find(({ estado }) => estado === 'en_curso'))
      .toMatchObject({ total: 1, trabajos: [{ id, version: 2, checklistPendiente: 1 }] });
    expect((await cola('operador')).grupos.find(({ estado }) => estado === 'en_curso'))
      .toMatchObject({ total: 1, trabajos: [{ id, version: 2, checklistPendiente: null }] });

    const vista = await entorno.request(`/entrega/${id}`, { headers: await cabeceras('mantenedor') });
    expect(vista.status).toBe(200);
    expect(VistaEntregaSchema.parse(await vista.json()).proyeccion.estado).toBe('en_curso');

    const evidencia = await subir('mantenedor', fotosEntrega.antes);
    const entregar = (versionBase: number, objetivo = id) => propuesta(versionBase, {
      tipo: 'entrega-registrada', datos: { evidencias: [evidencia] },
    }, objetivo);
    const incompleta = await publicar('mantenedor', entregar(2));
    expect(incompleta.status).toBe(409);
    expect(ErrorV2Schema.parse(await incompleta.json()).error.codigo).toBe('CHECKLIST_INCOMPLETA');
    await confirmar('mantenedor', propuesta(2, { tipo: 'respuesta-checklist', datos: { orden: 4, valor: true } }));
    expect((await cola('mantenedor')).grupos.find(({ estado }) => estado === 'en_curso'))
      .toMatchObject({ total: 1, trabajos: [{ id, version: 3, checklistPendiente: 0 }] });
    expect((await confirmar('mantenedor', entregar(3))).avisos).toEqual([]);
    expect((await cola('operador')).grupos[0]).toMatchObject({ estado: 'entregada', total: 1, trabajos: [{ id, via: '1' }] });
    await confirmar('operador', propuesta(4, { tipo: 'recepcion-registrada', datos: {} }));
    const recibida = (await cola('operador')).grupos;
    expect(recibida[0]!.total).toBe(0);
    expect(recibida.find(({ estado }) => estado === 'recibida')).toMatchObject({ total: 1, trabajos: [{ id }] });
    await confirmar('supervisor', propuesta(5, { tipo: 'respuesta-checklist', datos: { orden: 4, valor: true } }));
    await confirmar('supervisor', propuesta(6, { tipo: 'verificacion-registrada', datos: {} }));
    for (const rol of ['supervisor', 'operador'] as const) {
      expect((await cola(rol)).grupos.find(({ estado }) => estado === 'verificada'))
        .toMatchObject({ total: 1, trabajos: [{ id }] });
    }
    await confirmar('supervisor', propuesta(7, { tipo: 'aprobacion-registrada', datos: {} }));
    for (const rol of ['supervisor', 'operador'] as const) {
      expect((await cola(rol)).grupos.find(({ estado }) => estado === 'aprobada'))
        .toMatchObject({ total: 1, trabajos: [{ id }] });
    }

    const anterior = randomUUID();
    await alta({ ...plan, numeroIot: 'IOT-COMPATIBILIDAD' }, anterior);
    await subir('mantenedor', fotosEntrega.antes, anterior);
    expect((await confirmar('mantenedor', entregar(1, anterior))).avisos)
      .toContain('INICIO_NO_REGISTRADO');
  } finally {
    entorno.cerrar();
  }
});

test('la migración conserva el plan y su historial al ampliar los estados de la proyección', () => {
  const db = new Database(':memory:');
  try {
    const cargarSql = (archivo: string) => db.exec(readFileSync(new URL(`../src/migraciones/${archivo}`, import.meta.url), 'utf8'));
    cargarSql('070-registro-v2.sql');
    sembrarCatalogoDePrueba(db);
    const sesion = (actor: string) => resolverSesion(db, new Headers({ 'X-Actor-Id': actor }), false);
    const intervencionId = randomUUID();
    const base = {
      intervencionId, dispositivoId: randomUUID(), capturadoEnDispositivo: new Date().toISOString(),
    };
    registrar(db, sesion('supervisor'), {
      ...base, id: randomUUID(), tipo: 'intervencion-planificada', versionBase: 0, datos: { plan: {
        numeroOrden: 'S-095', empresa: 'Empresa Ficticia', tipo: 'inspeccion', zona: zonaSintetica,
        descripcion: 'Plan sintético anterior a la migración', inicio: { fecha: '2026-12-09', hora: '23:00' },
      } },
    });
    const proyeccion = () => db.prepare('SELECT * FROM proyecciones_v2 WHERE intervencion_id=?').get(intervencionId);
    const previa = proyeccion();
    const eventos = () => db.prepare('SELECT tipo FROM eventos_v2 ORDER BY seq').all();
    const antes = eventos();

    db.transaction(() => cargarSql('095-trabajos-en-curso.sql')).immediate();
    expect(proyeccion()).toEqual(previa);
    expect(eventos()).toEqual(antes);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('index_list(proyecciones_v2)')).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'proy_inicio_v2' }),
      expect.objectContaining({ name: 'proy_zona_inicio_v2' }),
    ]));

    registrar(db, sesion('mantenedor'), {
      ...base, id: randomUUID(), tipo: 'intervencion-iniciada', versionBase: 1, datos: {},
    });
    expect(proyeccion()).toMatchObject({ estado: 'en_curso', version: 2 });
    expect(eventos()).toEqual([{ tipo: 'intervencion-planificada' }, { tipo: 'intervencion-iniciada' }]);
  } finally {
    db.close();
  }
});
