import type { EvaluacionRiesgo } from '../../../../../packages/dominio/src/riesgo/contrato.js';

export const puntajeEntero = new Intl.NumberFormat('es-EC', { maximumFractionDigits: 0 });

export type MarcaEmpate =
  | { empatada: false; cabecera?: undefined }
  | { empatada: true; criterio: 'hora de inicio' | 'cobertura y hora de inicio'; tamano: number; cabecera?: string };

/**
 * Empates de puntaje (TMP-104, P2-13). La API ya entrega la lista ordenada por puntaje, así que las cifras iguales son
 * consecutivas. En un grupo de dos o más con la misma cifra, una línea encima del grupo explica el desempate real de la
 * API (`apps/api/src/rutas/riesgo.ts`): cobertura y después hora de inicio. Cada fila conserva su cifra y su frase dice
 * primero su motivo y después el desempate (CUMPLIMIENTO-CLARO r3, P1-1). Las filas sin puntaje no forman empate.
 */
export function marcarEmpates(filas: readonly Pick<EvaluacionRiesgo, 'puntaje' | 'cobertura'>[]): MarcaEmpate[] {
  const marcas: MarcaEmpate[] = filas.map(() => ({ empatada: false }));
  let inicio = 0;
  while (inicio < filas.length) {
    const { puntaje, cobertura } = filas[inicio]!;
    let fin = inicio + 1;
    while (fin < filas.length && filas[fin]!.puntaje === puntaje) fin += 1;
    if (puntaje !== null && fin - inicio >= 2) {
      const grupo = filas.slice(inicio, fin);
      const mismaCobertura = grupo.every((fila) => fila.cobertura === cobertura);
      const criterio = mismaCobertura ? 'hora de inicio' : 'cobertura y hora de inicio';
      const tamano = fin - inicio;
      for (let indice = inicio; indice < fin; indice += 1) marcas[indice] = { empatada: true, criterio, tamano };
      const orden = mismaCobertura ? 'hora de inicio' : 'cobertura y después por hora de inicio';
      marcas[inicio] = {
        empatada: true, criterio, tamano,
        cabecera: `Empate en ${puntajeEntero.format(puntaje)} (${tamano} intervenciones). Se ordena por ${orden}.`,
      };
    }
    inicio = fin;
  }
  return marcas;
}
