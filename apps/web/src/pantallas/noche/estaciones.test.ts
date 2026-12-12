import { expect, test } from 'vitest';
import { rotuloDeZona } from './estaciones.js';
import estacionesPublicas from '../../../../../fixtures/publicos/estaciones-linea-1.json' with { type: 'json' };

test('recupera la grafía pública y abrevia los nombres largos conservando el nombre accesible', () => {
  expect(rotuloDeZona({ tipo: 'estacion', nombre: 'Estacion Moran Valverde' })).toEqual({
    corto: 'Morán Valverde', completo: 'Morán Valverde',
  });
  expect(rotuloDeZona({ tipo: 'estacion', nombre: 'Estación Universidad Central' })).toEqual({
    corto: 'U. Central', completo: 'Universidad Central',
  });
});

test('conserva las zonas del catálogo de la noche que no coinciden con estaciones públicas', () => {
  expect(rotuloDeZona({ tipo: 'estacion', nombre: 'Estación Río' })).toEqual({ corto: 'Río', completo: 'Estación Río' });
  expect(rotuloDeZona({ tipo: 'interestacion', nombre: 'Interestación N-R' })).toEqual({ corto: 'N-R', completo: 'Interestación N-R' });
});

test('TMP-144 conserva el prefijo de los nombres descriptivos', () => {
  expect(rotuloDeZona({ tipo: 'estacion', nombre: 'Estación de prueba' }).corto).toBe('Estación de prueba');
  expect(rotuloDeZona({ tipo: 'estacion', nombre: 'ESTACION 12' }).corto).toBe('12');
});

test('P2-4 conserva Patio como parte del nombre', () => {
  const nombre = 'Patio de Pruebas · Datos inventados';
  expect(rotuloDeZona({ tipo: 'patio', nombre })).toEqual({ corto: nombre, completo: nombre });
});

test('P3-4 conserva todas las grafías públicas sin incorporar sus metadatos al cliente', () => {
  for (const { nombre } of estacionesPublicas) {
    const sinTildes = nombre.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
    expect(rotuloDeZona({ tipo: 'estacion', nombre: sinTildes }).completo).toBe(nombre);
  }
});
