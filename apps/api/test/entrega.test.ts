import { expect, test } from 'vitest';
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { VistaEntregaSchema } from '../../../packages/dominio/src/entrega/contrato.js';
import { AckV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { entornoEntrega, fotosEntrega } from './entrega-fixture.js';

test('GET distingue ausencia, plan legado sin hora y alias de una intervención confirmada', async () => {
  const entorno = entornoEntrega();
  try {
    expect((await entorno.request('/entrega/no-existe')).status).toBe(404);
    const plan = {
      numeroIot: 'IOT-S-TEST', empresa: 'Empresa Ficticia', tipo: 'mantenimiento',
      descripcion: 'Trabajo sintético', inicio: { fecha: '2026-12-09' },
      zona: { codigo: 'TC', nombre: 'Tramo de prueba', tipo: 'interestacion', ordenLineal: 1 },
    };
    const altaLegada = await entorno.request('/eventos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'plan-sintetico', tipo: 'intervencion-programada', payload: plan }),
    });
    expect(altaLegada.status).toBe(201);
    const legado = await entorno.request('/entrega/IOT-S-TEST');
    expect(legado.headers.get('cache-control')).toBe('no-store');
    const vista = VistaEntregaSchema.parse(await legado.json());
    expect(vista.modo).toBe('legado');
    expect(vista.proyeccion.estado).toBe('planificada');
    expect(vista.plan.inicio.hora).toBeUndefined();
    expect(vista.apertura).toBeNull();
    expect(vista.liberada).toBe(false);

    const headers = await entorno.cabeceras('supervisor');
    expect((await entorno.request('/entrega/demo', { headers })).status).toBe(404);
    await entorno.iniciar();
    expect((await entorno.request('/entrega/demo')).status).toBe(401);
    const demo = VistaEntregaSchema.parse(await (await entorno.request('/entrega/demo', { headers })).json());
    expect(demo.id).toBe(entorno.id);
    expect(demo.modo).toBe('sintetico');
    expect(demo.bloqueosAprobacion).toContainEqual(expect.objectContaining({ codigo: 'R05', referencia: entorno.hallazgoId }));
    expect((await entorno.request('/entrega/demo/acciones', { method: 'POST' })).status).toBe(404);
  } finally {
    entorno.cerrar();
  }
});

test('registra toda la cadena por v2, permite entregar con crítico y proyecta la liberación confirmada', async () => {
  const entorno = entornoEntrega();
  const { id, hallazgoId, propuesta, publicar, confirmar } = entorno;
  try {
    const ver = async (actor = 'supervisor', orden = id) => VistaEntregaSchema.parse(
      await (await entorno.request(`/entrega/${orden}`, { headers: await entorno.cabeceras(actor) })).json(),
    );
    const inicial = await entorno.iniciar(true);
    const respuesta = { tipo: 'respuesta-checklist', datos: { orden: 4, valor: false } } as const;
    await confirmar('mantenedor', propuesta(inicial, respuesta));
    const hash = await entorno.subir('mantenedor', fotosEntrega.antes);
    const firmaEntrega = propuesta(inicial + 1, { tipo: 'entrega-registrada', datos: { evidencias: [hash] } });
    const sinCierre = await ver('mantenedor');
    expect(sinCierre.proyeccion.checklist).toHaveLength(1);
    expect(sinCierre.bloqueosProximaEtapa.map(({ codigo }) => codigo)).not.toContain('CHECKLIST_INCOMPLETA');
    expect((await publicar('operador', firmaEntrega)).status).toBe(403);
    const primera = await publicar('mantenedor', firmaEntrega);
    expect(primera.status).toBe(201);
    const repetida = await publicar('mantenedor', firmaEntrega);
    expect(repetida.status).toBe(200);
    const ack = AckV2Schema.parse(await repetida.json());
    expect(ack.duplicado).toBe(true);
    expect(ack.evento).toEqual(AckV2Schema.parse(await primera.json()).evento);

    // Acta CUX2-L2 r2 y ADR 0012: el crítico no retiene la recepción; impide verificar y aprobar.
    const recepcion = { tipo: 'recepcion-registrada', datos: {} } as const;
    const antesDeRecibir = await ver('operador');
    expect(antesDeRecibir.bloqueosProximaEtapa.map(({ codigo }) => codigo)).not.toContain('R05');
    expect(antesDeRecibir.bloqueosAprobacion).toContainEqual(expect.objectContaining({ codigo: 'R05', referencia: hallazgoId }));
    await confirmar('operador', propuesta(inicial + 2, recepcion));
    expect((await ver('supervisor')).bloqueosProximaEtapa).toContainEqual(
      expect.objectContaining({ codigo: 'R05', referencia: hallazgoId }),
    );
    const verificacionBloqueada = await publicar('supervisor', propuesta(inicial + 3, { tipo: 'verificacion-registrada', datos: {} }));
    expect(verificacionBloqueada.status).toBe(409);
    expect(await verificacionBloqueada.json()).toMatchObject({ error: { codigo: 'HALLAZGO_CRITICO_ABIERTO' } });

    const foto = await entorno.subir('mantenedor', fotosEntrega.despues);
    const correccion = await confirmar('mantenedor', propuesta(inicial + 3, {
      tipo: 'hallazgo-corregido', datos: { hallazgoId, descripcion: 'Se repuso el perno.', evidencias: [foto] },
    }));
    await confirmar('supervisor', propuesta(inicial + 4, {
      tipo: 'hallazgo-cerrado', datos: { hallazgoId, correccionEventoId: correccion.id, observacion: 'Corrección revisada.' },
    }));
    await confirmar('supervisor', propuesta(inicial + 5, { ...respuesta, datos: { orden: 4, valor: true } }));
    await confirmar('supervisor', propuesta(inicial + 6, { tipo: 'verificacion-registrada', datos: {} }));
    expect((await ver()).bloqueosAprobacion).toEqual([]);
    await confirmar('supervisor', propuesta(inicial + 7, { tipo: 'aprobacion-registrada', datos: {} }));
    const aprobada = await ver();
    expect(aprobada.liberada).toBe(true);
    expect(aprobada.apertura).toBe('2026-12-10T10:30:00.000Z');
    expect(aprobada.proyeccion.custodia.map(({ tipo }) => tipo)).toEqual([
      'entrega-registrada', 'recepcion-registrada', 'verificacion-registrada', 'aprobacion-registrada',
    ]);
    expect(aprobada.proyeccion.hallazgos[0]?.correccion?.datos.evidencias).toEqual([foto]);

    const otra = randomUUID();
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: {
      plan: { ...entorno.plan, numeroIot: 'OTRA-ORDEN', empresa: 'Otra Empresa Ficticia' },
    } }, otra));
    await confirmar('supervisor', propuesta(1, { tipo: 'hallazgo-registrado', datos: {
      hallazgoId: randomUUID(), clase: 'no_conformidad', severidad: 'crítica', descripcion: 'Otro hallazgo.',
    } }, otra));
    expect((await entorno.request(`/entrega/${otra}`, { headers: await entorno.cabeceras('mantenedor') })).status).toBe(404);
    const tramoBloqueado = await ver();
    expect(tramoBloqueado.proyeccion.estado).toBe('aprobada');
    expect(tramoBloqueado.liberada).toBe(false);
    expect(tramoBloqueado.bloqueosAprobacion).toContainEqual(expect.objectContaining({ codigo: 'HALLAZGO_TRAMO', intervencionId: otra }));
  } finally {
    entorno.cerrar();
  }
});

test('retira la tabla exclusiva de la demo de una base que ya aplicó 050', () => {
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE migraciones (archivo TEXT PRIMARY KEY NOT NULL);
      INSERT INTO migraciones VALUES ('050-entrega-sintetica.sql');
    `);
    db.exec(readFileSync(new URL('../src/migraciones/050-entrega-sintetica.sql', import.meta.url), 'utf8'));
    db.exec("INSERT INTO entrega_eventos_sinteticos (id, evento) VALUES ('anterior', '{}')");
    createApp(db);
    const tabla = db.prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'entrega_eventos_sinteticos%'");
    expect(tabla.all()).toEqual([]);
    expect(db.prepare("SELECT archivo FROM migraciones WHERE archivo LIKE '05%' ORDER BY archivo").all()).toEqual([
      { archivo: '050-entrega-sintetica.sql' }, { archivo: '051-retirar-entrega-sintetica.sql' },
    ]);
    createApp(db);
    expect(tabla.all()).toEqual([]);
  } finally {
    db.close();
  }
});
