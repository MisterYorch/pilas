import type { LimitesDelPlan, Severidad, Veredicto } from './dominio.js';

const horaDispositivo = new Intl.DateTimeFormat('es-EC', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const horaCorta = new Intl.DateTimeFormat('es-EC', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const formatoHora = (iso: string) => horaDispositivo.format(new Date(iso));
export const formatoHoraCorta = (iso: string) => horaCorta.format(new Date(iso));
export const codigoEvento = (id: string) => `evt-${id.slice(0, 8)}`;

export const TEXTO_VEREDICTO: Record<Veredicto, string> = { cumple: 'Cumple', no_cumple: 'No cumple', no_aplica: 'No aplica' };
export const TEXTO_SEVERIDAD: Record<Severidad, string> = { menor: 'Menor', mayor: 'Mayor', crítica: 'Crítica' };

export const textoHallazgo = (severidad: unknown) =>
  severidad === 'crítica' ? 'Hallazgo crítico' : severidad === 'mayor' ? 'Hallazgo mayor' : 'Hallazgo menor';

// Con la precisión con que se escribió: un límite de 30,0004 no se lee «30», porque el juicio usa el límite exacto (P1-4 de TMP-166).
export const formatoMedida = (valor: number) => {
  const decimales = /e/i.test(String(valor)) ? 20 : (String(valor).split('.')[1] ?? '').length;
  return new Intl.NumberFormat('es-EC', { maximumFractionDigits: Math.min(decimales, 20) }).format(valor);
};

// Un límite del plan con coma decimal y todos sus dígitos: «30.000400» se lee «30,000400» (P1-1 de r2, TMP-166).
export const textoDelLimite = (limite: string) => limite.replace('.', ',');

// Qué se espera de un punto con rango del plan: «entre 30,0004 y 50,0004 cm», con las cadenas de `limitesDe`, que salen
// de la misma expresión con la que `rangoDe` da los números que juzga `evaluarMedida`.
export const textoDelRango = (limites: LimitesDelPlan, unidad?: string | null) =>
  `entre ${textoDelLimite(limites.min)} y ${textoDelLimite(limites.max)}${unidad ? ` ${unidad}` : ''}`;
