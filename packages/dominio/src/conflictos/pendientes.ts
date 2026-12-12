import type { IntervaloResuelto } from './tiempo.js';

export function horasPendientesDe(orden: string, { inicioConsta, finConsta }: Pick<IntervaloResuelto, 'inicioConsta' | 'finConsta'>): string[] {
  return [
    ...(inicioConsta ? [] : [`la hora de inicio de ${orden}`]),
    ...(finConsta ? [] : [`la hora de fin de ${orden}`]),
  ];
}

export function viaPendienteDe(orden: string): string {
  return `la vía de ${orden}`;
}
