import { test } from 'vitest';
import assert from 'node:assert/strict';
import { datosProhibidos } from './data-guard.mjs';

test('la guarda rechaza extensiones de datos fuera de fixtures sintéticos', () => {
  assert.deepEqual(datosProhibidos(['datos/turno.xlsx', 'docs/manual.pdf', 'fixtures/sinteticos/demo.csv']), ['datos/turno.xlsx', 'docs/manual.pdf']);
});
