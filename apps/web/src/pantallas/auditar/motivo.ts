import type { EvaluacionRiesgo, EvidenciaRiesgo } from '../../../../../packages/dominio/src/riesgo/contrato.js';
import { normalizarFactorRiesgo, type ConfigRiesgo } from '../../../../../packages/dominio/src/riesgo/index.js';
import type { MarcaEmpate } from './empate.js';

const lista = new Intl.ListFormat('es-EC');
const numero = new Intl.NumberFormat('es-EC', { maximumFractionDigits: 2 });

function motivoFactor({ factor, valor }: EvidenciaRiesgo): string {
  switch (factor) {
    case 'plan':
      return `el plan indica riesgo ${valor}`;
    case 'fallas':
      return `hubo ${valor === 1 ? '1 falla reciente' : `${valor} fallas recientes`} en su zona y sistema`;
    case 'atraso':
      return valor === 1 ? 'se registró 1 minuto de atraso en su zona y sistema' : `se registraron ${numero.format(Number(valor))} minutos de atraso en su zona y sistema`;
    case 'vueltas':
      return valor === 1 ? 'se canceló 1 vuelta en su zona y sistema' : `se cancelaron ${valor} vueltas en su zona y sistema`;
    case 'emergencia':
      return 'el trabajo afecta a un sistema de emergencia';
  }
}

function desempate(marca: Extract<MarcaEmpate, { empatada: true }>) {
  const otros = marca.tamano - 1;
  const quienes = otros === 1 ? 'otro trabajo y entre los dos' : `otros ${otros} trabajos y entre ellos`;
  const regla = marca.criterio === 'hora de inicio' ? 'el que empieza primero' : 'el que tiene más datos y, si no, el que empieza primero';
  return `empata en puntaje con ${quienes} va antes ${regla}`;
}

/**
 * Una frase por tarjeta (CUMPLIMIENTO-CLARO r3, P1-1): primero por qué el trabajo está arriba (los dos mayores aportes
 * del motor) y, solo si empata, cómo se ordena dentro del empate. Si el plan tiene dato y no suma, se dice, para que
 * «5 fallas» debajo de un «riesgo medio» se entienda.
 */
export function explicarPrioridad(
  evaluacion: EvaluacionRiesgo, config: ConfigRiesgo, posicion: number, marca: MarcaEmpate, hayPuntajes: boolean,
) {
  const puesto = posicion === 1 ? 'Va primero' : `Va en el puesto ${posicion}`;
  const { factores, factoresUsados, factoresSinDato, puntaje, horaInicio } = evaluacion;
  if (puntaje === null) {
    if (!horaInicio) return { motivo: `${puesto} porque no tiene puntaje ni hora de inicio.`, factores: [] };
    const razon = factoresSinDato.length ? 'le faltan datos para calcular su puntaje' : 'el cálculo del puntaje está desactivado';
    return {
      motivo: hayPuntajes
        ? `${puesto} porque ${razon}; esos trabajos van al final, por hora de inicio.`
        : `${puesto} según la hora de inicio, porque ${razon}.`,
      factores: [],
    };
  }

  const aportes = factores.filter(({ factor }) => factoresUsados.includes(factor))
    .map((evidencia) => ({
      evidencia,
      aporte: (normalizarFactorRiesgo(evidencia.factor, evidencia.valor, config) ?? 0) * config.pesos[evidencia.factor],
    }))
    .sort((a, b) => b.aporte - a.aporte);
  const principales = aportes.filter(({ aporte }) => aporte > 0).slice(0, 2).map(({ evidencia }) => evidencia);
  const planSinAporte = aportes.find(({ evidencia, aporte }) => evidencia.factor === 'plan' && aporte === 0)?.evidencia;
  const motivoPrincipal = principales.length === 0
    ? 'los datos disponibles le dan un puntaje de 0'
    : lista.format(principales.map(motivoFactor));
  // r4 P1-1: la aclaración del plan va en las dos ramas, también con puntaje 0 (IOT-DEMO-CORTE de la demo).
  const porque = motivoPrincipal + (planSinAporte ? `, aunque ${motivoFactor(planSinAporte)}` : '');
  const motivo = marca.empatada ? `${puesto} porque ${porque}; ${desempate(marca)}.` : `${puesto} porque ${porque}.`;
  return { motivo, factores: principales.length ? principales : aportes.map(({ evidencia }) => evidencia) };
}
