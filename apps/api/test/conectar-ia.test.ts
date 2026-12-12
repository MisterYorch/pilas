import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ConexionIA, SugerenciaIA } from '../../../packages/dominio/src/ia/contrato.js';
import { entornoEntrega } from './entrega-fixture.js';
import { createApp } from '../src/app.js';

const periodo = { desde: '2026-12-09', hasta: '2026-12-11' };
const incidencia = 'Riesgo del plan sintético documentado.';
const otra = 'Otra empresa ficticia';
const segundo = 'Inspección sintética de la segunda empresa';
let entorno: ReturnType<typeof entornoEntrega>;
let segundoId: ReturnType<typeof randomUUID>;

beforeEach(async () => {
  vi.stubEnv('PILAS_NOCHE_DEMO', '2026-12-10');
  // Estas pruebas usan el actor simulado: declaran el ensayo para que la IA exista sin cuentas.
  vi.stubEnv('PILAS_IA_ENSAYO', '1');
  entorno = entornoEntrega();
  const { db, id, plan, confirmar, propuesta } = entorno;
  segundoId = randomUUID();
  await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: {
    plan: { ...plan, sistema: 'Bombas de prueba', categoriaRiesgo: 'alta' },
  } }, id));
  await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: {
    plan: { ...plan, descripcion: segundo, empresa: otra, sistema: 'Bombas de prueba', categoriaRiesgo: 'baja' },
  } }, segundoId));
  db.prepare('INSERT INTO riesgo VALUES (?, ?, ?, ?, ?, ?)').run(plan.zona, 'bombas de prueba', 'fallas', '2026-12-08', 4,
    JSON.stringify({ referencia: 'Historial inventado de bombas', desde: '2026-12-01', hasta: '2026-12-08' }));
});

afterEach(() => {
  entorno.cerrar();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function web(ruta: string, actor = 'supervisor', init?: RequestInit) {
  return entorno.request(`/v2/ia${ruta}`, {
    ...init, headers: { ...await entorno.cabeceras(actor), 'Content-Type': 'application/json', ...init?.headers },
  });
}

async function emitir(actor = 'supervisor', permitePropuestas?: boolean) {
  const respuesta = await web('/credenciales', actor, {
    method: 'POST', body: JSON.stringify({ nombre: 'Clave sintética', permitePropuestas }),
  });
  expect(respuesta.status, await respuesta.clone().text()).toBe(201);
  expect(respuesta.headers.get('Cache-Control')).toBe('no-store');
  return respuesta.json() as Promise<{ token: string; credencial: { id: string; permitePropuestas: boolean } }>;
}

const mcpHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json',
});

function rpc(token: string, name: string, args: object, headers: Record<string, string> = {}) {
  return entorno.request('/mcp', {
    method: 'POST',
    headers: { ...mcpHeaders(token), ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
}

async function llamar(token: string, name: string, args: object, headers?: Record<string, string>) {
  const respuesta = await rpc(token, name, args, headers);
  expect(respuesta.status, await respuesta.clone().text()).toBe(200);
  return CallToolResultSchema.parse((await respuesta.json()).result);
}

async function propuestas(actor = 'supervisor') {
  const respuesta = await web('', actor);
  expect(respuesta.status, await respuesta.clone().text()).toBe(200);
  return respuesta.json() as Promise<ConexionIA>;
}

async function revisar(id: string, decision: 'aceptada' | 'descartada', actor = 'supervisor') {
  return web(`/sugerencias/${id}/revision`, actor, { method: 'POST', body: JSON.stringify({ decision }) });
}

test('listar_trabajos aplica los cuatro filtros y no cruza la empresa del mantenedor', async () => {
  const { token } = await emitir('mantenedor');
  const resultado = await llamar(token, 'listar_trabajos', {
    ...periodo, empresa: 'Empresa Ficticia', zona: entorno.plan.zona, estado: 'planificada',
  }, { 'X-Actor-Id': 'supervisor' });
  expect(resultado.structuredContent).toMatchObject({ total: 1, resultados: [{ id: entorno.id }] });
  expect(JSON.stringify(resultado)).not.toContain(segundo);
  expect((await llamar(token, 'listar_trabajos', { ...periodo, empresa: otra })).structuredContent).toMatchObject({ total: 0 });
  expect((await llamar(token, 'listar_trabajos', { ...periodo, estado: 'aprobada' })).structuredContent).toMatchObject({ total: 0 });
  expect((await llamar(token, 'listar_trabajos', { ...periodo, zona: 'Otra zona' })).structuredContent).toMatchObject({ total: 0 });
  expect((await llamar(token, 'listar_trabajos', { desde: periodo.hasta, hasta: periodo.desde })).structuredContent)
    .toMatchObject({ codigo: 'PERIODO_INVALIDO' });
});

test('ver_trabajo devuelve la proyección propia y omite un id de otra empresa', async () => {
  const { token } = await emitir('mantenedor');
  expect((await llamar(token, 'ver_trabajo', { id: entorno.id })).structuredContent).toMatchObject({ id: entorno.id });
  expect(await llamar(token, 'ver_trabajo', { id: segundoId })).toMatchObject({
    isError: true, structuredContent: { codigo: 'NO_ENCONTRADO' },
  });
});

test('listar_choques admite Supervisor y Operador y deniega el cruce al Mantenedor', async () => {
  const { token } = await emitir('operador');
  expect((await llamar(token, 'listar_choques', periodo)).structuredContent).toMatchObject({
    resultados: expect.arrayContaining([expect.objectContaining({
      decision: 'conflicto', reglaId: 'R01', intervencionIds: expect.arrayContaining([entorno.id, segundoId]),
    })]),
  });
  const mantenedor = await emitir('mantenedor');
  expect(await llamar(mantenedor.token, 'listar_choques', periodo)).toMatchObject({
    isError: true, structuredContent: { codigo: 'ACCION_NO_PERMITIDA' },
  });
});

test('que_revisar_primero explica la recomendación y acota la lectura del mantenedor', async () => {
  const { token } = await emitir();
  const resultado = await llamar(token, 'que_revisar_primero', periodo);
  expect(resultado.structuredContent).toMatchObject({
    recomendaciones: expect.arrayContaining([expect.objectContaining({
      trabajoPrimero: entorno.id, otroTrabajo: segundoId, motivo: expect.stringContaining('riesgo documentado'),
      evidencia: expect.arrayContaining([expect.objectContaining({ factores: expect.any(Array) })]),
    })]),
  });
  const mantenedor = await emitir('mantenedor');
  expect(JSON.stringify(resultado.structuredContent)).toContain('riesgo del plan (alto frente a bajo)');
  const propio = await llamar(mantenedor.token, 'que_revisar_primero', periodo);
  expect(propio.isError).toBeUndefined();
  expect(JSON.stringify(propio)).not.toContain(segundoId);
});

test('cumplimiento conserva criterio, denominador y empresa y exige Supervisor', async () => {
  const { token } = await emitir();
  const resultado = await llamar(token, 'cumplimiento', { ...periodo, empresa: otra });
  expect(resultado.structuredContent).toMatchObject({
    metadatos: { versionCriterio: expect.any(String) },
    cumplimiento: { total: 1, resultados: [{ empresa: otra, numerador: 0, denominador: 1 }] },
  });
  const operador = await emitir('operador');
  expect(await llamar(operador.token, 'cumplimiento', periodo)).toMatchObject({
    isError: true, structuredContent: { codigo: 'ACCION_NO_PERMITIDA' },
  });
});

test('fallas_repetidas devuelve cortes y fuentes con cobertura explícita y restringe los agregados', async () => {
  const { token } = await emitir();
  expect((await llamar(token, 'fallas_repetidas', { zona: entorno.plan.zona, semanas: 1 })).structuredContent).toMatchObject({
    sinDatos: false, cortes: [{ zona: entorno.plan.zona, fallas: 4, fuente: { referencia: 'Historial inventado de bombas' } }],
  });
  expect((await llamar(token, 'fallas_repetidas', { sistema: 'BOMBAS DE PRUEBA', semanas: 1 })).structuredContent).toMatchObject({
    sinDatos: false, cortes: [{ sistema: 'bombas de prueba' }],
  });
  expect((await llamar(token, 'fallas_repetidas', { sistema: 'Otro sistema', semanas: 1 })).structuredContent).toMatchObject({ sinDatos: true });
  expect(await llamar(token, 'fallas_repetidas', { semanas: 1 })).toMatchObject({ isError: true });
  const mantenedor = await emitir('mantenedor');
  expect(await llamar(mantenedor.token, 'fallas_repetidas', { sistema: 'Bombas de prueba', semanas: 1 })).toMatchObject({
    isError: true, structuredContent: { codigo: 'ACCION_NO_PERMITIDA' },
  });
});

test('agotar, revocar o cambiar la empresa inutiliza la clave como corresponde', async () => {
  vi.setSystemTime(new Date('2026-12-10T23:00:15-05:00'));
  const { token, credencial } = await emitir('mantenedor');
  expect(credencial.permitePropuestas).toBe(false);
  expect(await llamar(token, 'proponer_nota', { trabajo: entorno.id, texto: incidencia })).toMatchObject({
    isError: true, structuredContent: { codigo: 'PROPUESTAS_NO_PERMITIDAS' },
  });
  expect(await llamar(token, 'proponer_prioridad', {})).toMatchObject({
    isError: true, structuredContent: { codigo: 'PROPUESTAS_NO_PERMITIDAS' },
  });
  for (let i = 0; i < 28; i++) await llamar(token, 'ver_trabajo', { id: entorno.id });
  expect(await llamar(token, 'ver_trabajo', { id: entorno.id })).toMatchObject({
    isError: true, structuredContent: { codigo: 'LIMITE_LLAMADAS' },
  });
  expect((await web(`/credenciales/${credencial.id}`, 'supervisor', { method: 'DELETE' })).status).toBe(404);
  expect((await web(`/credenciales/${credencial.id}`, 'mantenedor', { method: 'DELETE' })).status).toBe(204);
  expect((await rpc(token, 'listar_trabajos', periodo)).status).toBe(401);
  const nueva = await emitir('mantenedor');
  entorno.db.prepare("UPDATE actores_v2 SET empresa_clave='cambio sintético' WHERE id='mantenedor'").run();
  expect((await rpc(nueva.token, 'listar_trabajos', periodo)).status).toBe(401);
});

test('proponer_nota requiere alcance, registra una sugerencia y solo la revisión humana la convierte en nota', async () => {
  const { token } = await emitir('mantenedor', true);
  expect(await llamar(token, 'proponer_nota', { trabajo: segundoId, texto: incidencia })).toMatchObject({
    isError: true, structuredContent: { codigo: 'NO_ENCONTRADO' },
  });
  const solicitud = { trabajo: entorno.id, texto: incidencia };
  const nota = (await llamar(token, 'proponer_nota', solicitud)).structuredContent as { id: string };
  expect((await llamar(token, 'proponer_nota', solicitud)).structuredContent).toMatchObject({ id: nota.id, repetida: true });
  const panel = await propuestas('mantenedor');
  expect(panel.sugerencias).toMatchObject([{ id: nota.id, actor: 'IA de mantenedor', estado: 'pendiente' }]);
  expect(JSON.stringify(panel.llamadas)).not.toContain(incidencia);
  expect(JSON.stringify(panel)).not.toContain(token);
  const huella = entorno.db.prepare('SELECT huella FROM credenciales_ia').pluck().get();
  expect(huella).toMatch(/^[a-f0-9]{64}$/);
  expect((await propuestas('operador')).sugerencias).toHaveLength(0);
  expect((await web(`/sugerencias/${nota.id}/revision`, 'mantenedor', {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ decision: 'aceptada' }),
  })).status).toBe(403);
  expect((await entorno.request('/v2/eventos', { method: 'POST', headers: mcpHeaders(token) })).status).toBe(403);
  expect(entorno.db.prepare("SELECT COUNT(*) FROM eventos_v2 WHERE tipo='comentario-agregado'").pluck().get()).toBe(0);
  for (let i = 0; i < 2; i++) {
    const aceptada = await revisar(nota.id, 'aceptada', 'mantenedor');
    expect(aceptada.status).toBe(200);
    expect(await aceptada.json()).toMatchObject({ estado: 'aceptada', revisadaPor: 'mantenedor' });
  }
  expect(entorno.db.prepare("SELECT actor_id FROM eventos_v2 WHERE tipo='comentario-agregado'").pluck().all()).toEqual(['mantenedor']);
  expect((await revisar(nota.id, 'descartada', 'mantenedor')).status).toBe(409);
});

test('proponer_prioridad exige un choque real con el trabajo y admite descartar sin registrar un acto', async () => {
  const { token } = await emitir('operador', true);
  const { resultados } = (await llamar(token, 'listar_choques', periodo)).structuredContent as { resultados: { choque: object }[] };
  const choque = resultados[0]!.choque;
  const mantenedor = await emitir('mantenedor', true);
  expect(await llamar(mantenedor.token, 'proponer_prioridad', { choque, trabajoPrimero: entorno.id, motivo: incidencia }))
    .toMatchObject({ isError: true, structuredContent: { codigo: 'ACCION_NO_PERMITIDA' } });
  expect(await llamar(token, 'proponer_prioridad', { choque, trabajoPrimero: randomUUID(), motivo: incidencia }))
    .toMatchObject({ isError: true, structuredContent: { codigo: 'CHOQUE_NO_VIGENTE' } });
  const { id } = (await llamar(token, 'proponer_prioridad', {
    choque, trabajoPrimero: entorno.id, motivo: incidencia,
  })).structuredContent as { id: string };
  expect((await revisar(id, 'aceptada', 'operador')).status).toBe(403);
  expect(await (await revisar(id, 'descartada')).json()).toMatchObject({ estado: 'descartada' });
  expect(entorno.db.prepare("SELECT COUNT(*) FROM eventos_v2 WHERE tipo<>'intervencion-planificada'").pluck().get()).toBe(0);
});

test('el cliente MCP del SDK descubre, consulta prioridad y ve su propuesta en Pilas', async () => {
  const { token } = await emitir('supervisor', true);
  const cliente = new Client({ name: 'Prueba sintética', version: '1.0.0' });
  const transporte = new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (entrada, init) => {
      const solicitud = new Request(entrada, init);
      return entorno.request(new URL(solicitud.url).pathname, solicitud);
    },
  });
  try {
    await cliente.connect(transporte);
    const { tools } = await cliente.listTools();
    expect(tools.map(({ name }) => name)).toEqual([
      'listar_trabajos', 'ver_trabajo', 'listar_choques', 'que_revisar_primero', 'cumplimiento',
      'fallas_repetidas', 'proponer_prioridad', 'proponer_nota',
    ]);
    expect(tools.every(({ description, inputSchema }) => description && inputSchema.type === 'object')).toBe(true);
    const consulta = CallToolResultSchema.parse(await cliente.callTool({ name: 'que_revisar_primero', arguments: periodo }));
    expect(consulta.isError).toBeUndefined();
    const { recomendaciones } = consulta.structuredContent as { recomendaciones: { choque: object; trabajoPrimero: string; motivo: string }[] };
    const propuesta = CallToolResultSchema.parse(await cliente.callTool({
      name: 'proponer_prioridad', arguments: recomendaciones[0],
    }));
    expect(propuesta.isError).toBe(true); // La herramienta exige los tres campos de la propuesta.
    const { choque, trabajoPrimero, motivo } = recomendaciones[0]!;
    const creada = CallToolResultSchema.parse(await cliente.callTool({
      name: 'proponer_prioridad', arguments: { choque, trabajoPrimero, motivo },
    }));
    expect(creada.structuredContent).toMatchObject({ estado: 'pendiente' });
    const { sugerencias, llamadas } = await propuestas();
    expect(sugerencias).toMatchObject([{ id: creada.structuredContent?.id, estado: 'pendiente', actor: 'IA de supervisor' }]);
    expect(llamadas.map(({ herramienta, resultado }) => [herramienta, resultado])).toEqual([
      ['proponer_prioridad', 'aceptado'], ['proponer_prioridad', 'denegado'], ['que_revisar_primero', 'aceptado'],
    ]);
    const revisada = await (await revisar(sugerencias[0]!.id, 'aceptada')).json() as SugerenciaIA;
    expect(revisada.estado).toBe('aceptada');
  } finally {
    await cliente.close();
  }
});

test('protege el origen, deniega llamadas desconocidas y publica el catálogo OpenAPI', async () => {
  const { token } = await emitir();
  expect((await rpc(token, 'ver_trabajo', { id: entorno.id }, { Origin: 'https://otro.invalid' })).status).toBe(403);
  expect((await web('', 'supervisor', { headers: { Origin: 'https://otro.invalid' } })).status).toBe(403);
  expect(await llamar(token, 'aprobar_entrega', {})).toMatchObject({
    isError: true, structuredContent: { codigo: 'HERRAMIENTA_DESCONOCIDA' },
  });
  const contrato = await (await entorno.request('/v2/ia/openapi.json')).json();
  expect(contrato.paths['/mcp'].post['x-mcp-tools']).toHaveLength(8);
});

test('LOGIN-DEMO emite para el usuario autenticado y MCP conserva su alcance sin cookie', async () => {
  const ensayo = await emitir('operador', true);
  const usuario = 'gerencia-sintetica';
  const contrasena = randomBytes(18).toString('base64url');
  const sal = randomBytes(16).toString('hex');
  const app = createApp(entorno.db, { configuracionSesion: {
    clave: randomBytes(32),
    cuentas: [{ usuario, actorId: 'supervisor', sal, hash: scryptSync(contrasena, sal, 64).toString('hex'), versionScrypt: 1 }],
  } });
  const sesion = await entorno.cabeceras('supervisor');
  const data = JSON.stringify({ nombre: 'Con cuenta', permitePropuestas: true });
  expect((await app.request('/v2/ia/credenciales', { method: 'POST', headers: sesion, body: data })).status).toBe(401);
  const entrada = await app.request('/v2/sesion/entrar', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario, contrasena }),
  });
  expect(entrada.status).toBe(200);
  const cookie = entrada.headers.get('Set-Cookie')!.split(';')[0]!;
  const cabeceras = { ...sesion, Cookie: cookie, 'Content-Type': 'application/json' };
  const creada = await app.request('/v2/ia/credenciales', { method: 'POST', headers: cabeceras, body: data });
  expect(creada.status).toBe(201);
  const { token, credencial } = await creada.json() as { token: string; credencial: { id: string } };
  const llamarSinCookie = (clave: string, name: string, args: object) => app.request('/mcp', {
    method: 'POST', headers: mcpHeaders(clave),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  expect((await llamarSinCookie(ensayo.token, 'listar_choques', periodo)).status).toBe(401);
  const lectura = await llamarSinCookie(token, 'listar_choques', periodo);
  expect(lectura.status).toBe(200);
  expect((await lectura.json()).result.structuredContent.resultados).not.toHaveLength(0);
  const nota = await llamarSinCookie(token, 'proponer_nota', { trabajo: entorno.id, texto: incidencia });
  expect((await nota.json()).result.structuredContent).toMatchObject({ estado: 'pendiente', actor: `IA de ${usuario}` });
  expect((await app.request(`/v2/ia/credenciales/${credencial.id}`, { method: 'DELETE', headers: cabeceras })).status).toBe(204);
  expect((await llamarSinCookie(token, 'listar_choques', periodo)).status).toBe(401);
});

test('sin cuentas ni PILAS_IA_ENSAYO=1, la sala no expone /mcp ni emite claves: 404 IA_NO_DISPONIBLE', async () => {
  const { token } = await emitir('supervisor', true);
  const claves = () => entorno.db.prepare('SELECT COUNT(*) FROM credenciales_ia').pluck().get();
  const antes = claves();
  for (const valor of ['0', '']) {
    vi.stubEnv('PILAS_IA_ENSAYO', valor);
    const sala = createApp(entorno.db);
    const sesion = await entorno.cabeceras('supervisor');
    const peticiones: [string, RequestInit][] = [
      ['/v2/ia/credenciales', { method: 'POST', headers: { ...sesion, 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: 'Clave de sala', permitePropuestas: true }) }],
      ['/v2/ia', { headers: sesion }],
      ['/v2/ia/trabajos-con-sugerencias', { headers: sesion }],
      ['/v2/ia/openapi.json', {}],
      ['/mcp', { method: 'POST', headers: mcpHeaders(token),
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'listar_trabajos', arguments: periodo } }) }],
      ['/mcp', { method: 'POST', headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }],
    ];
    for (const [ruta, init] of peticiones) {
      const respuesta = await sala.request(ruta, init);
      expect(respuesta.status, ruta).toBe(404);
      expect(await respuesta.json(), ruta).toMatchObject({ error: { codigo: 'IA_NO_DISPONIBLE' } });
    }
    // El resto de Pilas sigue igual en la sala.
    expect((await sala.request('/v2/sesion', { headers: sesion })).status).toBe(200);
  }
  expect(claves()).toBe(antes);
  // Con cuentas, la IA existe aunque falte la bandera: sin cookie pide sesión en lugar de responder 404.
  vi.stubEnv('PILAS_IA_ENSAYO', '0');
  const sal = randomBytes(16).toString('hex');
  const conCuentas = createApp(entorno.db, { configuracionSesion: {
    clave: randomBytes(32),
    cuentas: [{ usuario: 'cuenta-sintetica', actorId: 'supervisor', sal, hash: scryptSync('x', sal, 64).toString('hex'), versionScrypt: 1 }],
  } });
  expect((await conCuentas.request('/v2/ia/openapi.json')).status).toBe(200);
  expect((await conCuentas.request('/v2/ia', { headers: await entorno.cabeceras('supervisor') })).status).toBe(401);
});

test('el tope de sugerencias pendientes es por empresa: una empresa llena la suya y otra sigue proponiendo', async () => {
  const mantenedor = await emitir('mantenedor', true);
  const supervisor = await emitir('supervisor', true);
  const { empresa } = entorno.db.prepare<[string], { empresa: string | null }>('SELECT empresa FROM credenciales_ia WHERE id=?')
    .get(mantenedor.credencial.id)!;
  expect(empresa).not.toBeNull();
  const auditoria = entorno.db.prepare(`INSERT INTO auditoria_v2 (fecha_utc,actor_id,rol,peticion_id,accion,resultado,credencial_ia_id)
    VALUES (?,?,?,?,?,?,?)`);
  const sugerencia = entorno.db.prepare(`INSERT INTO sugerencias_ia
    (id,auditoria_id,credencial_id,tipo,trabajo_id,otros_ids,texto,creada_en) VALUES (?,?,?,?,?,?,?,?)`);
  const ahora = new Date().toISOString();
  entorno.db.transaction(() => {
    for (let i = 0; i < 200; i++) {
      const fila = auditoria.run(ahora, 'mantenedor', 'mantenedor', randomUUID(), 'proponer_nota', 'aceptado', mantenedor.credencial.id);
      sugerencia.run(randomUUID(), fila.lastInsertRowid, mantenedor.credencial.id, 'nota', entorno.id, '[]', `Nota sintética ${i}`, ahora);
    }
  })();
  expect(await llamar(mantenedor.token, 'proponer_nota', { trabajo: entorno.id, texto: incidencia })).toMatchObject({
    isError: true, structuredContent: { codigo: 'REVISION_PENDIENTE' },
  });
  expect((await llamar(supervisor.token, 'proponer_nota', { trabajo: entorno.id, texto: incidencia })).structuredContent)
    .toMatchObject({ estado: 'pendiente' });
});
