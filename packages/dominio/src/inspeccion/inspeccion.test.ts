import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Actividad, ItemChecklist } from '../contratos/index.js';
import {
  ChecklistInvalidaError,
  PREFIJO_NO_APLICA,
  aplicarCapturas,
  criterioDelPunto,
  evaluarMedida,
  exigenciasDe,
  generarChecklist,
  leerMedida,
  limitesDe,
  resumirAvance,
  valorDeRespuesta,
  veredictoDe,
} from './index.js';

const actividad: Actividad = {
  codigo: 'ACT-S-BOMBAS',
  empresa: 'Empresa Ficticia',
  sistema: 'Bombeo pluvial',
  descripcion: 'Inspección sintética de bombas pluviales',
  requisitosSeguridad: ['Tablero de bombas bloqueado y etiquetado'],
};
const item = (orden: number, extra: Partial<ItemChecklist> = {}): ItemChecklist => ({
  codigoActividad: 'ACT-S-BOMBAS', orden, item: `Punto ${orden}`, tipoRespuesta: 'si_no', critico: false, ...extra,
});

test('genera la checklist de la actividad ordenada y añade sus requisitos de seguridad como puntos críticos', () => {
  const ajeno = { ...item(1), codigoActividad: 'ACT-OTRA' };
  const checklist = generarChecklist(actividad, [item(3), ajeno, item(1, { critico: true })]);
  assert.deepEqual(checklist.map(({ orden }) => orden), [1, 3, 4]);
  assert.equal(checklist[2]!.item, 'Requisito de seguridad: Tablero de bombas bloqueado y etiquetado');
  assert.equal(checklist[2]!.critico, true);
  assert.equal(checklist[2]!.codigoActividad, 'ACT-S-BOMBAS');
});

test('la checklist rechaza órdenes repetidos e ítems fuera del contrato', () => {
  assert.throws(() => generarChecklist(actividad, [item(2), item(2)]), (error: unknown) =>
    error instanceof ChecklistInvalidaError && error.codigo === 'ORDEN_REPETIDO');
  assert.throws(() => generarChecklist(actividad, [{ ...item(1), extra: true } as ItemChecklist]), (error: unknown) =>
    error instanceof ChecklistInvalidaError && error.codigo === 'ITEM_INVALIDO');
});

test('una actividad sin ítems ni requisitos da una checklist vacía, no inventa puntos', () => {
  assert.deepEqual(generarChecklist({ ...actividad, requisitosSeguridad: undefined }, []), []);
});

test('el criterio del punto sale del rango del plan o declara que no consta', () => {
  assert.deepEqual(criterioDelPunto(item(1, { tipoRespuesta: 'medida', rangoAceptable: '2,5 a 3,5', unidad: 'bar' })), {
    origen: 'rango_del_plan', texto: '2,5 a 3,5 bar',
  });
  assert.deepEqual(criterioDelPunto(item(2, { item: 'Requisito de seguridad: Tablero bloqueado' })), {
    origen: 'requisito_de_seguridad', texto: 'Requisito de seguridad del plan',
  });
  assert.deepEqual(criterioDelPunto(item(3)), { origen: 'no_consta', texto: 'El plan no fija rango para este punto' });
});

test('No cumple exige hallazgo de no conformidad; en punto crítico la severidad es crítica y fija, con foto', () => {
  assert.deepEqual(exigenciasDe(item(1, { critico: true }), 'no_cumple'), {
    hallazgo: { clase: 'no_conformidad', severidadSugerida: 'crítica', severidadFija: true }, fotoObligatoria: true, notaObligatoria: false,
  });
  assert.deepEqual(exigenciasDe(item(1), 'no_cumple'), {
    hallazgo: { clase: 'no_conformidad', severidadSugerida: 'mayor', severidadFija: false }, fotoObligatoria: false, notaObligatoria: false,
  });
  assert.deepEqual(exigenciasDe(item(1), 'cumple'), { hallazgo: null, fotoObligatoria: false, notaObligatoria: false });
});

test('No aplica siempre pide una nota: es lo único que se registra', () => {
  assert.equal(exigenciasDe(item(1, { critico: true }), 'no_aplica').notaObligatoria, true);
  assert.equal(exigenciasDe(item(1), 'no_aplica').notaObligatoria, true);
});

test('el valor sigue el tipo del ítem: booleano, número o texto', () => {
  const medida = item(1, { tipoRespuesta: 'medida', rangoAceptable: '2,5 a 3,5', unidad: 'bar' });
  assert.equal(valorDeRespuesta(item(2), 'cumple'), true);
  assert.equal(valorDeRespuesta(item(2), 'no_cumple'), false);
  assert.equal(valorDeRespuesta(medida, 'cumple', 3.1), 3.1);
  assert.throws(() => valorDeRespuesta(medida, 'cumple'), RangeError);
  assert.equal(valorDeRespuesta(item(3, { tipoRespuesta: 'texto' }), 'no_cumple'), 'No cumple');
  assert.equal(veredictoDe(item(2), true), 'cumple');
  assert.equal(veredictoDe(item(2), false), 'no_cumple');
  assert.equal(veredictoDe(medida, 3.1), 'cumple');
  assert.equal(veredictoDe(medida, 3.6), 'no_cumple');
  assert.equal(veredictoDe(item(3, { tipoRespuesta: 'texto' }), 'Cumple'), 'cumple');
});

test('la medida se juzga contra el rango del plan; sin rango comprobable no hay veredicto', () => {
  const medida = (rangoAceptable?: string) => item(1, { tipoRespuesta: 'medida', rangoAceptable });
  assert.equal(evaluarMedida(medida('2,5 a 3,5'), 2.5), 'cumple');
  assert.equal(evaluarMedida(medida('2,5 a 3,5'), 3.51), 'no_cumple');
  assert.equal(evaluarMedida(medida('0 - 18'), 18), 'cumple');
  assert.equal(evaluarMedida(medida('hasta 18'), 10), null);
  assert.equal(evaluarMedida(medida('5 a 1'), 3), null);
  assert.equal(evaluarMedida(medida(), 3), null);
  assert.equal(leerMedida(' 3,1 '), 3.1);
  assert.equal(leerMedida('3.'), null);
  assert.equal(leerMedida('abc'), null);
});

test('los límites del plan salen de la misma expresión que el rango, sin redondear', () => {
  const medida = (rangoAceptable?: string) => item(1, { tipoRespuesta: 'medida', rangoAceptable });
  assert.deepEqual(limitesDe(medida('30,000400-50,000400')), { min: '30,000400', max: '50,000400' });
  assert.deepEqual(limitesDe(medida('0,0000000000000000000004 a 0,0000000000000000000008')),
    { min: '0,0000000000000000000004', max: '0,0000000000000000000008' });
  assert.equal(limitesDe(medida('5 a 1')), null);
  assert.equal(limitesDe(medida('hasta 18')), null);
  assert.equal(limitesDe(medida()), null);
});

const checklist = [item(1), item(2, { critico: true }), item(3), item(4), item(5), item(6)];

test('aplica capturas locales sobre la proyección: la última respuesta por punto manda', () => {
  const lista = [item(1), item(2, { critico: true }), item(3, { tipoRespuesta: 'medida', rangoAceptable: '0 a 18' })];
  const estado = aplicarCapturas(lista, { respuestas: [{ orden: 1, valor: true }], hallazgos: [] }, [
    { id: 'a', tipo: 'respuesta-checklist', datos: { orden: 2, valor: true } },
    { id: 'c', tipo: 'hallazgo-registrado', datos: { hallazgoId: 'h1', clase: 'no_conformidad', severidad: 'crítica', descripcion: 'Fuga', ordenChecklist: 2 } },
    { id: 'b', tipo: 'respuesta-checklist', datos: { orden: 2, valor: false } },
    { id: 'd', tipo: 'respuesta-checklist', datos: { orden: 3, valor: 21 } },
    { id: 'e', tipo: 'entrega-registrada', datos: {} },
  ]);
  assert.equal(estado.respuestas.get(1), 'cumple');
  assert.equal(estado.respuestas.get(2), 'no_cumple');
  assert.equal(estado.respuestas.get(3), 'no_cumple');
  assert.equal(estado.medidas.get(3), 21);
  assert.deepEqual(estado.hallazgos, [{ hallazgoId: 'h1', clase: 'no_conformidad', severidad: 'crítica', descripcion: 'Fuga', ordenChecklist: 2, abierto: true }]);
});

test('No aplica queda por decidir: no cuenta como respondido, aunque venga de la proyección, y el avance no vuelve a pedirlo', () => {
  const lista = [item(1), item(2), item(3)];
  const observacion = { hallazgoId: 'h9', clase: 'observacion' as const, severidad: 'menor' as const, descripcion: `${PREFIJO_NO_APLICA}no hay bomba 2`, ordenChecklist: 2, abierto: true };
  const local = aplicarCapturas(lista, { respuestas: [], hallazgos: [] }, [{ id: 'x', tipo: 'hallazgo-registrado', datos: observacion }]);
  assert.equal(local.respuestas.has(2), false);
  assert.deepEqual([...local.noAplica], [2]);
  const servidor = aplicarCapturas(lista, { respuestas: [{ orden: 1, valor: true }], hallazgos: [observacion] }, []);
  assert.equal(servidor.respuestas.has(2), false);
  const avance = resumirAvance(lista, servidor);
  assert.equal(avance.respondidos, 1);
  assert.equal(avance.noAplica, 1);
  assert.equal(avance.siguiente, 3);
  assert.equal(avance.criticosAbiertos, 0);
  assert.equal(avance.texto, '1 de 3 respondidos · 1 «No aplica» por decidir · sin críticos abiertos');
});

test('una respuesta registrada manda sobre la observación de No aplica del mismo punto', () => {
  const lista = [item(1)];
  const observacion = { hallazgoId: 'h9', clase: 'observacion' as const, severidad: 'menor' as const, descripcion: `${PREFIJO_NO_APLICA}sin acceso`, ordenChecklist: 1, abierto: true };
  const estado = aplicarCapturas(lista, { respuestas: [], hallazgos: [observacion] }, [{ id: 'a', tipo: 'respuesta-checklist', datos: { orden: 1, valor: true } }]);
  assert.equal(estado.respuestas.get(1), 'cumple');
  assert.equal(estado.noAplica.size, 0);
  assert.equal(resumirAvance(lista, estado).texto, '1 de 1 respondidos · sin críticos abiertos');
});

test('un ítem de texto guarda el resultado escrito: cuenta como respondido y conserva el texto (TMP-52 P2-8)', () => {
  const lista = [item(1, { tipoRespuesta: 'texto' })];
  const estado = aplicarCapturas(lista, { respuestas: [], hallazgos: [] }, [
    { id: 'a', tipo: 'respuesta-checklist', datos: { orden: 1, valor: 'Presión estable a 3 bar durante 5 min' } },
  ]);
  assert.equal(estado.respuestas.get(1), null);
  assert.equal(estado.textos.get(1), 'Presión estable a 3 bar durante 5 min');
  assert.equal(resumirAvance(lista, estado).respondidos, 1);
});

test('una medida sin rango comprobable cuenta como respondida sin veredicto', () => {
  const lista = [item(1, { tipoRespuesta: 'medida', rangoAceptable: 'hasta 18' })];
  const estado = aplicarCapturas(lista, { respuestas: [{ orden: 1, valor: 12 }], hallazgos: [] }, []);
  assert.equal(estado.respuestas.get(1), null);
  assert.equal(resumirAvance(lista, estado).respondidos, 1);
});

test('el avance cuenta respondidos, nombra críticos abiertos y apunta al siguiente pendiente', () => {
  const estado = aplicarCapturas(checklist, { respuestas: [], hallazgos: [] }, [
    { id: 'a', tipo: 'respuesta-checklist', datos: { orden: 1, valor: true } },
    { id: 'c', tipo: 'hallazgo-registrado', datos: { hallazgoId: 'h1', clase: 'no_conformidad', severidad: 'crítica', descripcion: 'Fuga', ordenChecklist: 2 } },
    { id: 'b', tipo: 'respuesta-checklist', datos: { orden: 2, valor: false } },
    { id: 'd', tipo: 'hallazgo-registrado', datos: { hallazgoId: 'h2', clase: 'observacion', severidad: 'menor', descripcion: `${PREFIJO_NO_APLICA}sin acceso`, ordenChecklist: 4 } },
  ]);
  const avance = resumirAvance(checklist, estado);
  assert.equal(avance.respondidos, 2);
  assert.equal(avance.total, 6);
  assert.equal(avance.criticosAbiertos, 1);
  assert.equal(avance.siguiente, 3);
  assert.equal(avance.texto, '2 de 6 respondidos · 1 «No aplica» por decidir · 1 crítico abierto');
});

test('el avance dice cuando no hay críticos abiertos y cuando se terminó', () => {
  const vacio = resumirAvance(checklist, aplicarCapturas(checklist, { respuestas: [], hallazgos: [] }, []));
  assert.equal(vacio.texto, '0 de 6 respondidos · sin críticos abiertos');
  assert.equal(vacio.siguiente, 1);
  const todo = aplicarCapturas(checklist, { respuestas: checklist.map(({ orden }) => ({ orden, valor: true })), hallazgos: [
    { hallazgoId: 'h1', severidad: 'crítica', ordenChecklist: 2, abierto: true },
    { hallazgoId: 'h2', severidad: 'crítica', ordenChecklist: 3, abierto: true },
  ] }, []);
  const final = resumirAvance(checklist, todo);
  assert.equal(final.siguiente, null);
  assert.equal(final.texto, '6 de 6 respondidos · 2 críticos abiertos');
});
