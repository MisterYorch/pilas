import { expect, test } from 'vitest';
import { puntuarIntervencion } from './index.js';

test('los cinco factores al tope dan puntaje y cobertura completos', () => {
  expect(puntuarIntervencion({
    riesgoPlan: 'alto',
    fallasRecientes: 9,
    minutosAtraso: 60,
    vueltasCanceladas: 1,
    tocaSistemaEmergencia: true,
  })).toEqual({
    puntaje: 100,
    cobertura: 100,
    factoresUsados: ['plan', 'fallas', 'atraso', 'vueltas', 'emergencia'],
    factoresSinDato: [],
  });
});

test('un plan alto como única fuente da 100 con 35 % de cobertura', () => {
  expect(puntuarIntervencion({ riesgoPlan: 'alto' })).toEqual({
    puntaje: 100,
    cobertura: 35,
    factoresUsados: ['plan'],
    factoresSinDato: ['fallas', 'atraso', 'vueltas', 'emergencia'],
  });
});

test('cero y false explícitos elevan la cobertura, mientras que null e inválidos son ausencias', () => {
  expect(puntuarIntervencion({
    riesgoPlan: 'bajo',
    fallasRecientes: 0,
    minutosAtraso: null,
    vueltasCanceladas: -1,
    tocaSistemaEmergencia: false,
  })).toEqual({
    puntaje: 0,
    cobertura: 70,
    factoresUsados: ['plan', 'fallas', 'emergencia'],
    factoresSinDato: ['atraso', 'vueltas'],
  });
  expect(puntuarIntervencion({ fallasRecientes: Infinity })).toMatchObject({
    puntaje: null,
    cobertura: 0,
    factoresUsados: [],
  });
});

test('usa pesos relativos y topes configurados, y omite pesos desactivados', () => {
  const pesos = { plan: 1, fallas: 3, atraso: 0, vueltas: 1, emergencia: 0 };
  expect(puntuarIntervencion({ riesgoPlan: 'alto', fallasRecientes: 2, minutosAtraso: 60 }, {
    pesos,
    topes: { fallas: 8, atrasoMin: 60, vueltas: 2 },
  })).toEqual({
    puntaje: 43.75,
    cobertura: 80,
    factoresUsados: ['plan', 'fallas'],
    factoresSinDato: ['vueltas'],
  });
  expect(puntuarIntervencion({ riesgoPlan: 'alto' }, {
    pesos: { plan: 0, fallas: 0, atraso: 0, vueltas: 0, emergencia: 0 },
    topes: { fallas: 5, atrasoMin: 60, vueltas: 1 },
  })).toEqual({ puntaje: null, cobertura: 0, factoresUsados: [], factoresSinDato: [] });
});
