export type NivelRiesgo = 'bajo' | 'medio' | 'alto';
export type FactorRiesgo = 'plan' | 'fallas' | 'atraso' | 'vueltas' | 'emergencia';

export interface EntradaRiesgo {
  riesgoPlan?: NivelRiesgo | null;
  fallasRecientes?: number | null;
  minutosAtraso?: number | null;
  vueltasCanceladas?: number | null;
  tocaSistemaEmergencia?: boolean | null;
}

export interface ConfigRiesgo {
  pesos: Record<FactorRiesgo, number>;
  topes: { fallas: number; atrasoMin: number; vueltas: number };
}

export interface ResultadoRiesgo {
  puntaje: number | null;
  cobertura: number;
  factoresUsados: FactorRiesgo[];
  factoresSinDato: FactorRiesgo[];
}

export interface Riesgo {
  puntuar(entrada: EntradaRiesgo, config?: ConfigRiesgo): ResultadoRiesgo;
}

export const FACTORES_RIESGO = ['plan', 'fallas', 'atraso', 'vueltas', 'emergencia'] as const;

export const CONFIG_INICIAL: ConfigRiesgo = {
  pesos: { plan: 0.35, fallas: 0.25, atraso: 0.15, vueltas: 0.15, emergencia: 0.10 },
  topes: { fallas: 5, atrasoMin: 60, vueltas: 1 },
};

const niveles: Record<NivelRiesgo, number> = { bajo: 0, medio: 0.5, alto: 1 };

function normalizar(valor: number | null | undefined, tope: number): number | undefined {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0) return;
  if (!Number.isFinite(tope) || tope <= 0) return;
  return Math.min(valor / tope, 1);
}

export function normalizarFactorRiesgo(
  factor: FactorRiesgo,
  valor: NivelRiesgo | number | boolean | null | undefined,
  { topes }: ConfigRiesgo,
): number | undefined {
  switch (factor) {
    case 'plan':
      return valor === 'bajo' || valor === 'medio' || valor === 'alto' ? niveles[valor] : undefined;
    case 'emergencia':
      return typeof valor === 'boolean' ? Number(valor) : undefined;
    default:
      return normalizar(typeof valor === 'number' ? valor : undefined, topes[factor === 'atraso' ? 'atrasoMin' : factor]);
  }
}

function porcentaje(proporcion: number) {
  return Math.round(proporcion * 10_000) / 100;
}

export function puntuarIntervencion(entrada: EntradaRiesgo, config: ConfigRiesgo = CONFIG_INICIAL): ResultadoRiesgo {
  const valores = {
    plan: normalizarFactorRiesgo('plan', entrada.riesgoPlan, config),
    fallas: normalizarFactorRiesgo('fallas', entrada.fallasRecientes, config),
    atraso: normalizarFactorRiesgo('atraso', entrada.minutosAtraso, config),
    vueltas: normalizarFactorRiesgo('vueltas', entrada.vueltasCanceladas, config),
    emergencia: normalizarFactorRiesgo('emergencia', entrada.tocaSistemaEmergencia, config),
  } satisfies Record<FactorRiesgo, number | undefined>;

  const activos = FACTORES_RIESGO.filter((factor) => Number.isFinite(config.pesos[factor]) && config.pesos[factor] > 0);
  const factoresUsados = activos.filter((factor) => valores[factor] !== undefined);
  const factoresSinDato = activos.filter((factor) => valores[factor] === undefined);
  const pesoMaximo = Math.max(...activos.map((factor) => config.pesos[factor]));
  const pesoMaximoUsado = Math.max(...factoresUsados.map((factor) => config.pesos[factor]));
  let pesoDisponible = 0;
  let pesoDisponibleParaPuntaje = 0;
  let totalPesos = 0;
  let suma = 0;
  for (const factor of activos) {
    const peso = config.pesos[factor];
    totalPesos += peso / pesoMaximo;
    const valor = valores[factor];
    if (valor === undefined) continue;
    pesoDisponible += peso / pesoMaximo;
    pesoDisponibleParaPuntaje += peso / pesoMaximoUsado;
    suma += peso / pesoMaximoUsado * valor;
  }

  return {
    puntaje: pesoDisponibleParaPuntaje === 0 ? null : porcentaje(suma / pesoDisponibleParaPuntaje),
    cobertura: totalPesos === 0 ? 0 : porcentaje(pesoDisponible / totalPesos),
    factoresUsados,
    factoresSinDato,
  };
}
