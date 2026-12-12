import { expect, test } from 'vitest';
import { type ItemChecklist } from './campo.js';
import { evaluarMedida, limitesDe, rangoDe } from './dominio.js';
import { formatoMedida, textoDelLimite, textoDelRango } from './texto.js';

// Punto de medida sintético con los límites del plan escritos a mano (P1-4 de r1 y P1-1 de r2, TMP-166).
const punto = (rangoAceptable: string) =>
  ({ orden: 1, item: 'Nivel del agua en el pozo', tipoRespuesta: 'medida', rangoAceptable, unidad: 'cm' }) as unknown as ItemChecklist;

const texto = (item: ItemChecklist) => textoDelRango(limitesDe(item)!, item.unidad);

test('el texto del rango conserva los cuatro decimales que juzga el plan', () => {
  const item = punto('30,0004-50,0004');
  expect(texto(item)).toBe('entre 30,0004 y 50,0004 cm');
  // En el borde: 30 queda fuera y el texto no dice «entre 30»; 30,0004 y 50,0004 quedan dentro.
  expect(evaluarMedida(item, 30)).toBe('no_cumple');
  expect(evaluarMedida(item, 30.0004)).toBe('cumple');
  expect(evaluarMedida(item, 50.0004)).toBe('cumple');
  expect(evaluarMedida(item, 50.0005)).toBe('no_cumple');
  expect(formatoMedida(30.0003)).toBe('30,0003');
});

test('con seis decimales el texto conserva los ceros de precisión del plan', () => {
  const item = punto('30,000400-50,000400');
  expect(texto(item)).toBe('entre 30,000400 y 50,000400 cm');
  expect(rangoDe(item)).toEqual({ min: 30.0004, max: 50.0004 });
  expect(evaluarMedida(item, 30)).toBe('no_cumple');
  expect(evaluarMedida(item, 30.0004)).toBe('cumple');
  // Con punto decimal en el plan, el texto lleva coma y los mismos dígitos.
  expect(texto(punto('30.000400 a 50.000400'))).toBe('entre 30,000400 y 50,000400 cm');
});

test('con veintidós decimales el valor 0 queda fuera y el texto no dice «entre 0 y 0»', () => {
  const item = punto('0,0000000000000000000004-0,0000000000000000000008');
  expect(texto(item)).toBe('entre 0,0000000000000000000004 y 0,0000000000000000000008 cm');
  expect(texto(item)).not.toMatch(/entre 0 y 0\b/);
  expect(evaluarMedida(item, 0)).toBe('no_cumple');
  expect(evaluarMedida(item, 0.0000000000000000000006)).toBe('cumple');
  expect(evaluarMedida(item, 0.0000000000000000000009)).toBe('no_cumple');
});

test('sin rango comprobable no hay límites, igual que sin números', () => {
  for (const rango of ['hasta 18', '50-30', '']) {
    expect(limitesDe(punto(rango))).toBeNull();
    expect(rangoDe(punto(rango))).toBeNull();
  }
});

test('los rangos habituales se leen igual que antes', () => {
  expect(texto(punto('30-50'))).toBe('entre 30 y 50 cm');
  expect(textoDelRango(limitesDe(punto('2,5 a 3,5'))!, 'bar')).toBe('entre 2,5 y 3,5 bar');
  expect(textoDelRango({ min: '0.1', max: '0.2' }, null)).toBe('entre 0,1 y 0,2');
  expect(texto(punto('-5 – 5'))).toBe('entre -5 y 5 cm');
  expect(textoDelLimite('1234,5')).toBe('1234,5');
  expect(formatoMedida(42)).toBe('42');
  expect(formatoMedida(1234.5)).toBe('1.234,5');
});
