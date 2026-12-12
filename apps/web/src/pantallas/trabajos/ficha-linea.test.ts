import { expect, test } from 'vitest';
import { zonasCercanas } from './ficha-linea.js';
import type { TrabajoTablero } from './modelo.js';

function trabajo(id: string, zona: string, zonaOrden: number | null, con?: string): TrabajoTablero {
  return {
    id, version: 1, referencia: id, titulo: id, descripcion: null, estado: 'planificada', prioridad: null, puntajeRiesgo: null,
    empresa: 'Empresa sintética', cuadrilla: null, sistema: null, zona, zonaOrden, via: '1', fecha: '2026-12-10',
    inicio: null, fin: null, horaConsta: false, estimadoMin: null, venceA: null, etiquetas: [],
    conflictos: con ? [{ codigo: 'R01', regla: 'Coinciden.', severidad: 'bloquea', con }] : [],
    checklistPendiente: null, hallazgosAbiertos: 0, criticosAbiertos: 0, comentarios: 0,
    actualizadoEn: '2026-12-10T05:00:00.000Z', fuente: null, necesitaMiAccion: false,
  };
}

test('REAL-FIX: la minilínea ubica un punto intermedio de orden decimal entre sus estaciones', () => {
  const intermedio = trabajo('t-intermedio', 'Punto intermedio sintético', 7.5, 't-siguiente');
  const trabajos = [
    trabajo('t-anterior', 'Estación Alfa', 7), intermedio,
    trabajo('t-siguiente', 'Estación Beta', 8, 't-intermedio'), trabajo('t-lejana', 'Estación Gamma', 12),
  ];
  const zonas = zonasCercanas(intermedio, trabajos);
  expect(zonas).not.toBeNull();
  expect(zonas!.map(({ zona }) => zona)).toEqual(['Estación Alfa', 'Punto intermedio sintético', 'Estación Beta', 'Estación Gamma']);
  expect(zonas!.find(({ actual }) => actual)).toMatchObject({ zona: 'Punto intermedio sintético', distancia: 0 });
  expect(zonas!.find(({ zona }) => zona === 'Estación Beta')).toMatchObject({ conflicto: true, distancia: 1 });
  expect(zonasCercanas(trabajo('t-sin', 'Zona sin orden', null), trabajos)).toBeNull();
});
