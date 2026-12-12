import 'fake-indexeddb/auto';
import { afterEach, expect, test, vi } from 'vitest';
import { EventoConfirmadoV2Schema, EventoParaRegistroV2Schema, type EventoConfirmadoV2 } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { reducirEventoV2 } from '../../../packages/dominio/src/sincronizacion/proyeccion.js';
import { abrirBaseLocal } from '../src/datos/base-local.js';
import { claveCopiaInspeccion } from '../src/datos/copia-inspeccion.js';
import { cargarProyeccion } from '../src/pantallas/inspeccion/campo.js';
import { claveDeAlcance, enviarV2, listarCapturasDeContextoAnterior, sincronizarV2 } from '../src/sincronizacion/transporte.js';
import {
  guardarCaptura, leerAck, leerEstadoCola, leerIncidencia, leerProyeccionLocal, resolverCapturaEnRevision, sincronizar,
  type AlcanceLocal, type PropuestaCaptura,
} from '../src/datos/outbox.js';

function contexto(): AlcanceLocal {
  return { servidorId: crypto.randomUUID(), revisionPermisos: '1', actorId: 'supervisor', dispositivoId: crypto.randomUUID() };
}

function propuesta(alcance: AlcanceLocal, intervencionId: string = crypto.randomUUID(), versionBase = 0): PropuestaCaptura {
  return {
    id: crypto.randomUUID(), dispositivoId: alcance.dispositivoId, intervencionId, versionBase,
    tipo: 'intervencion-planificada', capturadoEnDispositivo: '2026-12-09T21:00:00.000Z',
    datos: { plan: { empresa: 'Empresa Ficticia', descripcion: 'Inspección sintética', tipo: 'inspeccion',
      zona: 'S-1', numeroOrden: '001', inicio: { fecha: '2026-12-09' } } },
  };
}

function confirmado(alcance: AlcanceLocal, evento: PropuestaCaptura, seq: string): EventoConfirmadoV2 {
  const { id, tipo, datos, dispositivoId, capturadoEnDispositivo, intervencionId, versionBase } = evento;
  return {
    id, tipo, seq, esquema: 2, version: versionBase + 1, dispositivoId, capturadoEnDispositivo, intervencionId,
    datos: { ...datos, planResuelto: { entrada: datos.plan, zona: { codigo: 'S-1', nombre: 'Zona sintética',
      tipo: 'estacion', ordenLineal: 1 }, inicioUtc: null, finUtc: null, supuestos: [] }, checklist: [], versionCatalogo: 1 },
    actor: { id: alcance.actorId, rol: 'supervisor' }, revisionPermisos: alcance.revisionPermisos,
    avisos: [], importacionId: null, sincronizadoEnServidor: '2026-12-09T21:00:00.000Z',
  };
}

function pagina(eventos: EventoConfirmadoV2[] = [], hasta = '0', siguiente = hasta, hayMas = false) {
  return Response.json({ eventos, hasta, siguiente, hayMas });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('repite el mismo cuerpo tras perder el ACK y avanza el cursor solamente al aplicar la página', async () => {
  const alcance = contexto();
  const operacion = propuesta(alcance);
  const evento = confirmado(alcance, operacion, '1');
  const reloj = vi.spyOn(Date, 'now').mockReturnValue(100_000);
  const peticiones: string[] = [];
  const fetchV2 = vi.fn<typeof fetch>(async (url, init) => {
    if (init?.method === 'POST') {
      const body = String(init.body);
      peticiones.push(body);
      if (peticiones.length === 1) throw new TypeError('ACK perdido');
      return Response.json({ duplicado: true, evento }, { status: 200 });
    }
    return String(url).includes('despues=1') ? pagina([], '1') : pagina([evento], '1');
  });
  vi.stubGlobal('fetch', fetchV2);
  await guardarCaptura(alcance, operacion, []);
  expect(await sincronizar(alcance)).toEqual({ enviados: 0, pendientes: 1 });
  expect(await leerAck(alcance, operacion.id)).toBeUndefined();
  expect(await leerProyeccionLocal(alcance, operacion.intervencionId)).toMatchObject({ version: 1, ultimoSeq: '1' });
  await sincronizar(alcance);
  expect(peticiones).toHaveLength(1);
  reloj.mockReturnValue(200_000);
  expect(await sincronizar(alcance)).toEqual({ enviados: 1, pendientes: 0 });
  expect(peticiones).toEqual([peticiones[0], peticiones[0]]);
  expect(await leerAck(alcance, operacion.id)).toEqual(evento);
  expect(fetchV2.mock.calls.some(([url]) => String(url).includes('despues=1'))).toBe(true);
});

test('guarda un comentario sin red y lo reintenta por el registro con el mismo payload', async () => {
  const alcance = contexto();
  const alta = confirmado(alcance, propuesta(alcance), '1');
  const operacion = {
    ...propuesta(alcance, alta.intervencionId, 1),
    tipo: 'comentario-agregado',
    datos: { texto: 'Comentario sintético desde el túnel' },
  };
  const evento = { ...confirmado(alcance, operacion, '2'), datos: { ...operacion.datos, versionOperativa: 1 } };
  const reloj = vi.spyOn(Date, 'now').mockReturnValue(100_000);
  const cuerpos: string[] = [];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url, init) => {
    if (init?.method === 'POST') {
      expect(url).toBe('/api/v2/eventos');
      cuerpos.push(String(init.body));
      expect(EventoParaRegistroV2Schema.parse(JSON.parse(String(init.body)))).toEqual(operacion);
      if (cuerpos.length === 1) throw new TypeError('Sin conexión');
      return Response.json({ duplicado: false, evento }, { status: 201 });
    }
    return cuerpos.length < 2 ? pagina([alta], '1') : pagina([evento], '2');
  }));
  await guardarCaptura(alcance, operacion, []);
  expect(await sincronizar(alcance)).toEqual({ enviados: 0, pendientes: 1 });
  expect(await leerAck(alcance, operacion.id)).toBeUndefined();
  reloj.mockReturnValue(200_000);
  expect(await sincronizar(alcance)).toEqual({ enviados: 1, pendientes: 0 });
  expect(cuerpos).toEqual([cuerpos[0], cuerpos[0]]);
  expect(await leerAck(alcance, operacion.id)).toEqual(evento);
  expect(await leerProyeccionLocal(alcance, alta.intervencionId)).toMatchObject({
    estado: { comentarios: 1, estado: 'planificada', versionRegistro: 2 }, version: 1,
  });
});

test('conserva la copia de inspección de v3 al reanudar el feed desde un cursor anterior', async () => {
  const alcance = contexto();
  const alta = confirmado(alcance, propuesta(alcance), '1');
  const inicio = {
    ...confirmado(alcance, propuesta(alcance, alta.intervencionId, 1), '2'),
    tipo: 'intervencion-iniciada', datos: {},
  };
  const comentario = {
    ...confirmado(alcance, propuesta(alcance, alta.intervencionId, 2), '3'),
    tipo: 'comentario-agregado', datos: { texto: 'Comentario sintético', versionOperativa: 2 },
  };
  const planificada = reducirEventoV2(undefined, EventoConfirmadoV2Schema.parse(alta));
  const proyeccion = reducirEventoV2(planificada, EventoConfirmadoV2Schema.parse(inicio));
  const copiadaEn = '2026-12-09T21:00:00.000Z';
  const db = await abrirBaseLocal();
  await db.put('proyecciones', {
    ultimoSeq: '2', version: 2, estado: JSON.parse(JSON.stringify({ proyeccion, copiadaEn })),
  }, [claveDeAlcance(alcance), alta.intervencionId]);

  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => pagina([alta, inicio, comentario], '3')));
  await sincronizar(alcance);

  expect(await leerEstadoCola(alcance)).toMatchObject({ estadoServidor: 'disponible' });
  expect(await leerProyeccionLocal(alcance, alta.intervencionId)).toMatchObject({
    ultimoSeq: '3', version: 2, estado: { estado: 'en_curso', comentarios: 1 },
  });
  const claveCopia = claveCopiaInspeccion(claveDeAlcance(alcance), alta.intervencionId);
  expect(await db.get('offline', claveCopia)).toMatchObject({ copiadaEn });
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => { throw new TypeError('Sin conexión'); }));
  expect(await cargarProyeccion(alcance, alta.intervencionId)).toMatchObject({
    tipo: 'lista', origen: 'telefono', copiadaEn, proyeccion: { estado: 'en_curso', ultimoSeq: '2' },
  });
});

test('conserva la captura en conflicto, pausa sus dependientes y sincroniza otra intervención', async () => {
  const alcance = contexto();
  const primero = propuesta(alcance);
  const dependiente = { ...propuesta(alcance, primero.intervencionId, 1), predecesores: [primero.id] };
  const otra = propuesta(alcance);
  const intentos: string[] = [];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (_url, init) => {
    if (!init?.body) return pagina();
    const { id } = JSON.parse(String(init.body));
    intentos.push(id);
    return id === primero.id
      ? Response.json({ error: { codigo: 'VERSION_DESACTUALIZADA', mensaje: 'Cambió' }, peticionId: 'prueba' }, { status: 409 })
      : Response.json({ duplicado: false, evento: confirmado(alcance, otra, '1') }, { status: 201 });
  }));
  for (const operacion of [primero, dependiente, otra]) await guardarCaptura(alcance, operacion, []);
  expect(await sincronizar(alcance)).toEqual({ enviados: 1, pendientes: 2 });
  expect(await leerEstadoCola(alcance)).toMatchObject({ pendientes: 2, enRevision: 1 });
  expect(await leerEstadoCola({ ...alcance, actorId: 'otro' })).toMatchObject({ pendientes: 0 });
  expect(await sincronizar(alcance)).toEqual({ enviados: 0, pendientes: 2 });
  expect(intentos).toEqual([primero.id, otra.id]);
});

test('una concesión ocupada impide otro envío y un token reemplazado no aplica el ACK', async () => {
  const alcance = contexto();
  const operacion = propuesta(alcance);
  const captura = await guardarCaptura(alcance, operacion, []);
  const db = await abrirBaseLocal();
  const concesion = `sync:concesion:${captura.alcance}`;
  await db.put('meta', JSON.stringify({ token: 'otra-pestaña', vence: Date.now() + 20_000 }), concesion);
  const fetchV2 = vi.fn<typeof fetch>(async () => {
    await db.put('meta', JSON.stringify({ token: 'reemplazo', vence: Date.now() + 20_000 }), concesion);
    return Response.json({ duplicado: false, evento: confirmado(alcance, operacion, '1') }, { status: 201 });
  });
  vi.stubGlobal('fetch', fetchV2);
  expect(await sincronizar(alcance)).toEqual({ enviados: 0, pendientes: 1 });
  expect(fetchV2).not.toHaveBeenCalled();
  await db.put('meta', JSON.stringify({ token: 'anterior', vence: Date.now() - 1 }), concesion);
  expect(await sincronizar(alcance)).toEqual({ enviados: 0, pendientes: 1 });
  expect(fetchV2).toHaveBeenCalledTimes(1);
  expect(await leerAck(alcance, operacion.id)).toBeUndefined();
});

test('respeta Retry-After incluso al reintentar manualmente', async () => {
  const { reintentarSincronizacion } = await import('../src/datos/outbox.js');
  const alcance = contexto();
  const operacion = propuesta(alcance);
  const reloj = vi.spyOn(Date, 'now').mockReturnValue(100_000);
  let envios = 0;
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method !== 'POST') return pagina();
    envios++;
    if (envios === 1) return Response.json({ error: { codigo: 'REINTENTAR', mensaje: 'Ocupado' }, peticionId: 'prueba' },
      { status: 429, headers: { 'Retry-After': '90' } });
    return Response.json({ duplicado: false, evento: confirmado(alcance, operacion, '1') }, { status: 201 });
  }));
  await guardarCaptura(alcance, operacion, []);
  expect(await sincronizar(alcance)).toEqual({ enviados: 0, pendientes: 1 });
  reloj.mockReturnValue(189_999);
  expect(await reintentarSincronizacion(alcance)).toEqual({ enviados: 0, pendientes: 1 });
  expect(envios).toBe(1);
  reloj.mockReturnValue(190_000);
  expect(await reintentarSincronizacion(alcance)).toEqual({ enviados: 1, pendientes: 0 });
});

test('si falla una proyección, revierte la página completa y vuelve a pedir el mismo cursor', async () => {
  const { reintentarSincronizacion } = await import('../src/datos/outbox.js');
  const alcance = contexto();
  const primero = confirmado(alcance, propuesta(alcance), '1');
  const segundo = confirmado(alcance, propuesta(alcance), '2');
  const invalido = { ...segundo, datos: { plan: segundo.datos.plan ?? null } };
  const fetchV2 = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => pagina([primero, invalido], '2'))
    .mockImplementationOnce(async () => pagina([primero, segundo], '2'));
  vi.stubGlobal('fetch', fetchV2);

  await sincronizar(alcance);
  expect(await leerEstadoCola(alcance)).toMatchObject({ estadoServidor: 'respuesta-no-valida' });
  expect(await leerProyeccionLocal(alcance, primero.intervencionId)).toBeUndefined();
  await reintentarSincronizacion(alcance);
  expect(await leerProyeccionLocal(alcance, primero.intervencionId)).toMatchObject({ version: 1, ultimoSeq: '1' });
  expect(await leerProyeccionLocal(alcance, segundo.intervencionId)).toMatchObject({ version: 1, ultimoSeq: '2' });
  expect(fetchV2.mock.calls.map(([url]) => url)).toEqual([
    '/api/v2/eventos?despues=0', '/api/v2/eventos?despues=0',
  ]);
});

test('la segunda página aplica el crítico aunque Inspección ya haya guardado la copia completa', async () => {
  const alcance = contexto();
  const alta = confirmado(alcance, propuesta(alcance), '100');
  const critico: EventoConfirmadoV2 = {
    ...alta, id: crypto.randomUUID(), seq: '101', version: 2, tipo: 'hallazgo-registrado',
    datos: { hallazgoId: crypto.randomUUID(), severidad: 'crítica', clase: 'no_conformidad', descripcion: 'Prueba sintética.' },
  };
  const copia = reducirEventoV2(reducirEventoV2(undefined, alta), critico);
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url) => {
    if (String(url).includes('/intervenciones/')) return Response.json(copia);
    if (String(url).includes('despues=0')) {
      return pagina([alta], '101', '100', true);
    }
    expect(String(url)).toContain('despues=100&hasta=101');
    expect(await cargarProyeccion(alcance, alta.intervencionId)).toMatchObject({ origen: 'servidor' });
    return pagina([critico], '101');
  }));

  await sincronizar(alcance);
  expect(await leerEstadoCola(alcance)).toMatchObject({ estadoServidor: 'disponible' });
  expect(await leerProyeccionLocal(alcance, alta.intervencionId)).toMatchObject({ ultimoSeq: '101', estado: copia });
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Sin red')));
  expect(await cargarProyeccion(alcance, alta.intervencionId)).toMatchObject({ origen: 'telefono', proyeccion: copia });
});

test('reconstruye una proyección dañada por la versión anterior sin descartar capturas o copias', async () => {
  const alcance = contexto();
  const clave = claveDeAlcance(alcance);
  const alta = confirmado(alcance, propuesta(alcance), '1');
  const copia = reducirEventoV2(undefined, alta);
  const db = await abrirBaseLocal();
  await db.put('meta', JSON.stringify({ despues: '1' }), `sync:cursor:${clave}`);
  await db.put('meta', JSON.stringify('sin-contacto'), `sync:servidor:${clave}`);
  await db.put('proyecciones', {
    ultimoSeq: '1', version: 1, estado: { proyeccion: JSON.parse(JSON.stringify(copia)), copiadaEn: new Date().toISOString() },
  }, [clave, alta.intervencionId]);
  await guardarCaptura(alcance, propuesta(alcance), []);
  const fetchV2 = vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method === 'POST') return Response.json({}, { status: 503 });
    return pagina([alta], '1');
  });
  vi.stubGlobal('fetch', fetchV2);

  expect(await leerEstadoCola(alcance)).toMatchObject({ pendientes: 1, estadoServidor: 'pendiente' });
  await sincronizar(alcance);
  expect(fetchV2).toHaveBeenLastCalledWith('/api/v2/eventos?despues=0', expect.anything());
  expect(await leerProyeccionLocal(alcance, alta.intervencionId)).toMatchObject({ estado: copia });
  expect(await leerEstadoCola(alcance)).toMatchObject({ pendientes: 1, estadoServidor: 'disponible' });
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Sin red')));
  expect(await cargarProyeccion(alcance, alta.intervencionId)).toMatchObject({ origen: 'telefono', proyeccion: copia });
});

test.each([
  ['fetch rechazado', () => Promise.reject(new TypeError('Sin red')), 'sin-contacto'],
  ['tiempo agotado', () => Promise.reject(new DOMException('Tiempo agotado', 'TimeoutError')), 'sin-contacto'],
  ...[502, 503, 504].map((status) => [`HTTP ${status} de pasarela`, async () => new Response(null, { status }), 'sin-contacto'] as const),
  ...[422, 500].map((status) => [`HTTP ${status} del servidor`, async () => Response.json({
    error: { codigo: 'PRUEBA', mensaje: 'Respuesta de la API' }, peticionId: 'prueba',
  }, { status }), 'respuesta-no-valida'] as const),
  ['JSON roto', async () => new Response('{'), 'respuesta-no-valida'],
] as const)('clasifica %s según si el servidor respondió', async (_caso, responder, estadoServidor) => {
  const alcance = contexto();
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(responder));
  await sincronizar(alcance);
  expect(await leerEstadoCola(alcance)).toMatchObject({ estadoServidor });
});

test('una pasarela caída conserva la captura y su Retry-After', async () => {
  const alcance = contexto();
  const captura = propuesta(alcance);
  const reloj = vi.spyOn(Date, 'now').mockReturnValue(100_000);
  const fetchV2 = vi.fn<typeof fetch>(async () => new Response(null, {
    status: 502, headers: { 'Retry-After': '10' },
  }));
  vi.stubGlobal('fetch', fetchV2);
  await guardarCaptura(alcance, captura, []);
  expect(await sincronizar(alcance)).toEqual({ enviados: 0, pendientes: 1 });
  expect(await leerIncidencia(alcance, captura.id)).toMatchObject({ codigo: 'SIN_CONTACTO', revision: false });
  reloj.mockReturnValue(109_999);
  await sincronizar(alcance);
  expect(fetchV2).toHaveBeenCalledTimes(2);
});

test.each([null, '10'])('un acuse adelanta el sondeo del feed y respeta su Retry-After (%s)', async (espera) => {
  const alcance = contexto();
  const captura = propuesta(alcance);
  const evento = confirmado(alcance, captura, '1');
  const reloj = vi.spyOn(Date, 'now').mockReturnValue(100_000);
  const rechazaFeed = espera === null ? new Response('{')
    : new Response(null, { status: 503, headers: { 'Retry-After': espera } });
  const fetchV2 = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(rechazaFeed)
    .mockResolvedValueOnce(Response.json({ duplicado: false, evento }, { status: 201 }))
    .mockResolvedValueOnce(pagina([evento], '1'));
  vi.stubGlobal('fetch', fetchV2);
  await sincronizar(alcance);
  await guardarCaptura(alcance, captura, []);

  reloj.mockReturnValue(100_100);
  expect(await sincronizar(alcance)).toEqual({ enviados: 1, pendientes: 0 });
  if (espera === null) {
    expect(await leerEstadoCola(alcance)).toMatchObject({ estadoServidor: 'disponible' });
  } else {
    expect(fetchV2).toHaveBeenCalledTimes(2);
  }
});

function rechazarCaptura(versionActual = 1) {
  return vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method === 'PUT') return Response.json({ sha256: String(_url).split('/').at(-1), bytes: (init.body as Blob).size });
    if (init?.method !== 'POST') return pagina();
    return Response.json({ error: {
      codigo: 'VERSION_DESACTUALIZADA', mensaje: 'Cambió', detalles: { versionActual },
    }, peticionId: 'prueba' }, { status: 409 });
  });
}

test('conservar el remoto borra el fallo y solo las fotos huérfanas, y deja los dependientes para recreación', async () => {
  const alcance = contexto();
  const primero = propuesta(alcance);
  const foto = { sha256: 'a'.repeat(64), bytes: new Blob(['foto sintética']) };
  const compartida = { sha256: 'b'.repeat(64), bytes: new Blob(['foto compartida']) };
  const dependiente = { ...propuesta(alcance, primero.intervencionId, 1), predecesores: [primero.id] };
  const indirecta = { ...propuesta(alcance), predecesores: [dependiente.id] };
  const sucesora = propuesta(alcance, primero.intervencionId, 2);
  const captura = await guardarCaptura(alcance, primero, [foto, compartida]);
  await guardarCaptura(alcance, dependiente, [compartida]);
  await guardarCaptura(alcance, indirecta, []);
  await guardarCaptura(alcance, sucesora, []);
  const fetchV2 = rechazarCaptura();
  vi.stubGlobal('fetch', fetchV2);
  expect(await sincronizar(alcance)).toMatchObject({ enviados: 0, pendientes: 4 });
  await resolverCapturaEnRevision(alcance, primero.id, { conservarRemoto: true });

  const db = await abrirBaseLocal();
  expect(await db.get('outbox', [captura.alcance, primero.id])).toBeUndefined();
  expect(await db.get('blobs', [captura.alcance, foto.sha256])).toBeUndefined();
  expect(await db.get('blobs', [captura.alcance, compartida.sha256])).toBeDefined();
  expect(await leerIncidencia(alcance, primero.id)).toBeUndefined();
  for (const operacion of [dependiente, indirecta, sucesora]) {
    expect(await db.get('outbox', [captura.alcance, operacion.id])).toMatchObject({ predecesores: [] });
    expect(await leerIncidencia(alcance, operacion.id)).toMatchObject({
      codigo: 'DEPENDENCIA_POR_RECREAR', revision: true,
    });
  }
  await sincronizar(alcance);
  expect(fetchV2.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  expect(await leerAck(alcance, primero.id)).toBeUndefined();
});

test('reemplaza con otro ID sobre la versión vigente y sincroniza antes de las capturas marcadas', async () => {
  const alcance = contexto();
  const primero = propuesta(alcance);
  const dependiente = { ...propuesta(alcance, primero.intervencionId, 1), predecesores: [primero.id] };
  await guardarCaptura(alcance, primero, []);
  await guardarCaptura(alcance, dependiente, []);
  vi.stubGlobal('fetch', rechazarCaptura(3));
  await sincronizar(alcance);

  const reemplazo = { ...propuesta(alcance, primero.intervencionId, 3), tipo: 'intervencion-replanificada' };
  await expect(resolverCapturaEnRevision(alcance, primero.id, { reemplazo: { ...reemplazo, id: primero.id } })).rejects.toThrow();
  await expect(resolverCapturaEnRevision(alcance, primero.id, { reemplazo: { ...reemplazo, versionBase: 2 } })).rejects.toThrow();
  await expect(resolverCapturaEnRevision(alcance, primero.id, { reemplazo: { ...reemplazo, predecesores: [primero.id] } })).rejects.toThrow();
  expect(await leerEstadoCola(alcance)).toMatchObject({ pendientes: 2, enRevision: 1 });

  await Promise.all([
    resolverCapturaEnRevision(alcance, primero.id, { reemplazo }),
    resolverCapturaEnRevision(alcance, primero.id, { reemplazo }),
  ]);
  const ack = confirmado(alcance, reemplazo, '1');
  const fetchV2 = vi.fn<typeof fetch>(async (_url, init) => init?.method === 'POST'
    ? Response.json({ duplicado: false, evento: ack }, { status: 201 }) : pagina());
  vi.stubGlobal('fetch', fetchV2);
  expect(await sincronizar(alcance)).toEqual({ enviados: 1, pendientes: 1 });
  expect(fetchV2.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body))))
    .toEqual([reemplazo]);
  expect(await leerAck(alcance, reemplazo.id)).toEqual(ack);
  expect(await leerIncidencia(alcance, dependiente.id)).toMatchObject({ revision: true });
});

test('reconcilia con decisión explícita las capturas previas del mismo actor y dispositivo', async () => {
  const anterior = contexto();
  const vigente = { ...anterior, servidorId: crypto.randomUUID(), revisionPermisos: '2' };
  const primero = {
    ...propuesta(anterior), tipo: 'hallazgo-registrado',
    datos: { hallazgoId: crypto.randomUUID(), clase: 'observacion', severidad: 'menor', descripcion: 'Hallazgo sintético' },
  };
  const foto = { sha256: 'a'.repeat(64), bytes: new Blob(['foto sintética']) };
  const captura = await guardarCaptura(anterior, primero, [foto]);
  const db = await abrirBaseLocal();
  const fetchV2 = vi.fn<typeof fetch>(async () => pagina());
  vi.stubGlobal('fetch', fetchV2);

  expect(await leerEstadoCola(vigente)).toMatchObject({ deContextoAnterior: 1, pendientes: 0 });
  expect(await listarCapturasDeContextoAnterior(vigente)).toEqual([captura]);
  await sincronizar(vigente);
  expect(fetchV2.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  for (const inaccesible of [{ ...vigente, actorId: 'otro' }, { ...vigente, dispositivoId: crypto.randomUUID() }]) {
    expect(await listarCapturasDeContextoAnterior(inaccesible)).toEqual([]);
    await resolverCapturaEnRevision(inaccesible, primero.id, { conservarRemoto: true });
    expect(await db.get('outbox', [captura.alcance, primero.id])).toBeDefined();
  }

  const fotosAntes = await db.count('blobs');
  const reemplazo = { ...primero, id: crypto.randomUUID(), versionBase: 4,
    datos: { ...primero.datos, evidencias: [foto.sha256] } };
  await expect(resolverCapturaEnRevision(vigente, primero.id, {
    reemplazo: { ...reemplazo, datos: { ...reemplazo.datos, evidencias: [foto.sha256, 'c'.repeat(64)] } },
  })).rejects.toThrow('Falta una foto local');
  expect(await db.count('blobs')).toBe(fotosAntes);
  expect(await db.get('outbox', [captura.alcance, primero.id])).toEqual(captura);
  const nueva = await resolverCapturaEnRevision(vigente, primero.id, { reemplazo });
  expect(nueva).toMatchObject({ contexto: vigente, propuesta: reemplazo, fotos: [foto.sha256] });
  expect(await db.get('blobs', [nueva!.alcance, foto.sha256])).toBeDefined();
  expect(await db.get('blobs', [captura.alcance, foto.sha256])).toBeUndefined();
  expect(await leerEstadoCola(vigente)).toMatchObject({ deContextoAnterior: 0, pendientes: 1 });
});

test('una captura vigente requiere revisión y una concesión activa protege el envío', async () => {
  const alcance = contexto();
  const operacion = propuesta(alcance);
  const captura = await guardarCaptura(alcance, operacion, []);
  const db = await abrirBaseLocal();
  const llave = `sync:concesion:${captura.alcance}`;
  await expect(resolverCapturaEnRevision(alcance, operacion.id, { conservarRemoto: true }))
    .rejects.toThrow('La captura no está en revisión');

  const nuevaSesion = { ...alcance, revisionPermisos: '2' };
  await db.put('meta', JSON.stringify({ token: 'envio-otra-pestaña', vence: Date.now() + 20_000 }), llave);
  await expect(resolverCapturaEnRevision(nuevaSesion, operacion.id, { conservarRemoto: true }))
    .rejects.toThrow('Espera a que termine la sincronización');
  expect(await db.get('outbox', [captura.alcance, operacion.id])).toEqual(captura);

  await db.delete('meta', llave);
  await resolverCapturaEnRevision(nuevaSesion, operacion.id, { conservarRemoto: true });
  expect(await leerEstadoCola(nuevaSesion)).toMatchObject({ pendientes: 0, deContextoAnterior: 0 });
});

// ENTREGA-CARRERA (TMP-161): «Guardar corrección» pedía enviar mientras corría la vuelta del indicador, que ya había
// leído la cola y estaba descargando el feed: la corrección esperaba al feed (o seguía en cola, hallazgo «Abierto»).
// Ahora la vuelta corta la descarga, publica y la reanuda desde el cursor; el envío no espera al feed colgado.
test('un envío pedido durante la descarga del feed publica ya, aunque el feed no responda, y reanuda la descarga', async () => {
  const alcance = contexto();
  const operacion = propuesta(alcance);
  const evento = confirmado(alcance, operacion, '1');
  let feedPedido!: () => void;
  const primeraLectura = new Promise<void>((resolver) => { feedPedido = resolver; });
  const posts: string[] = [];
  const lecturas: string[] = [];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url, init) => {
    if (init?.method === 'POST') {
      posts.push(JSON.parse(String(init.body)).id);
      return Response.json({ duplicado: false, evento }, { status: 201 });
    }
    lecturas.push(String(url));
    if (lecturas.length === 1) {
      feedPedido();
      // El feed se cuelga: solo termina si se corta.
      return new Promise<Response>((_resolver, rechazar) => init?.signal?.addEventListener('abort', () => rechazar(init.signal?.reason)));
    }
    return pagina([evento], '1');
  }));

  const sondeo = sincronizar(alcance);
  await primeraLectura;
  await guardarCaptura(alcance, operacion, []);
  await enviarV2(alcance);
  expect(posts).toEqual([operacion.id]);
  expect(await leerAck(alcance, operacion.id)).toEqual(evento);
  expect(await sondeo).toEqual({ enviados: 1, pendientes: 0 });
  expect(lecturas).toEqual(['/api/v2/eventos?despues=0', '/api/v2/eventos?despues=0']);
  expect(await leerProyeccionLocal(alcance, operacion.intervencionId)).toMatchObject({ version: 1, ultimoSeq: '1' });
  expect(await leerEstadoCola(alcance)).toMatchObject({ estadoServidor: 'disponible' });
});

function cerrojosDelNavegador() {
  const tomados = new Set<string>();
  return {
    tomados,
    async request<T>(
      nombre: string, opciones: { ifAvailable?: boolean; signal?: AbortSignal }, trabajo: (cerrojo: object | null) => Promise<T>,
    ) {
      while (tomados.has(nombre)) {
        if (opciones.ifAvailable) return trabajo(null);
        opciones.signal?.throwIfAborted();
        await new Promise((resolver) => setTimeout(resolver, 5));
      }
      tomados.add(nombre);
      try {
        return await trabajo({ name: nombre });
      } finally {
        tomados.delete(nombre);
      }
    },
  };
}

// ENTREGA-CARRERA (TMP-161): una página que navega a mitad de envío dejaba su concesión en IndexedDB hasta 20 s y la
// página nueva no podía enviar la corrección. El cerrojo del navegador se suelta con la página: si está libre, la
// concesión es huérfana y se toma; si otra pestaña viva lo tiene, no se toca y un envío pedido espera a que lo suelte.
test('con Web Locks, una concesión huérfana no bloquea el envío y una pestaña viva sí', async () => {
  const alcance = contexto();
  const operacion = propuesta(alcance);
  const evento = confirmado(alcance, operacion, '1');
  const cerrojos = cerrojosDelNavegador();
  vi.stubGlobal('navigator', { locks: cerrojos });
  const fetchV2 = vi.fn<typeof fetch>(async (_url, init) => init?.method === 'POST'
    ? Response.json({ duplicado: false, evento }, { status: 201 })
    : pagina([evento], '1'));
  vi.stubGlobal('fetch', fetchV2);
  const captura = await guardarCaptura(alcance, operacion, []);
  const db = await abrirBaseLocal();
  const llave = `sync:concesion:${captura.alcance}`;
  const huerfana = JSON.stringify({ token: 'pagina-cerrada', vence: Date.now() + 20_000 });
  await db.put('meta', huerfana, llave);

  const nombre = `pilas:sincronizacion:${captura.alcance}`;
  cerrojos.tomados.add(nombre);
  expect(await sincronizar(alcance)).toEqual({ enviados: 0, pendientes: 1 });
  expect(fetchV2).not.toHaveBeenCalled();
  expect(await db.get('meta', llave)).toBe(huerfana);

  const envio = sincronizarV2(alcance, true);
  await new Promise((resolver) => setTimeout(resolver, 30));
  expect(fetchV2).not.toHaveBeenCalled();
  cerrojos.tomados.delete(nombre);
  expect(await envio).toEqual({ enviados: 1, pendientes: 0 });
  expect(await leerAck(alcance, operacion.id)).toEqual(evento);
  expect(await db.get('meta', llave)).toBeUndefined();
});
