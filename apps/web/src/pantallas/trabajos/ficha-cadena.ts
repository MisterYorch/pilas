import { CONSECUENCIA_CRITICO } from '../entrega/bloqueos.js';
import type { Estado, TrabajoTablero } from './modelo.js';

/**
 * Cadena de entrega de la ficha sobre los rieles de la marca (OF-FICHA, TMP-121; ADR 0010: la firma la ponen la línea
 * y el tren). Seis estaciones con su rótulo debajo; la mascota va en el paso del estado y rueda al cambiar. En reposo
 * antes de empezar, en marcha mientras el trabajo avanza, en alerta con un hallazgo crítico abierto o si se canceló, y
 * celebra al aprobarse. El movimiento lo pone `Rieles` (≤ 400 ms, quieto con movimiento reducido o la pausa global).
 */
export const PASOS_CADENA: readonly Estado[] = ['planificada', 'en_curso', 'entregada', 'recibida', 'verificada', 'aprobada'];

/** Estados de la mascota animada (marca/MascotaAnimada) que usa la cadena. */
export type MascotaCadena = 'reposo' | 'marcha' | 'alerta' | 'celebra';

export interface PasoCadena {
  actual: number;
  mascota: MascotaCadena;
  nota: string | null;
  tono: 'peligro' | 'neutro';
}

export function pasoDeCadena(trabajo: Pick<TrabajoTablero, 'estado' | 'criticosAbiertos' | 'conflictos'>): PasoCadena {
  if (trabajo.estado === 'cancelada') {
    return { actual: 0, mascota: 'alerta', nota: 'Trabajo cancelado: la cadena se detuvo.', tono: 'neutro' };
  }
  const actual = Math.max(PASOS_CADENA.indexOf(trabajo.estado), 0);
  if (trabajo.estado === 'aprobada') return { actual, mascota: 'celebra', nota: null, tono: 'neutro' };
  if (trabajo.criticosAbiertos > 0) {
    // La misma fórmula que la compuerta, la inspección y los avisos (entrega/bloqueos.ts).
    return { actual, mascota: 'alerta', nota: CONSECUENCIA_CRITICO, tono: 'peligro' };
  }
  // Un conflicto que bloquea la autorización también detiene el tren; su regla se lee en la sección Conflictos.
  const bloqueos = trabajo.conflictos.filter(({ severidad }) => severidad === 'bloquea').length;
  if (bloqueos > 0) {
    const nota = bloqueos === 1
      ? 'Un conflicto bloquea la autorización: revísalo en Conflictos.'
      : `${bloqueos} conflictos bloquean la autorización: revísalos en Conflictos.`;
    return { actual, mascota: 'alerta', nota, tono: 'peligro' };
  }
  return { actual, mascota: trabajo.estado === 'planificada' ? 'reposo' : 'marcha', nota: null, tono: 'neutro' };
}
