import { test } from 'vitest';
import assert from 'node:assert/strict';
import { cargarCatalogoReglas, evaluarConflictos, IntervencionSchema } from '../index.js';

const zona = (codigo: string, ordenLineal: number, tipo: 'estacion' | 'interestacion' = 'estacion') => ({ codigo, nombre: codigo, tipo, ordenLineal });
const base = {
  numeroIot: 'IOT-S-BASE', empresa: 'Empresa Energía', tipo: 'mantenimiento' as const, inicio: { fecha: '2026-12-09', hora: '22:00' }, fin: { fecha: '2026-12-09', hora: '23:00' },
  zona: zona('EST-A', 1), descripcion: 'Trabajo sintético',
};
const intervencion = (overrides: Record<string, unknown> = {}) => IntervencionSchema.parse({ ...base, ...overrides });

test('detecta solape en la misma zona', () => assert.equal(evaluarConflictos([intervencion({ numeroIot: 'IOT-1' }), intervencion({ numeroIot: 'IOT-2' })], []).length, 1));
test('ignora trabajos en días distintos', () => assert.equal(evaluarConflictos([intervencion(), intervencion({ inicio: { fecha: '2026-12-10', hora: '22:00' }, fin: { fecha: '2026-12-10', hora: '23:00' } })], []).length, 0));
test('los intervalos que se tocan no se solapan', () => assert.equal(evaluarConflictos([intervencion(), intervencion({ inicio: { fecha: '2026-12-09', hora: '23:00' }, fin: { fecha: '2026-12-09', hora: '23:30' } })], []).length, 0));
test('detecta adyacencia por ordenLineal aunque no haya zona compartida', () => {
  const conflictos = evaluarConflictos([intervencion(), intervencion({ zona: zona('EST-B', 2) })], []);
  assert.equal(conflictos[0]?.tipo, 'proximidad');
  assert.match(conflictos[0]?.explicacion ?? '', /ordenLineal/);
});
test('respeta adyacentes declaradas y no infiere orden cuando hay lista explícita', () => {
  const a = zona('EST-A', 1);
  const b = { ...zona('EST-B', 2), adyacentes: [] };
  const c = { ...zona('EST-C', 3), adyacentes: ['EST-A'] };
  assert.equal(evaluarConflictos([intervencion({ zona: a }), intervencion({ zona: b })], []).length, 0);
  assert.equal(evaluarConflictos([intervencion({ zona: a }), intervencion({ zona: c })], [])[0]?.tipo, 'proximidad');
  assert.equal(evaluarConflictos([intervencion({ zona: a }), intervencion({ zona: zona('EST-D', 3) })], []).length, 0);
});
test('detecta corte de tracción frente a energía en la misma interestación', () => {
  const tramo = zona('INT-A-B', 1, 'interestacion');
  const conflictos = evaluarConflictos([intervencion({ zona: tramo, numeroIot: 'IOT-CORTE', requiereCorteTraccion: true }), intervencion({ zona: tramo, numeroIot: 'IOT-ENERGIA', requiereEnergia: true })], []);
  assert.ok(conflictos.some((conflicto) => conflicto.tipo === 'traccion-energia'));
});
test('no marca tracción y energía cuando no se exigen ambas condiciones', () => {
  const tramo = zona('INT-A-B', 1, 'interestacion');
  const conflictos = evaluarConflictos([intervencion({ zona: tramo, requiereCorteTraccion: true }), intervencion({ zona: tramo, requiereEnergia: false })], []);
  assert.equal(conflictos.some((conflicto) => conflicto.tipo === 'traccion-energia'), false);
});
test('usa las reglas declaradas y no emite reglas excluidas', () => {
  const tramo = zona('INT-A-B', 1, 'interestacion');
  const reglaProximidad = { id: 'R-PROX', tipo: 'proximidad', parametros: {}, texto: 'Proximidad', fuente: 'fixture' };
  const conflictos = evaluarConflictos([intervencion({ zona: tramo, requiereCorteTraccion: true }), intervencion({ zona: tramo, requiereEnergia: true })], [reglaProximidad]);
  assert.deepEqual(conflictos.map((conflicto) => conflicto.tipo), ['proximidad']);
  assert.equal(conflictos[0]?.reglaId, 'R-PROX');
});

test('el catálogo distingue R01 adyacente de R01 en la misma zona', () => {
  const a = intervencion({ via: '1' });
  const adyacente = intervencion({ via: 'ambas', zona: zona('EST-B', 2) });
  const misma = intervencion({ via: '1' });
  assert.deepEqual(
    [adyacente, misma].map((b) => evaluarConflictos([a, b], []).map(({ reglaId, severidad }) => [reglaId, severidad])),
    [[['R01', 'alerta']], [['R01', 'bloquea']]],
  );
});

test('R01 distingue vías disjuntas y vía desconocida', () => {
  const a = intervencion({ via: '1' });
  assert.deepEqual(evaluarConflictos([a, intervencion({ via: '2' })], []), []);
  assert.equal(evaluarConflictos([a, intervencion()], [])[0]?.decision, 'indeterminado');
});

test('R02 conserva la referencia del catálogo y el sentido corte frente a energía', () => {
  const tramo = zona('INT-A-B', 1, 'interestacion');
  const energia = intervencion({ zona: tramo, numeroIot: 'SINT-ENERGIA', via: '1', requiereEnergia: true });
  const corte = intervencion({ zona: tramo, numeroIot: 'SINT-CORTE', via: '1', requiereCorteTraccion: true });
  const resultado = evaluarConflictos([energia, corte], []).find((conflicto) => conflicto.reglaId === 'R02');
  assert.equal(resultado?.severidad, 'bloquea');
  assert.match(resultado?.explicacionCatalogo ?? '', /SINT-CORTE requiere corte.*SINT-ENERGIA requiere energía/);
});

test('un catálogo explícito aplica su versión, ID y parámetros sin recompilar el motor', () => {
  const catalogo = cargarCatalogoReglas({
    version: 2,
    reglas: [{
      id: 'R-SINTETICA',
      tipo: 'solape_zona_tiempo',
      parametros: { comparar_via: false },
      severidad: 'alerta',
      explicacion: '{orden_a} coincide con {orden_b} durante {intervalo}.',
      fuente: { referencia: 'Ejemplo sintético', url: 'https://example.com/' },
      validar_con_el_metro: true,
    }],
  });
  const [resultado] = evaluarConflictos([
    intervencion({ numeroIot: 'SINT-A', via: '1' }),
    intervencion({ numeroIot: 'SINT-B', via: '2' }),
  ], [], catalogo);
  assert.equal(resultado?.reglaId, 'R-SINTETICA');
  assert.equal(resultado?.versionCatalogo, 2);
  assert.equal(resultado?.decision, 'conflicto');
  assert.match(resultado?.explicacionCatalogo ?? '', /SINT-A coincide con SINT-B/);
});
