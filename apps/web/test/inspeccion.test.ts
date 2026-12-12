import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { abrirBaseLocal } from '../src/datos/base-local.js';
import type { AlcanceLocal } from '../src/datos/outbox.js';
import { antecedentesDe, baseDesde, cargarProyeccion, guardarEnTelefono, leerEstadoDeCampo, propiosDe, versionSiguiente, type Proyeccion } from '../src/pantallas/inspeccion/campo.js';
import { aplicarCapturas } from '../src/pantallas/inspeccion/dominio.js';
import { sincronizarCampo } from '../src/pantallas/inspeccion/transporte.js';

let alcance: AlcanceLocal;
const intervencion = crypto.randomUUID();
beforeEach(() => {
  alcance = { servidorId: 'srv-sintetico', actorId: 'mantenedor', revisionPermisos: 'r1', dispositivoId: crypto.randomUUID() };
});
afterEach(() => vi.unstubAllGlobals());

const proyeccion = {
  id: 'demo', version: 3, ultimoSeq: '9', estado: 'planificada',
  planResuelto: { entrada: { numeroIot: 'IOT-S-003', empresa: 'Empresa Ficticia', descripcion: 'Bombas' }, zona: { codigo: 'POZ-S-1', nombre: 'Pozo sintético' }, supuestos: ['Datos inventados'] },
  versionCatalogo: 1,
  checklist: [{ codigoActividad: 'ACT-S', orden: 1, item: 'Punto sintético', tipoRespuesta: 'si_no', critico: true }],
  respuestas: [], hallazgos: [], custodia: [], evaluacionUltima: null,
};
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });

// Servidor simulado con la forma de api-v2: sirve al doble de transporte y al transporte real del registro común.
function servidor(alPublicar: (propuesta: Record<string, unknown> & { id: string }) => Response, llamadas: string[] = []) {
  return vi.fn<typeof fetch>(async (entrada, init) => {
    const metodo = init?.method ?? 'GET';
    const url = String(entrada);
    llamadas.push(`${metodo} ${url.split('?')[0]}`);
    if (metodo === 'PUT') return json({ sha256: url.split('/').at(-1), bytes: 3 }, 201);
    if (metodo === 'POST' && url.endsWith('/eventos')) return alPublicar(JSON.parse(String(init?.body)));
    if (url.includes('/eventos')) return json({ eventos: [], hasta: '0', siguiente: '0', hayMas: false });
    return json({ error: { codigo: 'NO_ENCONTRADO', mensaje: 'Sin ruta' }, peticionId: crypto.randomUUID() }, 404);
  });
}

const acuse = (propuesta: Record<string, unknown> & { id: string }) => json({
  duplicado: false,
  evento: {
    id: propuesta.id, seq: '1', esquema: 2, intervencionId: propuesta.intervencionId, version: Number(propuesta.versionBase) + 1,
    dispositivoId: propuesta.dispositivoId, capturadoEnDispositivo: propuesta.capturadoEnDispositivo,
    sincronizadoEnServidor: '2026-12-10T07:15:30.000Z', tipo: propuesta.tipo, datos: propuesta.datos,
    actor: { id: 'mantenedor', rol: 'mantenedor' }, revisionPermisos: 'r1', avisos: [], importacionId: null,
  },
}, 201);

test('la proyección descargada queda en el teléfono y se usa sin red', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValueOnce(json(proyeccion)).mockRejectedValueOnce(new TypeError('Sin red')));
  const enLinea = await cargarProyeccion(alcance, 'demo');
  expect(enLinea).toMatchObject({ tipo: 'lista', origen: 'servidor' });
  const sinRed = await cargarProyeccion(alcance, 'demo');
  expect(sinRed).toMatchObject({ tipo: 'lista', origen: 'telefono' });
  expect(sinRed.tipo === 'lista' && sinRed.proyeccion.checklist[0]!.item).toBe('Punto sintético');
});

test('sin copia y sin red la carga lo dice; un 404 no usa la copia', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('Sin red')).mockResolvedValueOnce(json({}, 404)));
  expect(await cargarProyeccion(alcance, 'otra')).toEqual({ tipo: 'sin_copia' });
  expect(await cargarProyeccion(alcance, 'otra')).toEqual({ tipo: 'no_encontrada' });
});

test('guardar sin red deja la captura en cola y en el diario, con la foto en blobs', async () => {
  const foto = { sha256: 'a'.repeat(64), bytes: new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }) };
  const asiento = await guardarEnTelefono(alcance, 'demo', 3, {
    tipo: 'hallazgo-registrado',
    datos: { hallazgoId: crypto.randomUUID(), clase: 'no_conformidad', severidad: 'crítica', descripcion: 'Fuga', ordenChecklist: 1, evidencias: [foto.sha256] },
    fotos: [foto],
  });
  const estado = await leerEstadoDeCampo(alcance, 'demo');
  expect(estado.pendientes.map(({ propuesta }) => propuesta.id)).toEqual([asiento.id]);
  expect(estado.diario).toEqual([expect.objectContaining({ id: asiento.id, acuse: null, fotos: [foto.sha256] })]);
  expect(await (await abrirBaseLocal()).count('blobs')).toBeGreaterThan(0);
});

test('al reconectar sube la foto, envía el evento y guarda el acuse antes de marcarlo recibido', async () => {
  const sha256 = 'b'.repeat(64);
  const asiento = await guardarEnTelefono(alcance, intervencion, 3, {
    tipo: 'hallazgo-registrado',
    datos: { hallazgoId: crypto.randomUUID(), clase: 'no_conformidad', severidad: 'crítica', descripcion: 'Fuga', ordenChecklist: 1, evidencias: [sha256] },
    fotos: [{ sha256, bytes: new Blob([Uint8Array.from([1, 2, 3])]) }],
  });
  const llamadas: string[] = [];
  vi.stubGlobal('fetch', servidor(acuse, llamadas));
  const resultado = await sincronizarCampo(alcance);
  expect(resultado).toEqual({ enviados: 1, pendientes: 0, fallo: null });
  const subida = llamadas.indexOf(`PUT /api/v2/intervenciones/${intervencion}/evidencias/${sha256}`);
  expect(subida).toBeGreaterThanOrEqual(0);
  expect(llamadas.indexOf('POST /api/v2/eventos')).toBeGreaterThan(subida);
  const estado = await leerEstadoDeCampo(alcance, intervencion);
  expect(estado.pendientes).toEqual([]);
  expect(estado.diario.find(({ id }) => id === asiento.id)?.acuse).toEqual({ sincronizadoEnServidor: '2026-12-10T07:15:30.000Z', version: 4 });
});

test('si el servidor no confirma, la captura sigue en cola con el mismo ID y sin «Recibido»', async () => {
  const asiento = await guardarEnTelefono(alcance, intervencion, 3, { tipo: 'respuesta-checklist', datos: { orden: 1, valor: 'cumple' } });
  const ids: string[] = [];
  vi.stubGlobal('fetch', servidor((propuesta) => {
    ids.push(propuesta.id);
    return json({ error: { codigo: 'REINTENTAR', mensaje: 'Servidor ocupado' }, peticionId: crypto.randomUUID() }, 503);
  }));
  expect(await sincronizarCampo(alcance)).toMatchObject({ enviados: 0, pendientes: 1 });
  await sincronizarCampo(alcance);
  expect(ids.length).toBeGreaterThanOrEqual(1);
  expect(new Set(ids)).toEqual(new Set([asiento.id]));
  expect((await leerEstadoDeCampo(alcance, intervencion)).diario[0]!.acuse).toBeNull();
});

// P1-1 (TMP-52): tras el acuse, la versión base sale del ACK, no de una proyección leída antes del envío.
test('la versión de la captura siguiente parte del último acuse y de la cola, no de la proyección vieja', async () => {
  const primera = await guardarEnTelefono(alcance, intervencion, 1, { tipo: 'respuesta-checklist', datos: { orden: 1, valor: true } });
  await guardarEnTelefono(alcance, intervencion, 2, { tipo: 'respuesta-checklist', datos: { orden: 2, valor: true }, predecesores: [primera.id] });
  const conCola = await leerEstadoDeCampo(alcance, intervencion);
  expect(versionSiguiente(1, conCola)).toBe(3);
  vi.stubGlobal('fetch', servidor(acuse));
  expect((await sincronizarCampo(alcance)).pendientes).toBe(0);
  const confirmado = await leerEstadoDeCampo(alcance, intervencion);
  expect(confirmado.pendientes).toEqual([]);
  expect(confirmado.diario.map(({ acuse: a }) => a?.version)).toEqual([2, 3]);
  // La proyección en memoria sigue en 1: la siguiente captura debe ir con base 3.
  expect(versionSiguiente(1, confirmado)).toBe(3);
  // Si otra persona escribió y la proyección ya lo refleja, manda la proyección.
  expect(versionSiguiente(5, confirmado)).toBe(5);
});

// P1-2 (TMP-52): cada actor responde con su propia serie; la ajena es un antecedente con autor.
test('la base de la pantalla solo trae las respuestas del actor de la sesión y nombra las ajenas', () => {
  const conDos = {
    ...proyeccion,
    checklist: [...proyeccion.checklist, { codigoActividad: 'ACT-S', orden: 2, item: 'Otro punto', tipoRespuesta: 'si_no', critico: false }],
    respuestas: [
      { orden: 1, valor: true, actorId: 'mantenedor', eventoId: 'e1' },
      { orden: 2, valor: false, actorId: 'supervisor', eventoId: 'e2' },
    ],
  } as unknown as Proyeccion;
  expect(baseDesde(conDos, 'supervisor', new Set()).respuestas).toEqual([expect.objectContaining({ orden: 2, actorId: 'supervisor' })]);
  expect(baseDesde(conDos, 'mantenedor', new Set()).respuestas).toEqual([expect.objectContaining({ orden: 1, actorId: 'mantenedor' })]);
  expect(antecedentesDe(conDos, 'supervisor', 1, new Set())).toEqual([{ tipo: 'respuesta', actorId: 'mantenedor', valor: true }]);
  expect(antecedentesDe(conDos, 'supervisor', 2, new Set())).toEqual([]);
});

// P1-2 r2 (TMP-52): la observación «No aplica» de otra persona es un antecedente compartido. Solo la propia, con
// procedencia en el diario de este alcance (actor y teléfono), se ve elegida y cuenta para reanudar.
test('una observación «No aplica» ajena queda como antecedente y no entra en la serie del actor', async () => {
  const hallazgoId = crypto.randomUUID();
  const datos = { hallazgoId, clase: 'observacion', severidad: 'menor', descripcion: 'No aplica: Sin acceso a la bomba', ordenChecklist: 1 };
  const conNota = { ...proyeccion, hallazgos: [{ ...datos, abierto: true }] } as unknown as Proyeccion;
  const supervisor = aplicarCapturas(conNota.checklist, baseDesde(conNota, 'supervisor', new Set()), []);
  expect(supervisor.noAplica.has(1)).toBe(false);
  expect(antecedentesDe(conNota, 'supervisor', 1, new Set())).toEqual([{ tipo: 'observacion', actorId: null, nota: 'Sin acceso a la bomba' }]);

  // El mantenedor la guardó desde este teléfono: su diario prueba la procedencia.
  await guardarEnTelefono(alcance, intervencion, 3, { tipo: 'hallazgo-registrado', datos });
  const propios = propiosDe(await leerEstadoDeCampo(alcance, intervencion));
  expect(propios.has(hallazgoId)).toBe(true);
  expect(aplicarCapturas(conNota.checklist, baseDesde(conNota, 'mantenedor', propios), []).noAplica.has(1)).toBe(true);
  expect(antecedentesDe(conNota, 'mantenedor', 1, propios)).toEqual([]);
  // Quien solo consulta ve todas las series y todas las observaciones.
  expect(baseDesde(conNota, null, new Set()).hallazgos).toHaveLength(1);
});

// P2-4 (TMP-52): repetir un guardado a medias reutiliza los IDs del mismo intento y no duplica capturas.
test('guardar otra vez con el mismo ID devuelve la captura ya guardada sin duplicarla en cola ni diario', async () => {
  const id = crypto.randomUUID();
  const hallazgoId = crypto.randomUUID();
  const nueva = { id, tipo: 'hallazgo-registrado' as const, datos: { hallazgoId, clase: 'no_conformidad', severidad: 'mayor', descripcion: 'Fuga', ordenChecklist: 1 } };
  const primera = await guardarEnTelefono(alcance, intervencion, 3, nueva);
  const repetida = await guardarEnTelefono(alcance, intervencion, 3, nueva);
  expect(primera.id).toBe(id);
  expect(repetida.id).toBe(id);
  const estado = await leerEstadoDeCampo(alcance, intervencion);
  expect(estado.pendientes.map(({ propuesta }) => propuesta.id)).toEqual([id]);
  expect(estado.diario.map(({ id: asiento }) => asiento)).toEqual([id]);
});

test('si el diario no llegó a escribirse, repetir el guardado recupera la captura de la cola con su ID', async () => {
  const id = crypto.randomUUID();
  const nueva = { id, tipo: 'respuesta-checklist' as const, datos: { orden: 1, valor: true } };
  await guardarEnTelefono(alcance, intervencion, 3, nueva);
  // Simula el fallo de la escritura del diario después de confirmar la cola.
  const db = await abrirBaseLocal();
  const { claveDeDiario } = await import('../src/pantallas/inspeccion/campo.js');
  await db.delete('meta', claveDeDiario(alcance, intervencion));
  const repetida = await guardarEnTelefono(alcance, intervencion, 3, nueva);
  expect(repetida.id).toBe(id);
  const estado = await leerEstadoDeCampo(alcance, intervencion);
  expect(estado.pendientes).toHaveLength(1);
  expect(estado.diario.map(({ id: asiento }) => asiento)).toEqual([id]);
});

// P2-4 r2 (TMP-52): misma línea que la prueba del dictamen. Falta el asiento, la captura ya tiene acuse: repetir el
// intento no la vuelve a encolar, la reconstruye con su versión original y la respuesta dependiente va detrás.
test('si la captura ya tiene acuse y falta su asiento, repetir el intento la reconstruye con la versión original sin encolarla', async () => {
  const { claveDeDiario } = await import('../src/pantallas/inspeccion/campo.js');
  const { leerAck } = await import('../src/datos/outbox.js');
  const id = crypto.randomUUID();
  const hallazgo = {
    id, tipo: 'hallazgo-registrado' as const,
    datos: { hallazgoId: crypto.randomUUID(), clase: 'no_conformidad', severidad: 'mayor', descripcion: 'Fuga', ordenChecklist: 1 },
  };
  await guardarEnTelefono(alcance, intervencion, 3, hallazgo);
  // Escritura incompleta: la cola quedó, el asiento del diario no.
  await (await abrirBaseLocal()).delete('meta', claveDeDiario(alcance, intervencion));
  vi.stubGlobal('fetch', servidor(acuse));
  expect(await sincronizarCampo(alcance)).toEqual({ enviados: 1, pendientes: 0, fallo: null });
  expect((await leerAck(alcance, id))?.version).toBe(4);

  // La pantalla repite el intento con la versión que calcula ahora (4).
  const recuperado = await guardarEnTelefono(alcance, intervencion, 4, hallazgo);
  expect(recuperado.versionBase).toBe(3);
  expect(recuperado.acuse).toEqual({ sincronizadoEnServidor: '2026-12-10T07:15:30.000Z', version: 4 });
  const estado = await leerEstadoDeCampo(alcance, intervencion);
  expect(estado.pendientes).toEqual([]);
  expect(estado.diario.map(({ id: asiento, versionBase }) => [asiento, versionBase])).toEqual([[id, 3]]);

  // La respuesta dependiente sale detrás del hallazgo confirmado y recibe su propio acuse.
  const respuesta = await guardarEnTelefono(alcance, intervencion, recuperado.versionBase + 1, {
    tipo: 'respuesta-checklist', datos: { orden: 1, valor: false }, predecesores: [recuperado.id],
  });
  expect(respuesta.versionBase).toBe(4);
  expect(await sincronizarCampo(alcance)).toEqual({ enviados: 1, pendientes: 0, fallo: null });
  expect((await leerAck(alcance, respuesta.id))?.version).toBe(5);
});

// P2-3 (TMP-52): el borrador queda en el teléfono por alcance e intervención y se descarta al guardarlo.
test('el borrador local se guarda, se lee por alcance y se borra', async () => {
  const { guardarBorrador, leerBorrador } = await import('../src/pantallas/inspeccion/campo.js');
  const borrador = {
    orden: 2, vista: 'justificar' as const, guardadoEn: '2026-12-10T05:00:00.000Z', nota: 'Sin acceso a la bomba 2',
    ids: { hallazgo: 'h', capturaHallazgo: 'c1', capturaRespuesta: 'c2' },
  };
  await guardarBorrador(alcance, intervencion, borrador);
  expect(await leerBorrador(alcance, intervencion)).toEqual(borrador);
  expect(await leerBorrador({ ...alcance, actorId: 'supervisor' }, intervencion)).toBeNull();
  await guardarBorrador(alcance, intervencion, null);
  expect(await leerBorrador(alcance, intervencion)).toBeNull();
});
