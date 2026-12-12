import type { BloqueoEntrega, EstadoEntrega } from '@compufest/dominio';
import { CONSECUENCIA_CRITICO } from '../../../../../packages/dominio/src/avisos/index.js';

export { CONSECUENCIA_CRITICO };

// Textos visibles de los bloqueos de la entrega (compuerta, etapa e inspección). FICHA-FIX r2, TMP-96.

export function faltaEvidenciaRegistrada({ codigo, referencia }: BloqueoEntrega, estado: EstadoEntrega) {
  // R07 también se devuelve antes de la primera firma: en ese caso la foto es parte de la entrega pendiente.
  return codigo === 'R07' && (referencia != null || (estado !== 'planificada' && estado !== 'en_curso' && estado !== 'cancelada'));
}

export function bloqueaVerificacion(bloqueo: BloqueoEntrega, estado: EstadoEntrega) {
  return bloqueo.codigo === 'R05' || bloqueo.codigo === 'HALLAZGO_TRAMO' || bloqueo.codigo === 'CONFLICTO_TRAMO'
    || faltaEvidenciaRegistrada(bloqueo, estado);
}

export function etiquetaHallazgo(bloqueo: BloqueoEntrega, numeros: ReadonlyMap<string, number>) {
  const { codigo, referencia } = bloqueo;
  const numero = referencia ? numeros.get(referencia) : undefined;
  const tipo = codigo === 'R05' ? 'Hallazgo crítico' : 'Hallazgo';
  return numero === undefined ? tipo : `${tipo} n.º ${numero}`;
}

/** «el punto 1», «los puntos 1 y 3», «los puntos 1, 2 y 4» (concordancia con el número de puntos). */
export function enumerarPuntos(numeros: readonly string[]) {
  if (numeros.length === 0) return 'los puntos pendientes';
  if (numeros.length === 1) return `el punto ${numeros[0]}`;
  return `los puntos ${numeros.slice(0, -1).join(', ')} y ${numeros.at(-1)}`;
}

export function mensajeBloqueo(bloqueo: BloqueoEntrega, numeros: ReadonlyMap<string, number>) {
  const { codigo, mensaje, referencia } = bloqueo;
  const etiqueta = etiquetaHallazgo(bloqueo, numeros);
  if (codigo === 'R05') return CONSECUENCIA_CRITICO;
  // El dominio enumera los puntos sin concordar («los puntos 1 de tu lista») y no los publica aparte: se leen del
  // mensaje hasta que el contrato BloqueoEntrega traiga la lista (anotado para la titular en el HANDOFF de TMP-96).
  if (codigo === 'CHECKLIST_INCOMPLETA') return `Responde ${enumerarPuntos(mensaje.match(/\d+/g) ?? [])} de tu lista de chequeo.`;
  if (codigo === 'HALLAZGO_TRAMO') return 'Hay un hallazgo abierto en la vía.';
  if (codigo === 'R07' && referencia && mensaje.includes(referencia)) {
    return `Falta la evidencia de cierre del ${etiqueta.toLowerCase()}.`;
  }
  return mensaje;
}

/**
 * Varios críticos dan un solo motivo con la fórmula única y un enlace por hallazgo (FICHA-ADJ r3, P2-4): la frase no
 * se repite ni cambia a plural; el número de cada hallazgo va en su enlace.
 */
export function agruparCriticos(lista: readonly BloqueoEntrega[]): BloqueoEntrega[][] {
  const grupos: BloqueoEntrega[][] = [];
  const criticos = new Map<string, BloqueoEntrega[]>();
  for (const bloqueo of lista) {
    if (bloqueo.codigo !== 'R05') { grupos.push([bloqueo]); continue; }
    const clave = bloqueo.intervencionId ?? '';
    const grupo = criticos.get(clave);
    if (grupo) grupo.push(bloqueo);
    else { const nuevo = [bloqueo]; criticos.set(clave, nuevo); grupos.push(nuevo); }
  }
  return grupos;
}
