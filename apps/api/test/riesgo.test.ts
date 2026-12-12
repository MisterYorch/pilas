import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import ExcelJS from 'exceljs';
import { expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/database.js';
import { registroParaPruebas } from './importacion-registro-fixture.js';
import { RespuestaRiesgoSchema } from '../../../packages/dominio/src/riesgo/contrato.js';

const noche = '2026-12-09';
const historial = { referencia: 'Registro sintético de fallas', desde: '2026-12-01', hasta: '2026-12-08' };

function entorno() {
  const db = new Database(':memory:');
  const app = createApp(db);
  const post = (ruta: string, cuerpo: unknown) => app.request(ruta, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Actor-Id': 'supervisor' }, body: JSON.stringify(cuerpo),
  });
  const planificar = (id: string, cambios: Record<string, unknown> = {}) => post('/eventos', {
    id,
    tipo: 'intervencion-programada',
    payload: {
      numeroIot: id, empresa: 'Empresa sintética', sistema: 'Bombeo', tipo: 'mantenimiento',
      inicio: { fecha: noche, hora: '23:30' }, fin: { fecha: '2026-12-10', hora: '01:00' },
      zona: { codigo: 'Z-S', nombre: 'Zona sintética', tipo: 'estacion', ordenLineal: 1 },
      descripcion: 'Intervención sintética', categoriaRiesgo: 'alta', confianza: 'media',
      fuente: { documento: 'Plan sintético', pagina: 3 },
      ...cambios,
    },
  });
  return { db, app, post, planificar };
}

test('las cargas de riesgo respetan la tasa del supervisor', async () => {
  vi.stubEnv('API_TASA_RIESGO_ACTOR', '1');
  const { db, post } = entorno();
  try {
    const carga = { historico: [{ zona: 'Z-S', sistema: 'bombeo', factor: 'fallas', valor: 1, fuente: historial }] };
    expect((await post('/riesgo/cargas', carga)).status).toBe(201);
    const limitada = await post('/riesgo/cargas', carga);
    expect(limitada.status).toBe(429);
    expect(Number(limitada.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await limitada.json()).toMatchObject({ error: { codigo: 'TASA_EXCEDIDA', mensaje: expect.stringMatching(/actor/) } });
  } finally {
    vi.unstubAllEnvs();
    db.close();
  }
});

test('devuelve la noche solicitada, con evidencia exacta y sin usar períodos futuros', async () => {
  const { db, app, post, planificar } = entorno();
  try {
    expect((await planificar('sintetica-a')).status).toBe(201);
    expect((await planificar('sintetica-b', { sistema: 'bombeo-auxiliar' })).status).toBe(201);
    expect((await planificar('sintetica-c', { categoriaRiesgo: undefined, sistema: undefined })).status).toBe(201);
    expect((await planificar('otra-noche', { inicio: { fecha: '2026-12-08' } })).status).toBe(201);
    const factor = { zona: 'Z-S', sistema: 'bombeo', factor: 'fallas' };
    const carga = {
      historico: [
        { ...factor, valor: 0, fuente: historial },
        { ...factor, valor: 5, fuente: { ...historial, hasta: '2026-12-11' } },
      ],
      emergencia: [{ intervencionId: 'sintetica-a', valor: false, fuente: { ...historial, referencia: 'Verificación sintética' } }],
    };
    expect((await post('/riesgo/cargas', carga)).status).toBe(201);
    expect((await post('/riesgo/cargas', carga)).status).toBe(200);

    const res = await app.request('/riesgo?noche=' + noche);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const salida = RespuestaRiesgoSchema.parse(await res.json());
    expect(salida.noche).toBe(noche);
    expect(salida.intervenciones.map(({ id, puntaje, cobertura }) => ({ id, puntaje, cobertura }))).toEqual([
      { id: 'sintetica-b', puntaje: 100, cobertura: 35 },
      { id: 'sintetica-a', puntaje: 50, cobertura: 70 },
      { id: 'sintetica-c', puntaje: null, cobertura: 0 },
    ]);
    expect(salida.intervenciones[1]).toMatchObject({
      confianza: 'media',
      factores: [
        { factor: 'plan', valor: 'alto', fuente: { referencia: 'Plan sintético', pagina: 3, desde: noche, hasta: '2026-12-10' } },
        { factor: 'fallas', valor: 0, fuente: historial },
        { factor: 'atraso', valor: null, fuente: null },
        { factor: 'vueltas', valor: null, fuente: null },
        { factor: 'emergencia', valor: false, fuente: { referencia: 'Verificación sintética' } },
      ],
    });
  } finally {
    db.close();
  }
});

test('la configuración cambia el orden y cada resultado de consulta lleva una versión reproducible', async () => {
  const { db, app, post, planificar } = entorno();
  try {
    await planificar('plan-alto');
    await planificar('mas-fallas', { sistema: 'via', categoriaRiesgo: 'baja' });
    await post('/riesgo/cargas', { historico: [
      { zona: 'Z-S', sistema: 'bombeo', factor: 'fallas', valor: 0, fuente: historial },
      { zona: 'Z-S', sistema: 'via', factor: 'fallas', valor: 5, fuente: historial },
    ] });
    const consultar = async (config?: string) => {
      const query = new URLSearchParams({ noche });
      if (config) query.set('config', config);
      const res = await app.request('/riesgo?' + query);
      expect(res.status).toBe(200);
      return RespuestaRiesgoSchema.parse(await res.json());
    };
    const inicial = await consultar();
    expect(inicial.intervenciones[0]?.id).toBe('plan-alto');
    const config = JSON.stringify({
      pesos: { fallas: 90, plan: 10, atraso: 0, vueltas: 0, emergencia: 0 },
      topes: { fallas: 10, atrasoMin: 60, vueltas: 1 },
    });
    const recalculado = await consultar(config);
    expect(recalculado.intervenciones[0]).toMatchObject({ id: 'mas-fallas', puntaje: 45, cobertura: 100 });
    expect(recalculado.versionConfig).not.toBe(inicial.versionConfig);
    expect((await consultar(config)).versionConfig).toBe(recalculado.versionConfig);
  } finally {
    db.close();
  }
});

test('agrupa la madrugada con la noche anterior y ordena empates por inicio civil', async () => {
  const { db, app, planificar } = entorno();
  try {
    await planificar('tarde', { inicio: { fecha: noche, hora: '15:00' } });
    await planificar('madrugada', { inicio: { fecha: '2026-12-10', hora: '02:00' }, fin: undefined });
    await planificar('primera-hora', { inicio: { fecha: noche, hora: '02:00' }, fin: undefined });
    await planificar('siguiente-sin-hora', { inicio: { fecha: '2026-12-10' }, fin: undefined });
    const respuesta = await app.request('/riesgo?noche=' + noche);
    const { intervenciones } = RespuestaRiesgoSchema.parse(await respuesta.json());
    expect(intervenciones.map(({ id }) => id)).toEqual(['tarde', 'madrugada']);
  } finally {
    db.close();
  }
});

test('valida consultas y rechaza cargas conflictivas sin guardar parte del lote', async () => {
  const { db, app, post } = entorno();
  try {
    for (const query of ['', '?noche=2026-02-30', '?noche=' + noche + '&config=%7B']) {
      expect((await app.request('/riesgo' + query)).status).toBe(400);
    }
    const vacio = await app.request('/riesgo?noche=' + noche);
    expect(RespuestaRiesgoSchema.parse(await vacio.json()).intervenciones).toEqual([]);

    const fila = { zona: 'Z-S', sistema: 'bombeo', factor: 'fallas', valor: 2, fuente: historial };
    expect((await post('/riesgo/cargas', { historico: [{ ...fila, valor: -1 }] })).status).toBe(422);
    expect((await post('/riesgo/cargas', { historico: [fila, { ...fila, valor: 3 }] })).status).toBe(422);
    expect((await post('/riesgo/cargas', { historico: [fila] })).status).toBe(201);
    const conflicto = await post('/riesgo/cargas', { historico: [
      { ...fila, sistema: 'nuevo' }, { ...fila, valor: 3 },
    ] });
    expect(conflicto.status).toBe(409);
    expect((await post('/riesgo/cargas', { historico: [{ ...fila, sistema: 'nuevo' }] })).status).toBe(201);
  } finally {
    db.close();
  }
});

test('TMP-77 r2 P3-1 · devuelve la fuente y los controles de la versión asociada a cada intervención', async () => {
  const db = openDatabase(':memory:');
  try {
    const app = createApp(db);
    const actor = registroParaPruebas(db);
    const importar = async (orden: string, pagina: number, control: string) => {
      const libro = new ExcelJS.Workbook();
      libro.addWorksheet('zonas').addRows([
        ['codigo', 'nombre', 'tipo', 'orden_lineal'],
        ['Z-RIESGO-FIC', 'Recinto ficticio', 'pozo', 1],
      ]);
      libro.addWorksheet('actividades').addRows([
        ['codigo', 'empresa', 'sistema', 'descripcion', 'fuente_documento', 'fuente_pagina'],
        ['ACT-FIC', 'Empresa de prueba', 'Bombeo', 'Revisar bomba ficticia', 'Manual de prueba', pagina],
      ]);
      libro.addWorksheet('checklist').addRows([
        ['codigo_actividad', 'orden', 'item', 'tipo_respuesta', 'critico'],
        ['ACT-FIC', 1, control, 'si_no', 'si'],
      ]);
      libro.addWorksheet('intervenciones').addRows([
        ['numero_orden', 'empresa', 'tipo', 'codigo_actividad', 'fecha_inicio', 'hora_inicio', 'hora_fin', 'zona', 'descripcion'],
        [orden, 'Empresa de prueba', 'inspeccion', 'ACT-FIC', noche, '23:30', '23:45', 'Z-RIESGO-FIC', 'Ensayo ficticio'],
      ]);
      const id = randomUUID();
      const cuerpo = new FormData();
      const bytes = new Uint8Array(await libro.xlsx.writeBuffer());
      cuerpo.set('archivo', new Blob([bytes]), 'prueba-riesgo.xlsx');
      cuerpo.set('versionPlantilla', '1');
      cuerpo.set('id', id);
      const previa = await app.request('/v2/importaciones', { method: 'POST', body: cuerpo, headers: actor });
      expect(previa.status).toBe(201);
      const { revision, resumen } = await previa.json();
      expect(resumen.invalidas).toBe(0);
      const aplicada = await app.request(`/v2/importaciones/${id}/aplicar`, {
        method: 'POST', headers: { ...actor, 'Content-Type': 'application/json' }, body: JSON.stringify({ revision }),
      });
      expect(aplicada.status).toBe(200);
      return (await aplicada.json()).versionCatalogo;
    };

    const primera = await importar('FIC-ORIGINAL', 1, 'Revisar el interruptor');
    const segunda = await importar('FIC-RECIENTE', 2, 'Revisar la válvula');
    expect(segunda).toBeGreaterThan(primera);

    const respuesta = await app.request(`/riesgo?noche=${noche}`, { headers: actor });
    expect(respuesta.status).toBe(200);
    const { intervenciones } = RespuestaRiesgoSchema.parse(await respuesta.json());
    const porOrden = new Map(intervenciones.map((evaluacion) => [evaluacion.orden, evaluacion]));
    for (const [orden, pagina, item] of [
      ['FIC-ORIGINAL', 1, 'Revisar el interruptor'],
      ['FIC-RECIENTE', 2, 'Revisar la válvula'],
    ] as const) {
      expect(porOrden.get(orden)).toMatchObject({
        puntaje: null,
        actividad: {
          codigo: 'ACT-FIC',
          fuenteDocumento: 'Manual de prueba',
          fuentePagina: pagina,
          controles: [{ codigoActividad: 'ACT-FIC', orden: 1, item, tipoRespuesta: 'si_no', critico: true }],
        },
      });
    }
  } finally {
    db.close();
  }
});

test('devuelve la fuente de cada empresa cuando el código de actividad coincide', async () => {
  const db = openDatabase(':memory:');
  try {
    const app = createApp(db);
    const actor = registroParaPruebas(db);
    const codigo = 'ACT-COMUN';
    const zona = { codigo: 'Z-FIC', nombre: 'Patio ficticio', tipo: 'estacion', ordenLineal: 1 };
    const actividades = [
      { codigo, empresa: 'Taller ficticio Ámbar', fuenteDocumento: 'Manual ficticio Ámbar', fuentePagina: 2 },
      { codigo: codigo.toLowerCase(), empresa: 'Taller ficticio Jade', fuenteDocumento: 'Manual ficticio Jade', fuentePagina: 7 },
    ].map((actividad) => ({ ...actividad, sistema: 'Banco de ensayo', descripcion: 'Comprobar el banco' }));
    db.prepare('INSERT INTO catalogos_v2 (version, contenido) VALUES (1, ?)').run(
      JSON.stringify({ zonas: [zona], actividades, checklist: [] }),
    );
    for (const [i, { empresa }] of actividades.entries()) {
      const respuesta = await app.request('/v2/eventos', {
        method: 'POST', headers: { ...actor, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: randomUUID(), dispositivoId: randomUUID(), intervencionId: randomUUID(), versionBase: 0,
          tipo: 'intervencion-planificada', capturadoEnDispositivo: `${noche}T20:30:00-05:00`,
          datos: { plan: {
            empresa, numeroOrden: `FIC-${i}`, codigoActividad: codigo, zona: zona.codigo, tipo: 'inspeccion',
            descripcion: 'Revisión ficticia', inicio: { fecha: noche, hora: '23:30' },
          } },
        }),
      });
      expect(respuesta.status).toBe(201);
    }

    const respuesta = await app.request(`/riesgo?noche=${noche}`, { headers: actor });
    expect(respuesta.status).toBe(200);
    const { intervenciones } = RespuestaRiesgoSchema.parse(await respuesta.json());
    expect(intervenciones).toHaveLength(2);
    for (const [i, { empresa, fuenteDocumento, fuentePagina }] of actividades.entries()) {
      expect(intervenciones.find(({ orden }) => orden === `FIC-${i}`)).toMatchObject({
        empresa, actividad: { fuenteDocumento, fuentePagina },
      });
    }
  } finally {
    db.close();
  }
});
