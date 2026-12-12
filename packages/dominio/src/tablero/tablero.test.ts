import { expect, test } from 'vitest';
import type { ActorV2, EventoConfirmadoV2, ProyeccionV2 } from '../sincronizacion/contrato.js';
import { reducirEventoV2 } from '../sincronizacion/proyeccion.js';
import {
  ActividadItemSchema, TrabajoTableroSchema, componerTrabajo, indexarConflictos, resumirActividad,
} from './index.js';

const id = 'e9874e6a-b781-487f-b3ab-cbe655b18a42';
const otroId = '5a2c02f2-33cd-4895-93e4-da15cdfb223c';
const momento = '2026-12-10T05:00:00.000Z';
const ventana = { cierre: '23:00', apertura: '05:30' };
const actor: ActorV2 = { id: 'mantenedor', rol: 'mantenedor', empresa: 'empresa de prueba' };

function proyeccion(): ProyeccionV2 {
  return {
    id, version: 1, ultimoSeq: '1', estado: 'planificada', versionCatalogo: 1,
    planResuelto: {
      entrada: {
        empresa: 'Empresa de prueba', numeroIot: 'IOT-SINTÉTICO', numeroOrden: 'ORD-SINTÉTICA',
        descripcion: 'Inspección del soporte', tipo: 'inspeccion', zona: 'Z-1', via: '1',
        inicio: { fecha: '2026-12-10', hora: '00:00' }, fin: { fecha: '2026-12-10', hora: '01:30' },
      },
      zona: { codigo: 'Z-1', nombre: 'Zona sintética', ordenLineal: 1, tipo: 'estacion' },
      inicioUtc: momento, finUtc: '2026-12-10T06:30:00.000Z', supuestos: [],
    },
    checklist: [], respuestas: [], hallazgos: [], custodia: [], evaluacionUltima: null,
  };
}

function evento(tipo: string, datos: EventoConfirmadoV2['datos'] = {}): EventoConfirmadoV2 {
  return {
    id: otroId, tipo, datos, actor, esquema: 2, intervencionId: id, seq: '2', version: 2,
    dispositivoId: null, capturadoEnDispositivo: null, sincronizadoEnServidor: momento,
    avisos: [], revisionPermisos: '1', importacionId: null,
  };
}

test('deriva el trabajo del plan, evidencia de riesgo y último evento', () => {
  const plan = proyeccion();
  Object.assign(plan.planResuelto.entrada, {
    descripcion: 'S'.repeat(150), sistema: 'Sistema de prueba', categoriaRiesgo: 'alta',
    cuadrilla: ['Cuadrilla A', 'Cuadrilla B'], fuente: { documento: 'Plan inventado', pagina: 4 },
  });
  plan.checklist = [{ codigoActividad: 'ACT', item: 'Medición', orden: 1, tipoRespuesta: 'si_no', critico: true }];
  plan.hallazgos = [{
    hallazgoId: otroId, clase: 'no_conformidad', severidad: 'crítica', descripcion: 'Hallazgo sintético',
    abierto: true, registradoEn: momento, correccionEventoId: null, cierreEventoId: null, cerradoEn: null,
  }];
  const trabajo = TrabajoTableroSchema.parse(componerTrabajo(plan, actor, {
    actualizadoEn: momento, ventana, duracionMin: 55, riesgo: { fallasRecientes: 0 },
    conflictos: [{ codigo: 'R01', regla: 'Coinciden en la zona.', severidad: 'bloquea', con: otroId }],
  }));
  expect(trabajo).toMatchObject({
    id, version: 1, referencia: 'IOT-SINTÉTICO', titulo: 'S'.repeat(119) + '…', descripcion: 'S'.repeat(150),
    prioridad: 'media', puntajeRiesgo: 58.33, empresa: 'Empresa de prueba', cuadrilla: 'Cuadrilla A, Cuadrilla B',
    zona: 'Zona sintética', zonaOrden: 1, fecha: '2026-12-10', inicio: momento, fin: '2026-12-10T06:30:00.000Z',
    horaConsta: true, estimadoMin: 55, venceA: '2026-12-10T10:30:00.000Z',
    etiquetas: ['Sistema de prueba', 'alta', 'conflicto', 'hallazgo-critico'],
    checklistPendiente: 1, hallazgosAbiertos: 1, criticosAbiertos: 1, comentarios: 0,
    actualizadoEn: momento, fuente: { plan: 'Plan inventado', pagina: 4 }, necesitaMiAccion: true,
  });
  expect(TrabajoTableroSchema.safeParse({ ...trabajo, campoAjeno: true }).success).toBe(false);
});

test('enmascara las horas imputadas y deja sin dato lo que no tiene evidencia', () => {
  const plan = proyeccion();
  plan.planResuelto.entrada.inicio.hora = undefined;
  plan.planResuelto.entrada.fin = undefined;
  const trabajo = componerTrabajo(plan, actor, { actualizadoEn: momento });
  expect(trabajo).toMatchObject({
    inicio: null, fin: null, horaConsta: false, estimadoMin: null, venceA: null,
    prioridad: null, puntajeRiesgo: null, sistema: null, cuadrilla: null, checklistPendiente: null, fuente: null,
    etiquetas: ['dato-pendiente'],
  });
});

test.each([
  ['planificada', [false, false, true]], ['en_curso', [false, false, true]], ['entregada', [false, true, false]],
  ['recibida', [true, false, false]], ['verificada', [true, false, false]], ['aprobada', [false, false, false]],
  ['cancelada', [false, false, false]],
] as const)('marca la acción por rol en %s', (estado, esperado) => {
  const plan = { ...proyeccion(), estado };
  const roles = ['supervisor', 'operador', 'mantenedor'] as const;
  expect(roles.map((rol) => componerTrabajo(plan, { ...actor, rol }, { actualizadoEn: momento }).necesitaMiAccion))
    .toEqual(esperado);
});

test('enlaza por UUID aun con alias coincidentes y traduce incertidumbre del motor', () => {
  const primero = proyeccion();
  const segundo = { ...proyeccion(), id: otroId };
  const conflictos = indexarConflictos([primero, segundo], ventana);
  expect(conflictos.get(id)).toEqual([{ codigo: 'R01', regla: expect.any(String), severidad: 'bloquea', con: otroId }]);
  expect(conflictos.get(otroId)?.[0]?.con).toBe(id);
  segundo.planResuelto.entrada.via = undefined;
  expect(indexarConflictos([primero, segundo], ventana).get(id)?.[0]?.severidad).toBe('por-confirmar');
  segundo.estado = 'cancelada';
  expect(indexarConflictos([primero, segundo], ventana).get(id)).toBeUndefined();
});

function trabajoEnZona(numero: number, orden: number, adyacentes?: string[]): ProyeccionV2 {
  const trabajo = proyeccion();
  trabajo.id = `00000000-0000-4000-8000-${String(numero).padStart(12, '0')}`;
  const codigo = `Z-${orden}`;
  trabajo.planResuelto.zona = { codigo, nombre: codigo, ordenLineal: orden, tipo: 'estacion', adyacentes };
  trabajo.planResuelto.entrada.zona = codigo;
  return trabajo;
}

test('41 trabajos simultáneos en zonas aisladas no agotan el tope de pares', () => {
  const trabajos = Array.from({ length: 41 }, (_, i) => trabajoEnZona(i, i * 10));
  expect(indexarConflictos(trabajos, ventana).size).toBe(0);
});

test('conserva todos los pares de 120 trabajos simultáneos repartidos en 30 zonas', () => {
  const trabajos = Array.from({ length: 120 }, (_, i) => trabajoEnZona(i, (i % 30) * 10));
  const conflictos = indexarConflictos(trabajos, ventana);
  for (const [i, trabajo] of trabajos.entries()) {
    const vecinos = trabajos.filter((vecino, j) => i !== j && i % 30 === j % 30).map(({ id }) => id);
    expect(conflictos.get(trabajo.id)).toEqual(expect.arrayContaining(
      vecinos.map((con) => ({ codigo: 'R01', regla: expect.any(String), severidad: 'bloquea', con })),
    ));
    expect(conflictos.get(trabajo.id)).toHaveLength(vecinos.length);
  }
});

test('el pico se declara en la zona y sus vecinas que se solapan', () => {
  const vecina = trabajoEnZona(0, 50, ['Z-10']);
  const densa = Array.from({ length: 41 }, (_, i) => trabajoEnZona(i + 1, 10, []));
  const sinAdyacencia = trabajoEnZona(42, 11);
  const posterior = trabajoEnZona(43, 50, ['Z-10']);
  posterior.planResuelto.entrada.inicio.hora = '01:30';
  posterior.planResuelto.entrada.fin!.hora = '02:30';
  const conflictos = indexarConflictos([vecina, ...densa, sinAdyacencia, posterior], ventana);
  expect(conflictos.get(vecina.id)).toContainEqual(expect.objectContaining({ codigo: 'conflictos-truncados' }));
  expect(conflictos.get(densa.at(-1)!.id)).toContainEqual(expect.objectContaining({ codigo: 'conflictos-truncados' }));
  expect(conflictos.get(sinAdyacencia.id)).toBeUndefined();
  expect(conflictos.get(posterior.id)).toBeUndefined();
});

test('respeta las declaraciones por trabajo cuando cambia el catálogo de una zona', () => {
  const antes = trabajoEnZona(0, 10, ['Z-50']);
  const despues = trabajoEnZona(1, 10, []);
  const otraZona = trabajoEnZona(2, 50);
  const contigua = trabajoEnZona(3, 51);
  const conflictos = indexarConflictos([otraZona, contigua, despues, antes], ventana);
  expect(conflictos.get(antes.id)?.map(({ con }) => con)).toEqual(expect.arrayContaining([despues.id, otraZona.id]));
  expect(conflictos.get(despues.id)?.map(({ con }) => con)).toEqual([antes.id]);
  expect(conflictos.get(otraZona.id)?.map(({ con }) => con)).toEqual([contigua.id, antes.id]);
});

test('el comentario es texto plano, avanza el registro y conserva una aprobación previa', () => {
  const plan = { ...proyeccion(), estado: 'aprobada' } as const;
  const historico = evento('comentario-agregado', { texto: 'Texto sintético con < y >' });
  expect(reducirEventoV2(plan, historico)).toEqual({ ...plan, ultimoSeq: '2', version: 2, comentarios: 1 });
  const comentario: EventoConfirmadoV2 = { ...historico, datos: { ...historico.datos, versionOperativa: 1 } };
  expect(reducirEventoV2(plan, comentario)).toEqual({ ...plan, ultimoSeq: '2', versionRegistro: 2, comentarios: 1 });
  expect(ActividadItemSchema.parse(resumirActividad(comentario, actor.empresa!))).toEqual({
    id: otroId, tipo: comentario.tipo, momento, actor: { rol: 'mantenedor', nombre: 'Mantenedor', empresa: actor.empresa },
    resumen: 'Agregó un comentario.', texto: comentario.datos.texto, adjuntos: [],
  });
  const foto = 'f'.repeat(64);
  expect(resumirActividad(evento('respuesta-checklist', { orden: 1, valor: true, evidencias: [foto] }), null))
    .toMatchObject({ resumen: 'Registró una respuesta de la lista de chequeo.', adjuntos: [{ tipo: 'foto', id: foto }] });
  const importado = resumirActividad({ ...evento('intervencion-planificada'), importacionId: otroId }, null);
  expect(importado).toMatchObject({ resumen: 'Importó la intervención.', texto: null });
});

test('una devolución pasada de hora se vincula al único trabajo implicado', () => {
  const plan = proyeccion();
  plan.planResuelto.entrada.fin = { fecha: '2026-12-10', hora: '06:00' };
  plan.planResuelto.finUtc = '2026-12-10T11:00:00.000Z';
  expect(indexarConflictos([plan], ventana).get(id)).toEqual([
    { codigo: 'R04', regla: expect.any(String), severidad: 'bloquea', con: id },
  ]);
  expect(indexarConflictos([plan]).get(id)).toBeUndefined();
  plan.planResuelto.finUtc = null;
  expect(indexarConflictos([plan], ventana).get(id)?.[0]?.severidad).toBe('por-confirmar');
});

test('un punto intermedio con orden lineal decimal conserva su posición y sus conflictos (REAL-FIX)', () => {
  const intermedia = trabajoEnZona(0, 7.5);
  const trabajo = TrabajoTableroSchema.parse(componerTrabajo(intermedia, actor, { actualizadoEn: momento, ventana }));
  expect(trabajo.zonaOrden).toBe(7.5);
  // Adyacencia por orden: diferencia de 1 también con decimales; misma zona siempre.
  const mismaZona = trabajoEnZona(1, 7.5);
  const vecinaPorOrden = trabajoEnZona(2, 8.5);
  const lejana = trabajoEnZona(3, 9);
  const conflictos = indexarConflictos([intermedia, mismaZona, vecinaPorOrden, lejana], ventana);
  expect(conflictos.get(intermedia.id)?.map(({ con }) => con)).toEqual(expect.arrayContaining([mismaZona.id, vecinaPorOrden.id]));
  expect(conflictos.get(lejana.id)).toBeUndefined();
  // Adyacencia declarada entre el punto intermedio y las estaciones enteras que lo rodean.
  const declarada = trabajoEnZona(4, 7.5, ['Z-7', 'Z-8']);
  const anterior = trabajoEnZona(5, 7);
  const siguiente = trabajoEnZona(6, 8);
  const declarados = indexarConflictos([declarada, anterior, siguiente], ventana);
  expect(declarados.get(declarada.id)?.map(({ con }) => con)).toEqual(expect.arrayContaining([anterior.id, siguiente.id]));
});
