/**
 * Recorrido anterior/siguiente de la ficha dentro del encuadre de la lista de origen (OF-FICHA, TMP-121; FLUJOS-DEX
 * «Página»). Si el trabajo sale de la vista mientras se lee (el registro en vivo lo movió de sección o de filtro), se
 * conserva el encuadre: sus vecinos son los del último lugar que ocupaba, en vez de pasar a recorrer el tablero entero.
 */
export interface Vecinos<T> {
  /** Posición en la vista; -1 si el trabajo no está en ella. */
  indice: number;
  anterior: T | undefined;
  siguiente: T | undefined;
}

export function vecinos<T extends { id: string }>(lista: readonly T[], id: string, ultimoIndice: number | null): Vecinos<T> {
  const indice = lista.findIndex((candidato) => candidato.id === id);
  if (indice >= 0) return { indice, anterior: lista[indice - 1], siguiente: lista[indice + 1] };
  if (ultimoIndice === null) return { indice: -1, anterior: undefined, siguiente: undefined };
  // Fuera de la vista: el que ocupaba su lugar es el siguiente y el de antes, el anterior.
  const lugar = Math.min(Math.max(ultimoIndice, 0), lista.length);
  return { indice: -1, anterior: lista[lugar - 1], siguiente: lista[lugar] };
}
