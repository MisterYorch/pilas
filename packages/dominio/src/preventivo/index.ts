import type { Actividad } from '../contratos/index.js';
import { esFecha, instanteGuayaquil, nocheActual, rotuloCivil, sumarDias, ventanaPorDefecto } from '../conflictos/tiempo.js';
import { claveActividad } from '../importacion/catalogo-actividades.js';

/**
 * Proyección del plan preventivo (TMP-153). Pura y determinista: a partir de la periodicidad de cada
 * actividad del plan y de su última intervención validada, sugiere las próximas fechas dentro de un período.
 * Son fechas sugeridas: la ventana la asigna el operador.
 */

export type ActividadPlan = Pick<Actividad, 'codigo' | 'empresa' | 'sistema' | 'descripcion'>
  & Partial<Pick<Actividad, 'periodicidadTexto' | 'periodicidadDias' | 'turno' | 'duracionMin'>>
  & { inicioPlan?: string };

/** Una intervención ya registrada. Solo cuentan como ancla las validadas (verificada o aprobada). */
export interface IntervencionRealizada {
  codigoActividad?: string | null;
  empresa: string;
  /**
   * Instante ISO con zona de la ejecución en campo (inicio o, si falta, entrega). El día de ejecución se
   * deriva con el turno de la actividad: en nocturnas es la noche de servicio (corte a las 12:00).
   */
  capturadoEn?: string | null;
  /** Día de ejecución ya resuelto, `AAAA-MM-DD`. Solo se usa si falta `capturadoEn`. */
  fecha?: string;
  estado: string;
  referencia?: string | null;
}

export type OrigenFecha = 'plan' | 'ultima-intervencion';

export interface PasoRecurrencia {
  unidad: 'mes' | 'dia';
  cantidad: number;
}

export interface FechaPreventiva {
  codigoActividad: string;
  empresa: string;
  sistema: string;
  descripcion: string;
  periodicidadTexto: string | null;
  periodicidadDias: number;
  paso: PasoRecurrencia;
  turno: 'diurno' | 'nocturno' | null;
  duracionMin: number | null;
  /** Fecha sugerida. En turno nocturno es la noche que empieza ese día. */
  fecha: string;
  /** Fecha que tocaba según el ancla. Coincide con `fecha` salvo si la actividad está vencida. */
  fechaPrevista: string;
  /** Inicio sugerido `AAAA-MM-DDTHH:MM`: solo en turno nocturno, después del cierre del servicio. */
  inicio: string | null;
  /** Fin estimado con la duración. Puede caer al día siguiente. */
  fin: string | null;
  cruzaMedianoche: boolean;
  /** El fin estimado pasa la apertura del servicio comercial. */
  excedeApertura: boolean;
  origen: OrigenFecha;
  /** Fecha de la que sale el cálculo: la última intervención validada o el inicio del plan. */
  ancla: string;
  anclaReferencia: string | null;
  /** Ancla de la cadencia, incluso cuando se muestra una reprogramación. */
  cuentaDesde: string;
  primeraFecha: boolean;
  vencida: boolean;
  /** La fecha del ciclo puede cambiar al validar el trabajo vencido. */
  condicionadaAReprogramacion?: true;
  diasVencida: number;
  /** Ciclos anteriores al primer día que puede sugerirse. 0 si no está vencida. */
  ciclosPendientes: number;
}

export interface ActividadSinPeriodicidad {
  codigoActividad: string;
  empresa: string;
  sistema: string;
  descripcion: string;
  /** Texto original del plan, sin interpretar. */
  periodicidadTexto: string | null;
  turno: 'diurno' | 'nocturno' | null;
}

export interface SemanaPreventiva {
  numero: number;
  /** Primer día de la semana (incluido). */
  inicio: string;
  /** Último día de la semana (incluido). */
  fin: string;
  fechas: FechaPreventiva[];
}

export interface ProyeccionPreventiva {
  desde: string;
  /** Primer día fuera del período. */
  hasta: string;
  semanas: SemanaPreventiva[];
  sinPeriodicidad: ActividadSinPeriodicidad[];
}

/** Respuesta de `GET /v2/preventivo`. */
export interface RespuestaPreventivo extends ProyeccionPreventiva {
  versionCatalogo: number;
  /** Fecha civil de inicio más antigua entre las actividades al alcance de la sesión. */
  inicioPlan: string | null;
  /** Actividades del plan al alcance de la sesión. */
  actividades: number;
}

export interface OpcionesProyeccion {
  /** Fecha de inicio del plan cuando la actividad no declara la suya. */
  inicioPlan?: string;
  /** Día civil de Guayaquil para la consulta automática. Limita las sugerencias de día y sin turno. */
  diaCivilConsulta?: string;
  ventana?: { cierre: string; apertura: string };
}

export const ESTADOS_VALIDADOS: readonly string[] = ['verificada', 'aprobada'];
export const MAX_SEMANAS_PREVENTIVO = 26;

const MESES_POR_PERIODICIDAD = new Map([
  ['mensual', 1], ['bimestral', 2], ['trimestral', 3], ['cuatrimestral', 4], ['semestral', 6], ['anual', 12],
]);

/** Cantidad escrita antes de la unidad; sin cifra («cada mes») vale 1. */
const positivo = (valor: string | undefined) => {
  const numero = valor === undefined ? 1 : Number(valor);
  return Number.isSafeInteger(numero) && numero > 0 ? numero : null;
};

/**
 * Unidad del paso a partir del texto libre del plan. Sin mayúsculas ni tildes: «Cada mes», «1 mes», «3M»,
 * «Mensualmente», «Cada trimestre», «Cada año» y «1 vez al año» usan meses de calendario.
 */
export function pasoDeRecurrencia(periodicidadDias: number, texto = ''): PasoRecurrencia {
  const limpio = texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const intervalo = limpio.match(/\bcada\s+(\d+)\s+dias?\b/);
  if (intervalo) return { unidad: 'dia', cantidad: positivo(intervalo[1]) ?? periodicidadDias };
  // «2 veces al año» o «dos veces al mes» no son un paso de calendario: mandan los días declarados.
  if (/\bveces\b/.test(limpio)) return { unidad: 'dia', cantidad: periodicidadDias };
  const meses = limpio.match(/\b(?:cada\s+)?(\d+\s+)?mes(?:es)?\b/) ?? limpio.match(/^(\d+)\s*m$/);
  const cantidadMeses = meses && positivo(meses[1]?.trim());
  if (cantidadMeses) return { unidad: 'mes', cantidad: cantidadMeses };
  const fraccion = limpio.match(/\b(?:cada\s+)?(\d+\s+)?(trimestre|semestre)s?\b/);
  const cantidadFraccion = fraccion && positivo(fraccion[1]?.trim());
  if (fraccion && cantidadFraccion) return { unidad: 'mes', cantidad: cantidadFraccion * (fraccion[2] === 'trimestre' ? 3 : 6) };
  const anios = limpio.match(/\b(?:cada\s+)?(\d+\s+)?anos?\b/);
  const cantidadAnios = anios && positivo(anios[1]?.trim());
  if (cantidadAnios) return { unidad: 'mes', cantidad: cantidadAnios * 12 };
  const calendario = limpio.match(/\b(mensual|bimestral|trimestral|cuatrimestral|semestral|anual)(?:mente)?\b/);
  const porNombre = calendario && MESES_POR_PERIODICIDAD.get(calendario[1]!);
  return porNombre ? { unidad: 'mes', cantidad: porNombre } : { unidad: 'dia', cantidad: periodicidadDias };
}

const desfaseGuayaquil = instanteGuayaquil('1970-01-01', '00:00');

/** Fecha civil de Guayaquil de un instante ISO con zona, `AAAA-MM-DD`. */
export function fechaCivilGuayaquil(iso: string): string | null {
  const instante = Date.parse(iso);
  return Number.isFinite(instante) ? rotuloCivil(instante - desfaseGuayaquil).slice(0, 10) : null;
}

/**
 * Día de ejecución de una captura. Nocturna: la noche de servicio (una entrega a la 01:10 del 8 es la noche del 7).
 * Diurna: el día civil. Sin turno: el día civil, salvo antes de la apertura, que pertenece a la noche anterior.
 */
export function diaDeEjecucion(capturadoEn: string, turno: ActividadPlan['turno'], apertura = ventanaPorDefecto.apertura): string | null {
  const instante = Date.parse(capturadoEn);
  if (!Number.isFinite(instante)) return null;
  if (turno === 'nocturno') return nocheActual(new Date(instante));
  const civil = rotuloCivil(instante - desfaseGuayaquil);
  return turno !== 'diurno' && civil.slice(11, 16) < apertura ? sumarDias(civil.slice(0, 10), -1) : civil.slice(0, 10);
}

function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

/** Suma meses de calendario. Si el día no existe en el mes de destino, usa el último día (31 ene + 1 mes = 28 feb). */
export function sumarMeses(fecha: string, meses: number): string {
  const [anio, mes, dia] = fecha.split('-').map(Number) as [number, number, number];
  const indice = anio * 12 + (mes - 1) + meses;
  const anioDestino = Math.floor(indice / 12);
  const mesDestino = indice - anioDestino * 12;
  const ultimo = new Date(Date.UTC(anioDestino, mesDestino + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anioDestino, mesDestino, Math.min(dia, ultimo))).toISOString().slice(0, 10);
}

/** k-ésima ocurrencia desde el ancla. Se cuenta siempre desde el ancla para que el día del mes no derive. */
function ocurrencia(ancla: string, paso: PasoRecurrencia, k: number): string {
  return paso.unidad === 'mes' ? sumarMeses(ancla, paso.cantidad * k) : sumarDias(ancla, paso.cantidad * k);
}

function indiceDesde(ancla: string, paso: PasoRecurrencia, desde: string): number {
  if (paso.unidad === 'dia') return Math.ceil(diasEntre(ancla, desde) / paso.cantidad);
  const meses = (Number(desde.slice(0, 4)) - Number(ancla.slice(0, 4))) * 12
    + Number(desde.slice(5, 7)) - Number(ancla.slice(5, 7));
  const indice = Math.floor(meses / paso.cantidad);
  return ocurrencia(ancla, paso, indice) < desde ? indice + 1 : indice;
}

function sumarMinutos(fecha: string, hora: string, minutos: number): string {
  return new Date(Date.parse(`${fecha}T${hora}:00Z`) + minutos * 60_000).toISOString().slice(0, 16);
}

function franja(actividad: ActividadPlan, fecha: string, ventana: { cierre: string; apertura: string }) {
  if (actividad.turno !== 'nocturno') return { inicio: null, fin: null, cruzaMedianoche: false, excedeApertura: false };
  const inicio = `${fecha}T${ventana.cierre}`;
  const duracion = actividad.duracionMin ?? null;
  const fin = duracion === null ? null : sumarMinutos(fecha, ventana.cierre, duracion);
  return {
    inicio, fin,
    cruzaMedianoche: fin !== null && fin.slice(0, 10) > fecha,
    excedeApertura: fin !== null && fin > `${sumarDias(fecha, 1)}T${ventana.apertura}`,
  };
}

interface Ejecucion { fecha: string; instante: number; referencia: string | null }

function ultimasValidadas(
  intervenciones: readonly IntervencionRealizada[],
  turnos: ReadonlyMap<string, ActividadPlan['turno']>,
  apertura: string,
) {
  const ultimas = new Map<string, Ejecucion>();
  for (const intervencion of intervenciones) {
    if (!intervencion.codigoActividad || !ESTADOS_VALIDADOS.includes(intervencion.estado)) continue;
    const clave = claveActividad(intervencion.empresa, intervencion.codigoActividad);
    const fecha = intervencion.capturadoEn
      ? diaDeEjecucion(intervencion.capturadoEn, turnos.get(clave), apertura)
      : intervencion.fecha;
    if (!fecha || !esFecha(fecha)) continue;
    // Empate de día: gana la captura más tardía en el tiempo real, no la que llegó antes.
    const instante = intervencion.capturadoEn ? Date.parse(intervencion.capturadoEn) : Number.NEGATIVE_INFINITY;
    const previa = ultimas.get(clave);
    if (!previa || fecha > previa.fecha || (fecha === previa.fecha && instante > previa.instante)) {
      ultimas.set(clave, { fecha, instante, referencia: intervencion.referencia ?? null });
    }
  }
  return ultimas;
}

const comparar = (a: FechaPreventiva, b: FechaPreventiva) => a.fecha.localeCompare(b.fecha)
  || Number(b.vencida) - Number(a.vencida)
  || a.empresa.localeCompare(b.empresa, 'es') || a.sistema.localeCompare(b.sistema, 'es')
  || a.codigoActividad.localeCompare(b.codigoActividad, 'es');

export function proyectarPreventivo(
  actividades: readonly ActividadPlan[],
  intervenciones: readonly IntervencionRealizada[],
  desde: string,
  semanas: number,
  opciones: OpcionesProyeccion = {},
): ProyeccionPreventiva {
  if (!esFecha(desde)) throw new RangeError('desde debe ser una fecha AAAA-MM-DD.');
  if (!Number.isInteger(semanas) || semanas < 1 || semanas > MAX_SEMANAS_PREVENTIVO) {
    throw new RangeError(`semanas debe ser un entero entre 1 y ${MAX_SEMANAS_PREVENTIVO}.`);
  }
  if (opciones.inicioPlan !== undefined && !esFecha(opciones.inicioPlan)) throw new RangeError('inicioPlan debe ser una fecha AAAA-MM-DD.');
  if (opciones.diaCivilConsulta !== undefined && !esFecha(opciones.diaCivilConsulta)) {
    throw new RangeError('diaCivilConsulta debe ser una fecha AAAA-MM-DD.');
  }
  const ventana = opciones.ventana ?? ventanaPorDefecto;
  const hasta = sumarDias(desde, semanas * 7);
  const desdeCivil = opciones.diaCivilConsulta && opciones.diaCivilConsulta > desde ? opciones.diaCivilConsulta : desde;
  const turnos = new Map(actividades.map((actividad) => [claveActividad(actividad.empresa, actividad.codigo), actividad.turno]));
  const ultimas = ultimasValidadas(intervenciones, turnos, ventana.apertura);
  const fechas: FechaPreventiva[] = [];
  const sinPeriodicidad: ActividadSinPeriodicidad[] = [];
  const vistas = new Set<string>();

  for (const actividad of actividades) {
    const clave = claveActividad(actividad.empresa, actividad.codigo);
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    const base = {
      codigoActividad: actividad.codigo, empresa: actividad.empresa, sistema: actividad.sistema,
      descripcion: actividad.descripcion, turno: actividad.turno ?? null,
    };
    const dias = actividad.periodicidadDias;
    if (typeof dias !== 'number' || !Number.isInteger(dias) || dias < 1) {
      sinPeriodicidad.push({ ...base, periodicidadTexto: actividad.periodicidadTexto?.trim() || null });
      continue;
    }
    const paso = pasoDeRecurrencia(dias, actividad.periodicidadTexto);
    const ultima = ultimas.get(clave);
    const origen: OrigenFecha = ultima ? 'ultima-intervencion' : 'plan';
    const inicioPlan = actividad.inicioPlan && esFecha(actividad.inicioPlan) ? actividad.inicioPlan : opciones.inicioPlan;
    const limite = actividad.turno === 'nocturno' ? desde : desdeCivil;
    if (limite >= hasta) continue;
    const ancla = ultima?.fecha ?? inicioPlan ?? limite;
    // Sin ejecución validada el ancla es la primera ocurrencia. Con una ejecución se empieza en el ciclo siguiente.
    let k = ultima ? 1 : 0;
    let siguiente = ocurrencia(ancla, paso, k);
    const hayReprogramacion = siguiente < limite;
    const comun = {
      ...base, periodicidadTexto: actividad.periodicidadTexto?.trim() || null, periodicidadDias: dias, paso,
      duracionMin: actividad.duracionMin ?? null, origen, ancla, anclaReferencia: ultima?.referencia ?? null, cuentaDesde: ancla,
    };
    const emitir = (fecha: string, fechaPrevista: string, ciclosPendientes = 0, primeraFecha = false) => fechas.push({
      ...comun, fecha, fechaPrevista, primeraFecha, ...franja(actividad, fecha, ventana),
      vencida: fechaPrevista < fecha, diasVencida: diasEntre(fechaPrevista, fecha), ciclosPendientes,
      ...(hayReprogramacion && fecha === fechaPrevista ? { condicionadaAReprogramacion: true as const } : {}),
    });

    if (hayReprogramacion) {
      const pendiente = indiceDesde(ancla, paso, limite);
      emitir(limite, siguiente, pendiente - k);
      k = pendiente;
      siguiente = ocurrencia(ancla, paso, k);
    }
    while (siguiente < hasta) {
      emitir(siguiente, siguiente, 0, k === 0);
      k += 1;
      siguiente = ocurrencia(ancla, paso, k);
    }
  }

  fechas.sort(comparar);
  const listaSemanas: SemanaPreventiva[] = Array.from({ length: semanas }, (_, indice) => {
    const inicio = sumarDias(desde, indice * 7);
    const siguienteSemana = sumarDias(inicio, 7);
    return {
      numero: indice + 1, inicio, fin: sumarDias(inicio, 6),
      fechas: fechas.filter(({ fecha }) => fecha >= inicio && fecha < siguienteSemana),
    };
  });
  sinPeriodicidad.sort((a, b) => a.empresa.localeCompare(b.empresa, 'es') || a.codigoActividad.localeCompare(b.codigoActividad, 'es'));
  return { desde, hasta, semanas: listaSemanas, sinPeriodicidad };
}
