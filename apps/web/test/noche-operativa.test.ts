import { afterEach, describe, expect, test, vi } from 'vitest';
import { nocheActual as nocheDelDominio } from '@compufest/dominio';
import { periodoInicial } from '../src/pantallas/cumplimiento/consulta.js';
import { nocheDe } from '../src/pantallas/trabajos/agrupar.js';
import { atajoDe, nocheActual, rangoDe } from '../src/pantallas/trabajos/vista.js';

// TMP-168: todas las pantallas usan la noche operativa del dominio, también pasada la medianoche.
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

afterEach(() => {
  vi.useRealTimers();
});

describe('noche operativa en las pantallas', () => {
  test.each(HORAS)('a las %s tablero, «Esta noche» y Cumplimiento abren la noche del %s', (reloj, noche) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(reloj));
    expect(nocheDelDominio(new Date())).toBe(noche);
    expect(nocheActual()).toBe(noche);
    expect(rangoDe('noche')).toEqual({ desde: noche, hasta: rangoDe('noche', noche).hasta });
    expect(atajoDe({ desde: '', hasta: '' })).toBe('noche');
    expect(periodoInicial().desde).toBe(noche);
    // Un trabajo que empieza a esa misma hora cae en la noche que muestra la pantalla.
    expect(nocheDe({ inicio: new Date(reloj).toISOString(), fecha: reloj.slice(0, 10) })).toBe(noche);
  });

  test('la noche de la demo manda sobre el reloj en Cumplimiento', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T05:00:00-05:00'));
    expect(periodoInicial('2026-12-08')).toEqual({ desde: '2026-12-08', hasta: '2026-12-10' });
    expect(periodoInicial()).toEqual({ desde: '2026-12-10', hasta: '2026-12-12' });
  });
});
