import type { ConflictoNoche, ReglaAplicada, TrabajoNoche } from '@compufest/dominio';
import { hora } from './geometria.js';

const reglasPlural = new Intl.PluralRules('es-EC');

export const avisoFiltroPendientes = 'Mientras ves los pendientes, el filtro de confianza está en pausa.';

/** «1 intervención», «12 intervenciones»: el plural sale de las reglas del idioma, nunca de concatenar. */
export function contar(cantidad: number, singular: string, plural: string): string {
  return `${cantidad} ${reglasPlural.select(cantidad) === 'one' ? singular : plural}`;
}

/** Estado de la ficha: sale de la evidencia que decide la tarjeta (decisión y severidad del dominio). */
export function estadoDe(conflicto: ConflictoNoche): { texto: string; icono: 'conflicto' | 'pendiente'; tono: 'bloquea' | 'alerta' | 'pendiente' } {
  if (conflicto.decision === 'indeterminado') return { texto: 'Por confirmar', icono: 'pendiente', tono: 'pendiente' };
  return conflicto.severidad === 'bloquea'
    ? { texto: 'Bloquea la autorización', icono: 'conflicto', tono: 'bloquea' }
    : { texto: 'No bloquea · revisar', icono: 'conflicto', tono: 'alerta' };
}

/** Título llano del conflicto: qué pasa, sin códigos ni jerga de software. */
export function tituloDe(conflicto: ConflictoNoche): string {
  const principal = conflicto.reglas[0];
  if (principal?.tipo === 'traccion-energia') {
    return principal.decision === 'indeterminado' ? 'No consta si hay corte de tracción junto a energía' : 'Corte de tracción y energía en la misma zona';
  }
  if (principal?.tipo === 'invade-apertura') {
    return principal.decision === 'indeterminado' ? 'No consta la hora de fin antes de la apertura' : 'Termina después de la apertura';
  }
  if (principal?.decision === 'indeterminado' || !conflicto.desdeConsta || !conflicto.hastaConsta) {
    return conflicto.zonas.length > 1 ? 'Cruce potencial en zonas contiguas' : 'Cruce potencial en la misma zona';
  }
  return conflicto.zonas.length > 1 ? 'Dos intervenciones en zonas contiguas a la misma hora' : 'Dos intervenciones en la misma zona y hora';
}

export function textoConfianza(conflicto: ConflictoNoche): string {
  const asunto = conflicto.trabajos.length > 1 ? 'del cruce' : 'de la alerta';
  return `Confianza ${asunto} ${conflicto.confianza}`;
}

/** Franja del conflicto; un extremo que sale de la ventana nocturna se marca como supuesto donde se lee. */
export function franjaDe(conflicto: ConflictoNoche): string {
  const desde = `${hora(conflicto.desde)}${conflicto.desdeConsta ? '' : ' (supuesta)'}`;
  const hasta = `${hora(conflicto.hasta)}${conflicto.hastaConsta ? '' : ' (supuesta)'}`;
  return `${desde}–${hasta}`;
}

/**
 * Texto de una regla en el detalle. La plantilla del catálogo afirma hechos («termina a las …»): solo se
 * usa cuando la regla está confirmada; si queda por confirmar, se lee la explicación del motor, que dice qué no consta.
 */
export function textoRegla(regla: ReglaAplicada): string {
  return regla.decision === 'indeterminado' ? regla.explicacion : regla.explicacionCatalogo;
}

export function pendientesDeRegla(regla: ReglaAplicada): string | undefined {
  if (regla.decision !== 'indeterminado' || !regla.pendientes.length) return undefined;
  return `Falta: ${regla.pendientes.join(' · ')}.`;
}

/** Tarjeta mixta: decide una regla confirmada, pero otra del mismo par sigue por confirmar. */
export function reglasPorConfirmar(conflicto: ConflictoNoche): string | undefined {
  if (conflicto.decision === 'indeterminado') return undefined;
  const pendientes = conflicto.reglas.filter((regla) => regla.decision === 'indeterminado').length;
  return pendientes ? `${contar(pendientes, 'regla', 'reglas')} por confirmar` : undefined;
}

/** «Falta un dato:» o «Faltan 2 datos:», según cuántos datos pendientes enumera el detalle. */
export function encabezadoPendientes(cantidad: number): string {
  return cantidad === 1 ? 'Falta un dato:' : `Faltan ${contar(cantidad, 'dato', 'datos')}:`;
}

export function chipTrabajoSinConflictos(trabajo: TrabajoNoche): string {
  return trabajo.conflictosOcultos > 0 ? 'Sin conflictos visibles con este filtro' : 'Sin conflictos en esta noche';
}
