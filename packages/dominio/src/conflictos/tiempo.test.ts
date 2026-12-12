import { describe, expect, test } from 'vitest';
import { inicioNocheUtc, instanteCivil, nocheActual, nocheDeInstante } from './tiempo.js';

// TMP-168: la noche operativa no cambia a medianoche. Ensayos de 05:00 a 06:30 y demo desde las 09:00.
const HORAS: readonly (readonly [string, string])[] = [
  ['2026-12-10T22:00:00-05:00', '2026-12-10'],
  ['2026-12-10T23:30:00-05:00', '2026-12-10'],
  ['2026-12-11T00:30:00-05:00', '2026-12-10'],
  ['2026-12-11T03:00:00-05:00', '2026-12-10'],
  ['2026-12-11T05:00:00-05:00', '2026-12-10'],
  ['2026-12-11T06:00:00-05:00', '2026-12-10'],
  ['2026-12-11T09:00:00-05:00', '2026-12-10'],
  ['2026-12-11T14:00:00-05:00', '2026-12-11'],
];

describe('noche operativa en Guayaquil', () => {
  test.each(HORAS)('a las %s la noche en curso es la del %s', (reloj, noche) => {
    expect(nocheActual(new Date(reloj))).toBe(noche);
  });

  test('cambia al mediodía de Guayaquil, no a medianoche ni a la apertura', () => {
    expect(nocheActual(new Date('2026-12-10T23:59:59-05:00'))).toBe('2026-12-10');
    expect(nocheActual(new Date('2026-12-11T00:00:00-05:00'))).toBe('2026-12-10');
    expect(nocheActual(new Date('2026-12-11T05:30:00-05:00'))).toBe('2026-12-10');
    expect(nocheActual(new Date('2026-12-11T11:59:59-05:00'))).toBe('2026-12-10');
    expect(nocheActual(new Date('2026-12-11T12:00:00-05:00'))).toBe('2026-12-11');
  });

  test('un trabajo a las 02:00 civiles es de la noche anterior, como el reloj a esa hora', () => {
    expect(nocheDeInstante(instanteCivil('2026-12-11', '02:00'))).toBe(nocheActual(new Date('2026-12-11T02:00:00-05:00')));
    expect(nocheDeInstante(instanteCivil('2026-12-10', '23:00'))).toBe('2026-12-10');
  });

  test('el inicio UTC de la noche coincide con el corte del reloj', () => {
    const inicio = Date.parse(inicioNocheUtc('2026-12-10'));
    expect(inicioNocheUtc('2026-12-10')).toBe('2026-12-10T17:00:00.000Z');
    expect(nocheActual(new Date(inicio))).toBe('2026-12-10');
    expect(nocheActual(new Date(inicio - 1))).toBe('2026-12-09');
  });
});
