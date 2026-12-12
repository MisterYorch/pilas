import { z } from 'zod';
import { ItemChecklistSchema, type Actividad, type Hallazgo, type ItemChecklist } from '../contratos/index.js';

export const VEREDICTOS = ['cumple', 'no_cumple', 'no_aplica'] as const;
export const SEVERIDADES = ['menor', 'mayor', 'crítica'] as const;
// Límites de evidencia de api-v2 (PUT de evidencias): JPEG de hasta 2 MiB y 1 600 px por lado.
export const EVIDENCIA_BYTES_MAXIMOS = 2 * 1024 * 1024;
export const EVIDENCIA_LADO_MAXIMO = 1600;
export type Veredicto = typeof VEREDICTOS[number];
export type Severidad = Hallazgo['severidad'];
export type ClaseHallazgo = 'observacion' | 'no_conformidad';

export interface EstadoInspeccion {
  intervencionId: string;
  checklist: readonly ItemChecklist[];
  hallazgos: readonly Hallazgo[];
}

export interface Inspeccion {
  consultar(intervencionId: string): Promise<EstadoInspeccion | null>;
}

export class ChecklistInvalidaError extends Error {
  constructor(readonly codigo: 'ORDEN_REPETIDO' | 'ITEM_INVALIDO', mensaje: string) {
    super(mensaje);
    this.name = 'ChecklistInvalidaError';
  }
}

const PREFIJO_REQUISITO = 'Requisito de seguridad: ';

export function generarChecklist(actividad: Actividad, items: readonly ItemChecklist[]): ItemChecklist[] {
  const propios = items
    .filter((item) => item.codigoActividad === actividad.codigo)
    .map((item) => {
      const leido = ItemChecklistSchema.safeParse(item);
      if (!leido.success) throw new ChecklistInvalidaError('ITEM_INVALIDO', `El ítem ${item.orden} no cumple la plantilla.`);
      return leido.data;
    })
    .sort((a, b) => a.orden - b.orden);

  const ordenes = new Set<number>();
  for (const { orden } of propios) {
    if (ordenes.has(orden)) throw new ChecklistInvalidaError('ORDEN_REPETIDO', `La actividad repite el orden ${orden}.`);
    ordenes.add(orden);
  }

  return conRequisitosDeSeguridad(actividad, propios);
}

// Requisitos de seguridad de la actividad como puntos críticos al final de la lista. Las dos entradas del plan
// (importación del Excel y alta en el registro común) sellan con esto la misma lista (TMP-52 P2-1).
export function conRequisitosDeSeguridad(
  actividad: Pick<Actividad, 'codigo' | 'requisitosSeguridad'>,
  propios: readonly ItemChecklist[],
): ItemChecklist[] {
  const ultimo = propios.reduce((maximo, { orden }) => Math.max(maximo, orden), 0);
  const requisitos = (actividad.requisitosSeguridad ?? [])
    .map((texto) => texto.trim())
    .filter(Boolean)
    .map((texto, indice): ItemChecklist => ({
      codigoActividad: actividad.codigo,
      orden: ultimo + indice + 1,
      item: `${PREFIJO_REQUISITO}${texto}`,
      tipoRespuesta: 'si_no',
      critico: true,
    }));
  return [...propios, ...requisitos];
}

export interface Criterio {
  origen: 'rango_del_plan' | 'requisito_de_seguridad' | 'no_consta';
  texto: string;
}

export function criterioDelPunto(item: ItemChecklist): Criterio {
  const rango = item.rangoAceptable?.trim();
  if (rango) return { origen: 'rango_del_plan', texto: item.unidad ? `${rango} ${item.unidad}` : rango };
  if (item.item.startsWith(PREFIJO_REQUISITO)) return { origen: 'requisito_de_seguridad', texto: 'Requisito de seguridad del plan' };
  return { origen: 'no_consta', texto: 'El plan no fija rango para este punto' };
}

export interface Exigencias {
  hallazgo: { clase: ClaseHallazgo; severidadSugerida: Severidad; severidadFija: boolean } | null;
  fotoObligatoria: boolean;
  notaObligatoria: boolean;
}

// El registro v2 exige un hallazgo crítico abierto antes de aceptar un «No cumple» en un punto crítico.
export function exigenciasDe(item: ItemChecklist, veredicto: Veredicto): Exigencias {
  if (veredicto === 'no_cumple') {
    return {
      hallazgo: { clase: 'no_conformidad', severidadSugerida: item.critico ? 'crítica' : 'mayor', severidadFija: item.critico },
      fotoObligatoria: item.critico,
      notaObligatoria: false,
    };
  }
  return { hallazgo: null, fotoObligatoria: false, notaObligatoria: veredicto === 'no_aplica' };
}

const RANGO = /^\s*(-?\d+(?:[.,]\d+)?)\s*(?:-|–|a)\s*(-?\d+(?:[.,]\d+)?)\s*$/;

// Límites del plan tal como se escribieron («30,000400»). El juicio compara con números; el texto pinta estas cadenas
// para no redondear lo que se juzga (P1-1 de PULIDO-PANTALLAS r2, TMP-166).
export interface LimitesDelPlan {
  min: string;
  max: string;
}

function leerRango(item: ItemChecklist): { min: number; max: number; limites: LimitesDelPlan } | null {
  const partes = item.rangoAceptable?.match(RANGO);
  if (!partes) return null;
  const limites = { min: partes[1]!, max: partes[2]! };
  const min = Number(limites.min.replace(',', '.'));
  const max = Number(limites.max.replace(',', '.'));
  return min <= max ? { min, max, limites } : null;
}

export function rangoDe(item: ItemChecklist): { min: number; max: number } | null {
  const rango = leerRango(item);
  return rango && { min: rango.min, max: rango.max };
}

// Los mismos límites que `rangoDe`, de la misma expresión, sin pasar por `Number`: null cuando `rangoDe` es null.
export function limitesDe(item: ItemChecklist): LimitesDelPlan | null {
  return leerRango(item)?.limites ?? null;
}

export function evaluarMedida(item: ItemChecklist, medida: number): Veredicto | null {
  const rango = rangoDe(item);
  if (!rango || !Number.isFinite(medida)) return null;
  return medida >= rango.min && medida <= rango.max ? 'cumple' : 'no_cumple';
}

export function leerMedida(texto: string): number | null {
  const limpio = texto.trim().replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(limpio)) return null;
  const numero = Number(limpio);
  return Number.isFinite(numero) ? numero : null;
}

// `valor` sigue el tipo del ítem (api-v2: booleano, número finito o texto). «No aplica» no es un valor: va como observación.
export function valorDeRespuesta(item: ItemChecklist, veredicto: Exclude<Veredicto, 'no_aplica'>, medida?: number): boolean | number | string {
  if (item.tipoRespuesta === 'medida') {
    if (medida === undefined || !Number.isFinite(medida)) throw new RangeError('Una medida necesita un número.');
    return medida;
  }
  if (item.tipoRespuesta === 'si_no') return veredicto === 'cumple';
  return veredicto === 'cumple' ? 'Cumple' : 'No cumple';
}

export function veredictoDe(item: ItemChecklist | undefined, valor: unknown): Veredicto | null {
  if (typeof valor === 'boolean') return valor ? 'cumple' : 'no_cumple';
  if (typeof valor === 'number') return item ? evaluarMedida(item, valor) : null;
  if (valor === 'Cumple' || valor === 'cumple') return 'cumple';
  if (valor === 'No cumple' || valor === 'no_cumple') return 'no_cumple';
  return null;
}

export const PREFIJO_NO_APLICA = 'No aplica: ';

export interface HallazgoDeInspeccion {
  hallazgoId: string;
  severidad: Severidad;
  clase?: ClaseHallazgo;
  descripcion?: string;
  ordenChecklist?: number;
  abierto: boolean;
}

export interface BaseInspeccion {
  respuestas: readonly { orden: number; valor: unknown }[];
  hallazgos: readonly HallazgoDeInspeccion[];
}

export interface CapturaDeInspeccion {
  id: string;
  tipo: string;
  datos: Record<string, unknown>;
}

export interface EstadoLocal {
  // null: respondido sin veredicto comprobable (medida sin rango o texto libre).
  respuestas: Map<number, Veredicto | null>;
  // «No aplica» sin respuesta registrada: el contrato v2 aún no lo tipa y el registro lo da por incompleto (TMP-52 P1-3).
  noAplica: Set<number>;
  medidas: Map<number, number>;
  // Resultado escrito de los ítems de texto (TMP-52 P2-8).
  textos: Map<number, string>;
  hallazgos: HallazgoDeInspeccion[];
}

const RespuestaSchema = z.object({ orden: z.number().int().positive(), valor: z.unknown() });
const HallazgoRegistradoSchema = z.object({
  hallazgoId: z.string().min(1),
  severidad: z.enum(SEVERIDADES),
  clase: z.enum(['observacion', 'no_conformidad']).optional(),
  descripcion: z.string().optional(),
  ordenChecklist: z.number().int().positive().optional(),
});

// Observación con la nota de «No aplica» de un punto (forma provisional mientras el contrato no la tipa).
export const esNoAplica = ({ clase, descripcion, ordenChecklist }: Pick<HallazgoDeInspeccion, 'clase' | 'descripcion' | 'ordenChecklist'>) =>
  clase === 'observacion' && ordenChecklist !== undefined && Boolean(descripcion?.startsWith(PREFIJO_NO_APLICA));

export function aplicarCapturas(
  checklist: readonly ItemChecklist[],
  base: BaseInspeccion,
  capturas: readonly CapturaDeInspeccion[],
): EstadoLocal {
  const respuestas = new Map<number, Veredicto | null>();
  const medidas = new Map<number, number>();
  const textos = new Map<number, string>();
  const item = (orden: number) => checklist.find((candidato) => candidato.orden === orden);
  const responder = (orden: number, valor: unknown) => {
    respuestas.delete(orden);
    medidas.delete(orden);
    textos.delete(orden);
    if (typeof valor === 'number') medidas.set(orden, valor);
    if (typeof valor === 'string' && item(orden)?.tipoRespuesta === 'texto') textos.set(orden, valor);
    respuestas.set(orden, veredictoDe(item(orden), valor));
  };

  const hallazgos = base.hallazgos.map((hallazgo) => ({ ...hallazgo }));
  for (const { orden, valor } of base.respuestas) responder(orden, valor);

  for (const { tipo, datos } of capturas) {
    if (tipo === 'respuesta-checklist') {
      const respuesta = RespuestaSchema.safeParse(datos);
      if (respuesta.success) responder(respuesta.data.orden, respuesta.data.valor);
    } else if (tipo === 'hallazgo-registrado') {
      const leido = HallazgoRegistradoSchema.safeParse(datos);
      if (leido.success && !hallazgos.some(({ hallazgoId }) => hallazgoId === leido.data.hallazgoId)) {
        hallazgos.push({ ...leido.data, abierto: true });
      }
    }
  }
  // La observación no es una respuesta: el punto queda por decidir hasta que el registro admita «No aplica».
  const noAplica = new Set(hallazgos.filter(esNoAplica).map(({ ordenChecklist }) => ordenChecklist!).filter((orden) => !respuestas.has(orden)));
  return { respuestas, medidas, textos, hallazgos, noAplica };
}

export interface Avance {
  total: number;
  respondidos: number;
  noAplica: number;
  criticosAbiertos: number;
  siguiente: number | null;
  texto: string;
}

export function resumirAvance(checklist: readonly ItemChecklist[], estado: EstadoLocal): Avance {
  const respondidos = checklist.filter(({ orden }) => estado.respuestas.has(orden)).length;
  const noAplica = checklist.filter(({ orden }) => estado.noAplica.has(orden)).length;
  const criticosAbiertos = estado.hallazgos.filter(({ severidad, abierto }) => abierto && severidad === 'crítica').length;
  // Quien ya dejó su nota de «No aplica» no vuelve a ese punto: la decisión es del supervisor.
  const siguiente = checklist.find(({ orden }) => !estado.respuestas.has(orden) && !estado.noAplica.has(orden))?.orden ?? null;
  const criticos = criticosAbiertos === 0
    ? 'sin críticos abiertos'
    : `${criticosAbiertos} ${criticosAbiertos === 1 ? 'crítico abierto' : 'críticos abiertos'}`;
  const porDecidir = noAplica === 0 ? '' : ` · ${noAplica} «No aplica» por decidir`;
  return {
    total: checklist.length, respondidos, noAplica, criticosAbiertos, siguiente,
    texto: `${respondidos} de ${checklist.length} respondidos${porDecidir} · ${criticos}`,
  };
}
