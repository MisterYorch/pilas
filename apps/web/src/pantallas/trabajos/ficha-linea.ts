import type { TrabajoTablero } from './modelo.js';

export interface ZonaEnLinea {
  zona: string;
  /** Nombre corto para la minilínea; el completo va en `zona`. */
  corto: string;
  actual: boolean;
  /** Otros trabajos de la noche en la misma zona (sin contar este). */
  otros: number;
  /** Alguno de esos trabajos, o uno de esta zona, tiene un conflicto declarado con este trabajo. */
  conflicto: boolean;
  /** Distancia en zonas al trabajo de la ficha: la minilínea esconde las lejanas cuando no caben. */
  distancia: number;
}

export function nombreCorto(zona: string): string {
  const nombre = zona.trim();
  return nombre.replace(/^(Estaci[oó]n|Interestaci[oó]n)\s+(?=\S)/iu, (prefijo, tipo: string) => {
    if (!/^[\p{Lu}\d]/u.test(nombre.slice(prefijo.length))) return prefijo;
    return tipo.toLowerCase().startsWith('inter') ? 'Inter. ' : '';
  });
}

/**
 * Minilínea de estaciones de la ficha (FICHA-MOVIL, TMP-96): las zonas con trabajo de la noche en el orden de la
 * línea, centradas en la de este trabajo. Sale del tablero ya leído, así que funciona sin red con la copia guardada.
 * Sin orden lineal no se inventa una posición: devuelve `null` y la ficha dice que no consta.
 */
export function zonasCercanas(trabajo: TrabajoTablero, trabajos: readonly TrabajoTablero[], alcance = 2): ZonaEnLinea[] | null {
  if (trabajo.zonaOrden === null) return null;
  const conConflicto = new Set(trabajo.conflictos.map(({ con }) => con));
  const zonas = new Map<string, { orden: number; otros: number; conflicto: boolean }>();
  for (const otro of trabajos) {
    if (otro.zonaOrden === null) continue;
    const zona = zonas.get(otro.zona) ?? { orden: otro.zonaOrden, otros: 0, conflicto: false };
    if (otro.id !== trabajo.id) zona.otros += 1;
    if (conConflicto.has(otro.id) || otro.conflictos.some(({ con }) => con === trabajo.id)) zona.conflicto = true;
    zonas.set(otro.zona, zona);
  }
  if (!zonas.has(trabajo.zona)) zonas.set(trabajo.zona, { orden: trabajo.zonaOrden, otros: 0, conflicto: false });
  const ordenadas = [...zonas].sort(([a, x], [b, y]) => x.orden - y.orden || a.localeCompare(b, 'es'));
  const indice = ordenadas.findIndex(([zona]) => zona === trabajo.zona);
  return ordenadas
    .slice(Math.max(0, indice - alcance), indice + alcance + 1)
    .map(([zona, datos]) => {
      const distancia = Math.abs(ordenadas.findIndex(([otra]) => otra === zona) - indice);
      return { zona, corto: nombreCorto(zona), actual: zona === trabajo.zona, otros: datos.otros, conflicto: datos.conflicto, distancia };
    });
}
