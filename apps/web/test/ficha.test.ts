import { describe, expect, it } from 'vitest';
import { accionPrincipal } from '../src/pantallas/trabajos/ficha-accion.js';
import { nombreCorto, zonasCercanas } from '../src/pantallas/trabajos/ficha-linea.js';
import type { TrabajoTablero } from '../src/pantallas/trabajos/modelo.js';

let siguiente = 0;
function trabajo(parcial: Partial<TrabajoTablero> = {}): TrabajoTablero {
  siguiente += 1;
  return {
    id: `t-${siguiente}`, version: 1, referencia: `IOT-S-${String(siguiente).padStart(3, '0')}`, titulo: `Trabajo ${siguiente}`,
    descripcion: null, estado: 'planificada', prioridad: 'media', puntajeRiesgo: null, empresa: 'Empresa Vía', cuadrilla: null,
    sistema: 'Vía', zona: 'Estación A', zonaOrden: 1, via: '1', fecha: '2026-12-10', inicio: '2026-12-11T04:00:00.000Z',
    fin: '2026-12-11T05:00:00.000Z', horaConsta: true, estimadoMin: 60, venceA: null, etiquetas: [], conflictos: [],
    checklistPendiente: null, hallazgosAbiertos: 0, criticosAbiertos: 0, comentarios: 0, actualizadoEn: '2026-12-10T20:00:00.000Z',
    fuente: null, necesitaMiAccion: false, ...parcial,
  };
}

describe('acción principal de la ficha', () => {
  it('el mantenedor empieza o sigue la inspección mientras falten puntos y entrega cuando la lista está completa', () => {
    expect(accionPrincipal(trabajo({ estado: 'planificada', checklistPendiente: 3 }), 'mantenedor'))
      .toEqual({ texto: 'Empezar inspección', detalle: 'Faltan 3 puntos de la lista', destino: 'inspeccion', propia: true });
    expect(accionPrincipal(trabajo({ estado: 'en_curso', checklistPendiente: 1 }), 'mantenedor'))
      .toMatchObject({ texto: 'Seguir inspección', detalle: 'Falta 1 punto de la lista' });
    expect(accionPrincipal(trabajo({ estado: 'en_curso', checklistPendiente: null }), 'mantenedor'))
      .toMatchObject({ texto: 'Seguir inspección', destino: 'inspeccion' });
    expect(accionPrincipal(trabajo({ estado: 'en_curso', checklistPendiente: 0 }), 'mantenedor'))
      .toMatchObject({ texto: 'Entregar', destino: 'entrega', propia: true });
  });

  it('cada etapa de la cadena es del rol que la firma; los demás ven la entrega en tono suave', () => {
    expect(accionPrincipal(trabajo({ estado: 'entregada' }), 'operador')).toMatchObject({ texto: 'Recibir', propia: true });
    expect(accionPrincipal(trabajo({ estado: 'entregada' }), 'mantenedor'))
      .toEqual({ texto: 'Ver la entrega', detalle: 'Le toca al operador', destino: 'entrega', propia: false });
    expect(accionPrincipal(trabajo({ estado: 'recibida' }), 'supervisor')).toMatchObject({ texto: 'Verificar', propia: true });
    expect(accionPrincipal(trabajo({ estado: 'verificada' }), 'supervisor')).toMatchObject({ texto: 'Aprobar', propia: true });
    expect(accionPrincipal(trabajo({ estado: 'verificada', criticosAbiertos: 1 }), 'supervisor'))
      .toMatchObject({ texto: 'Aprobar', detalle: 'Bloqueada: hay un hallazgo crítico abierto' });
    expect(accionPrincipal(trabajo({ estado: 'planificada' }), 'operador')).toMatchObject({ detalle: 'Le toca al mantenedor', propia: false });
    expect(accionPrincipal(trabajo({ estado: 'cancelada' }), 'supervisor')).toMatchObject({ destino: 'actividad', propia: false });
  });
});

describe('minilínea de estaciones', () => {
  it('ordena las zonas de la noche por la línea, centra la del trabajo y marca la del conflicto', () => {
    const propio = trabajo({ id: 'propio', zona: 'Estación Río', zonaOrden: 4, conflictos: [{ codigo: 'R05', regla: 'Tramo', severidad: 'bloquea', con: 'vecino' }] });
    const lista = [
      propio,
      trabajo({ zona: 'Estación Norte', zonaOrden: 1 }),
      trabajo({ id: 'vecino', zona: 'Interestación R-A', zonaOrden: 5 }),
      trabajo({ zona: 'Interestación R-A', zonaOrden: 5 }),
      trabajo({ zona: 'Estación Lago', zonaOrden: 9 }),
      trabajo({ zona: 'Estación Faro', zonaOrden: 11 }),
      trabajo({ zona: 'Sin orden', zonaOrden: null }),
    ];
    expect(zonasCercanas(propio, lista)).toEqual([
      { zona: 'Estación Norte', corto: 'Norte', actual: false, otros: 1, conflicto: false, distancia: 1 },
      { zona: 'Estación Río', corto: 'Río', actual: true, otros: 0, conflicto: false, distancia: 0 },
      { zona: 'Interestación R-A', corto: 'Inter. R-A', actual: false, otros: 2, conflicto: true, distancia: 1 },
      { zona: 'Estación Lago', corto: 'Lago', actual: false, otros: 1, conflicto: false, distancia: 2 },
    ]);
  });

  it('sin orden lineal no inventa una posición', () => {
    const suelto = trabajo({ zonaOrden: null });
    expect(zonasCercanas(suelto, [suelto])).toBeNull();
    expect(nombreCorto('Pozo P-01')).toBe('Pozo P-01');
  });
});

describe('acción principal del supervisor con su lista de chequeo pendiente (FICHA-FIX r2, P3-5)', () => {
  it('en «recibida» lleva primero a la inspección si le falta su propio punto, y a verificar si no', () => {
    const conPunto = accionPrincipal(trabajo({ estado: 'recibida', checklistPendiente: 1 }), 'supervisor');
    expect(conPunto).toMatchObject({ destino: 'inspeccion', propia: true, detalle: 'Falta 1 punto de la lista' });
    expect(accionPrincipal(trabajo({ estado: 'recibida', checklistPendiente: 0 }), 'supervisor'))
      .toMatchObject({ texto: 'Verificar', destino: 'entrega' });
  });
});
