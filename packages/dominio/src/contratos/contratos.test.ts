import { test } from 'vitest';
import assert from 'node:assert/strict';
import { ActividadSchema, IntervencionSchema, ItemChecklistSchema, ZonaSchema } from './index.js';

const zona = (codigo: string, ordenLineal: number, tipo: 'estacion' | 'interestacion' = 'estacion') => ({ codigo, nombre: codigo, tipo, ordenLineal });
const base = {
  numeroIot: 'IOT-S-BASE', empresa: 'Empresa Energía', tipo: 'mantenimiento' as const, inicio: { fecha: '2026-12-09', hora: '22:00' }, fin: { fecha: '2026-12-09', hora: '23:00' },
  zona: zona('EST-A', 1), descripcion: 'Trabajo sintético',
};
test('Intervencion rechaza campos extra y exige numeroOrden o numeroIot', () => {
  assert.equal(IntervencionSchema.safeParse({ ...base, id: 'id-fuera-del-contrato' }).success, false);
  assert.equal(IntervencionSchema.safeParse({ ...base, numeroIot: undefined, numeroOrden: undefined }).success, false);
});
test('valida fechas reales, orden temporal y fin opcional', () => {
  assert.equal(IntervencionSchema.safeParse({ ...base, inicio: { fecha: '2026-02-30', hora: '22:00' } }).success, false);
  assert.equal(IntervencionSchema.safeParse({ ...base, fin: { hora: '21:00' } }).success, false);
  assert.equal(IntervencionSchema.safeParse({ ...base, fin: undefined }).success, true);
});
test('Zona, Actividad e ItemChecklist rechazan campos fuera de la plantilla', () => {
  assert.equal(ZonaSchema.safeParse({ codigo: 'EST-A', nombre: 'Estación A', tipo: 'estacion', ordenLineal: 1, via: 1 }).success, false);
  assert.equal(ActividadSchema.safeParse({ codigo: 'ACT-1', empresa: 'Empresa A', sistema: 'Sistema A', descripcion: 'Demo', periodicidad: { dias: 7 } }).success, false);
  assert.equal(ItemChecklistSchema.safeParse({ codigoActividad: 'ACT-1', orden: 1, item: 'Verificar', tipoRespuesta: 'si_no', critico: false, extra: true }).success, false);
});
