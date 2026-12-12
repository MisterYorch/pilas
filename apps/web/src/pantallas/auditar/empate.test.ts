import { expect, test } from 'vitest';
import type { EvaluacionRiesgo } from '../../../../../packages/dominio/src/riesgo/contrato.js';
import { CONFIG_INICIAL, type FactorRiesgo } from '../../../../../packages/dominio/src/riesgo/index.js';
import { marcarEmpates } from './empate.js';
import { explicarPrioridad } from './motivo.js';

test('un grupo de cifras iguales con la misma cobertura oculta la cifra y explica que manda la hora de inicio', () => {
  // Caso de la noche sintética del 10-dic: 5 filas con 100 y 7 con 50, todas con cobertura 35 (TMP-104, P2-13).
  const filas = [...Array.from({ length: 5 }, () => ({ puntaje: 100, cobertura: 35 })), ...Array.from({ length: 7 }, () => ({ puntaje: 50, cobertura: 35 }))];
  const marcas = marcarEmpates(filas);
  expect(marcas.every(({ empatada }) => empatada)).toBe(true);
  expect(marcas.map(({ cabecera }) => cabecera).filter(Boolean)).toEqual([
    'Empate en 100 (5 intervenciones). Se ordena por hora de inicio.',
    'Empate en 50 (7 intervenciones). Se ordena por hora de inicio.',
  ]);
  expect(marcas[0]!.cabecera).toBeDefined();
  expect(marcas[5]!.cabecera).toBeDefined();
});

test('con el mismo puntaje y distinta cobertura, nombra los dos criterios de desempate de la API', () => {
  expect(marcarEmpates([{ puntaje: 72.5, cobertura: 60 }, { puntaje: 72.5, cobertura: 35 }, { puntaje: null, cobertura: 0 }]))
    .toEqual([
      { empatada: true, criterio: 'cobertura y hora de inicio', tamano: 2, cabecera: 'Empate en 73 (2 intervenciones). Se ordena por cobertura y después por hora de inicio.' },
      { empatada: true, criterio: 'cobertura y hora de inicio', tamano: 2 },
      { empatada: false },
    ]);
});

test('una cifra única o las filas sin puntaje no forman empate', () => {
  expect(marcarEmpates([{ puntaje: 100, cobertura: 35 }, { puntaje: 60, cobertura: 35 }, { puntaje: null, cobertura: 0 }, { puntaje: null, cobertura: 0 }]))
    .toEqual([{ empatada: false }, { empatada: false }, { empatada: false }, { empatada: false }]);
  expect(marcarEmpates([])).toEqual([]);
});

function evaluacion(id: string, plan: 'alto' | 'medio' | 'bajo' | null, fallas: number | null, cobertura: number, puntaje: number | null): EvaluacionRiesgo {
  const usados: FactorRiesgo[] = [];
  if (plan !== null) usados.push('plan');
  if (fallas !== null) usados.push('fallas');
  return {
    id, descripcion: id, orden: null, iot: null, empresa: 'Empresa sintética', zona: 'Z-1', sistema: 'bombeo',
    fechaInicio: '2031-01-09', horaInicio: '23:00', confianza: null, puntaje, cobertura,
    factoresUsados: usados, factoresSinDato: (['plan', 'fallas', 'atraso', 'vueltas', 'emergencia'] as const).filter((f) => !usados.includes(f)),
    factores: [
      { factor: 'plan', valor: plan, fuente: null }, { factor: 'fallas', valor: fallas, fuente: null },
      { factor: 'atraso', valor: null, fuente: null }, { factor: 'vueltas', valor: null, fuente: null },
      { factor: 'emergencia', valor: null, fuente: null },
    ],
  };
}

function frases(filas: EvaluacionRiesgo[]) {
  const marcas = marcarEmpates(filas);
  return filas.map((fila, indice) => explicarPrioridad(fila, CONFIG_INICIAL, indice + 1, marcas[indice]!, true).motivo);
}

test('en un empate la frase dice primero el motivo y después el desempate (CUMPLIMIENTO-CLARO r3, P1-1)', () => {
  // Noche de la demo: uno en riesgo alto y el resto en riesgo medio con la misma cobertura.
  const filas = [evaluacion('a', 'alto', null, 35, 100), ...['b', 'c', 'd'].map((id) => evaluacion(id, 'medio', null, 35, 50))];
  expect(frases(filas)).toEqual([
    'Va primero porque el plan indica riesgo alto.',
    'Va en el puesto 2 porque el plan indica riesgo medio; empata en puntaje con otros 2 trabajos y entre ellos va antes el que empieza primero.',
    'Va en el puesto 3 porque el plan indica riesgo medio; empata en puntaje con otros 2 trabajos y entre ellos va antes el que empieza primero.',
    'Va en el puesto 4 porque el plan indica riesgo medio; empata en puntaje con otros 2 trabajos y entre ellos va antes el que empieza primero.',
  ]);
  expect(frases(filas).some((frase) => /^Va (primero|en el puesto \d+) por hora de inicio/.test(frase))).toBe(false);
});

test('si los empatados tienen distinta cobertura, el desempate nombra los datos antes que la hora', () => {
  expect(frases([evaluacion('a', 'medio', 0, 60, 50), evaluacion('b', 'medio', null, 35, 50)])).toEqual([
    'Va primero porque el plan indica riesgo medio; empata en puntaje con otro trabajo y entre los dos va antes el que tiene más datos y, si no, el que empieza primero.',
    'Va en el puesto 2 porque el plan indica riesgo medio; empata en puntaje con otro trabajo y entre los dos va antes el que tiene más datos y, si no, el que empieza primero.',
  ]);
});

test('si el plan tiene dato y no suma, la frase lo dice; sin puntaje, dice que faltan datos', () => {
  const filas = [evaluacion('a', 'medio', null, 35, 50), evaluacion('b', 'bajo', 5, 60, 41.67), evaluacion('c', null, null, 0, null)];
  expect(frases(filas)).toEqual([
    'Va primero porque el plan indica riesgo medio.',
    'Va en el puesto 2 porque hubo 5 fallas recientes en su zona y sistema, aunque el plan indica riesgo bajo.',
    'Va en el puesto 3 porque le faltan datos para calcular su puntaje; esos trabajos van al final, por hora de inicio.',
  ]);
});

test('con el plan bajo como único dato y puntaje 0, la frase no pierde el plan (CUMPLIMIENTO-CLARO r4, P1-1)', () => {
  // Tarjeta IOT-DEMO-CORTE de la demo sintética: solo el plan, cobertura 35 y 0 de 100.
  const filas = [evaluacion('alto', 'alto', null, 35, 100), evaluacion('bajo-solo', 'bajo', null, 35, 0)];
  expect(frases(filas)).toEqual([
    'Va primero porque el plan indica riesgo alto.',
    'Va en el puesto 2 porque los datos disponibles le dan un puntaje de 0, aunque el plan indica riesgo bajo.',
  ]);
  // En empate a 0, la aclaración va antes del desempate.
  expect(frases([evaluacion('bajo-1', 'bajo', null, 35, 0), evaluacion('bajo-2', 'bajo', null, 35, 0)])[1]).toBe(
    'Va en el puesto 2 porque los datos disponibles le dan un puntaje de 0, aunque el plan indica riesgo bajo; '
    + 'empata en puntaje con otro trabajo y entre los dos va antes el que empieza primero.',
  );
});
