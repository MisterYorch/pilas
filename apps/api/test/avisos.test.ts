import { afterEach, beforeEach, expect, test } from 'vitest';
import { RespuestaAvisosSchema } from '../../../packages/dominio/src/avisos/contrato.js';
import { prepararAvisos } from './avisos.fixture.js';

let prueba: ReturnType<typeof prepararAvisos>;
beforeEach(() => { prueba = prepararAvisos(); });
afterEach(() => prueba.db.close());

test('requiere rol, acepta solo un instante ISO y no permite fingir otro rol', async () => {
  const headers = prueba.cabeceras('supervisor');
  for (const query of ['', '?rol=otro', '?rol=supervisor&rol=operador', '?rol=supervisor&desde=2026-02-31',
    '?rol=supervisor&desde=ahora', '?rol=supervisor&otro=1']) {
    expect((await prueba.app.request('/v2/avisos' + query, { headers })).status).toBe(400);
  }
  expect((await prueba.app.request('/v2/avisos?rol=supervisor')).status).toBe(401);
  expect((await prueba.leer('operador', undefined, 'supervisor')).status).toBe(403);
  expect((await prueba.app.request('/v2/avisos?rol=supervisor', {
    headers: { ...headers, 'X-Revision-Permisos': 'anterior' },
  })).status).toBe(409);
  expect((await prueba.app.request('/v2/avisos', { method: 'POST', headers })).status).toBe(404);
});

test('deriva conflicto, inicio de campo y hallazgo sin escribir en el registro', async () => {
  const primero = prueba.planificar('FIC-01');
  prueba.planificar('FIC-02');
  const hallazgo = prueba.registrarHallazgo(primero.intervencionId, 'crítica');
  const cambios = () => prueba.db.prepare('SELECT total_changes() AS total').get();
  const antes = cambios();
  const respuesta = await prueba.leer('supervisor');
  expect(respuesta.status).toBe(200);
  expect(respuesta.headers.get('Cache-Control')).toBe('no-store');
  const cuerpo = RespuestaAvisosSchema.parse(await respuesta.json());
  expect(cuerpo.avisos.map(({ tipo }) => tipo).sort()).toEqual([
    'conflicto-nuevo', 'entrega-bloqueada', 'trabajo-iniciado',
  ]);
  expect(cuerpo.avisos.find(({ tipo }) => tipo === 'entrega-bloqueada')).toMatchObject({
    intervencion: { id: primero.intervencionId, referencia: 'FIC-01' }, momento: hallazgo.sincronizadoEnServidor,
  });
  expect(await (await prueba.leer('supervisor')).json()).toEqual(cuerpo);
  expect(cambios()).toEqual(antes);
});

test('el inicio de Mi turno se lee desde el evento confirmado aunque aún no haya inspección', async () => {
  const plan = prueba.planificar('FIC-INICIO');
  expect(await (await prueba.leer('supervisor')).json()).toEqual({ avisos: [] });
  const inicio = prueba.iniciarTrabajo(plan.intervencionId);
  const respuesta = await prueba.leer('supervisor', inicio.sincronizadoEnServidor);
  expect(respuesta.status).toBe(200);
  const { avisos } = RespuestaAvisosSchema.parse(await respuesta.json());
  expect(avisos).toMatchObject([{
    tipo: 'trabajo-iniciado',
    intervencion: { id: plan.intervencionId, referencia: 'FIC-INICIO' },
    momento: inicio.sincronizadoEnServidor,
  }]);
  expect(await (await prueba.leer('operador')).json()).toEqual({ avisos: [] });
});

test('desde es inclusivo por instante y el mantenedor solo ve trabajos de su empresa', async () => {
  const propio = prueba.planificar('FIC-PROPIA');
  const ajeno = prueba.planificar('FIC-AJENA', 'Otra empresa ficticia');
  const evento = prueba.registrarHallazgo(propio.intervencionId);
  prueba.registrarHallazgo(ajeno.intervencionId);
  const desde = evento.sincronizadoEnServidor.slice(0, -1) + '+00:00';
  const respuesta = await prueba.leer('mantenedor', desde);
  expect(respuesta.status).toBe(200);
  expect(RespuestaAvisosSchema.parse(await respuesta.json()).avisos).toMatchObject([
    { tipo: 'inspeccion-con-hallazgo', intervencion: { id: propio.intervencionId } },
  ]);
  const futuro = new Date(Date.parse(evento.sincronizadoEnServidor) + 1).toISOString();
  expect(await (await prueba.leer('mantenedor', futuro)).json()).toEqual({ avisos: [] });
});

test('no presenta como conflicto un solape que depende de un horario supuesto', async () => {
  prueba.planificar('FIC-COMPLETO');
  prueba.planificar('FIC-SIN-HORA-FIN', 'Otra empresa ficticia', '23:00', null);
  expect(await (await prueba.leer('supervisor')).json()).toEqual({ avisos: [] });
});

test('un mantenedor sin empresa asignada no recibe avisos de ninguna empresa', async () => {
  const propio = prueba.planificar('FIC-PROPIA');
  prueba.registrarHallazgo(propio.intervencionId);
  prueba.db.prepare("UPDATE actores_v2 SET empresa_clave = '' WHERE id = 'mantenedor'").run();
  expect(await (await prueba.leer('mantenedor')).json()).toEqual({ avisos: [] });
});
