import type { Intervencion } from '../contratos/index.js';

/**
 * Ventana nocturna configurable. `cierre` es la hora en que termina el servicio comercial
 * (empieza la ventana) y `apertura` la hora en que vuelve el servicio al día siguiente.
 * Las horas son civiles de la línea; el motor compara instantes en una escala civil común.
 */
export interface VentanaNocturna {
  cierre: string;
  apertura: string;
}

export const ventanaPorDefecto: VentanaNocturna = { cierre: '23:00', apertura: '05:30' };

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
export const MS_MINUTO = 60_000;
const MS_HORA = 60 * MS_MINUTO;
const MS_DIA = 24 * MS_HORA;
const DESFASE_GUAYAQUIL = 5 * MS_HORA;
/** Una noche D va de D 12:00 a D+1 12:00: así cabe todo el turno, aunque empiece antes del cierre. */
const CORTE_DE_NOCHE = 12 * MS_HORA;

export function esHora(valor: unknown): valor is string {
  return typeof valor === 'string' && HORA.test(valor);
}

export function esFecha(valor: unknown): valor is string {
  if (typeof valor !== 'string' || !FECHA.test(valor)) return false;
  const instante = Date.parse(`${valor}T00:00:00Z`);
  return Number.isFinite(instante) && new Date(instante).toISOString().slice(0, 10) === valor;
}

/** Valida la ventana. Exige que cruce la medianoche (cierre posterior a la apertura en el reloj). */
export function crearVentana(cierre: string = ventanaPorDefecto.cierre, apertura: string = ventanaPorDefecto.apertura): VentanaNocturna {
  if (!esHora(cierre) || !esHora(apertura)) throw new RangeError('La ventana usa horas HH:MM.');
  if (cierre <= apertura) throw new RangeError('La ventana nocturna debe cruzar la medianoche: el cierre va después de la apertura.');
  return { cierre, apertura };
}

export function instanteCivil(fecha: string, hora: string): number {
  return Date.parse(`${fecha}T${hora}:00Z`);
}

export function instanteGuayaquil(fecha: string, hora: string): number {
  return instanteCivil(fecha, hora) + DESFASE_GUAYAQUIL;
}

export function inicioNocheUtc(fecha: string): string {
  return new Date(instanteGuayaquil(fecha, '00:00') + CORTE_DE_NOCHE).toISOString();
}

/**
 * Noche operativa en curso en Guayaquil: la única regla de «esta noche» para pantallas, API y demo.
 * La noche D va de D 12:00 a D+1 12:00: no cambia a medianoche y, tras la apertura (05:30), sigue
 * siendo la noche recién cerrada hasta el mediodía, mientras se entrega, recibe y revisa.
 */
export function nocheActual(ahora: Date): string {
  return nocheDeInstante(ahora.getTime() - DESFASE_GUAYAQUIL);
}

export function sumarDias(fecha: string, dias: number): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * MS_DIA).toISOString().slice(0, 10);
}

const rotulos = new Map<number, string>();

/** `AAAA-MM-DDTHH:MM` civil del instante. Memoriza: las noches repiten los mismos minutos miles de veces. */
export function rotuloCivil(instante: number): string {
  let rotulo = rotulos.get(instante);
  if (rotulo === undefined) {
    if (rotulos.size > 50_000) rotulos.clear();
    rotulo = new Date(instante).toISOString().slice(0, 16);
    rotulos.set(instante, rotulo);
  }
  return rotulo;
}

export function horaDe(instante: number): string {
  return rotuloCivil(instante).slice(11, 16);
}

export function nocheDeInstante(instante: number): string {
  return new Date(instante - CORTE_DE_NOCHE).toISOString().slice(0, 10);
}

export interface LimitesNoche {
  /** Inicio de la ventana (cierre del servicio) en la fecha de la noche. */
  cierre: number;
  /** Apertura comercial a la mañana siguiente. */
  apertura: number;
}

export function limitesDeNoche(fecha: string, ventana: VentanaNocturna): LimitesNoche {
  return { cierre: instanteCivil(fecha, ventana.cierre), apertura: instanteCivil(sumarDias(fecha, 1), ventana.apertura) };
}

export interface IntervaloResuelto {
  inicio: number;
  fin: number;
  inicioConsta: boolean;
  finConsta: boolean;
  /** Fecha de la noche a la que pertenece el trabajo (D si empieza entre D 12:00 y D+1 12:00). */
  noche: string;
}

/**
 * Resuelve el intervalo semiabierto [inicio, fin) de una intervención. Un límite sin hora usa
 * la ventana configurada: inicio sin hora = cierre de su fecha; fin sin hora = la apertura
 * siguiente al inicio. Lo supuesto queda marcado para que la interfaz diga «hora no consta».
 */
export function resolverIntervalo(intervencion: Intervencion, ventana: VentanaNocturna): IntervaloResuelto {
  const inicioConsta = intervencion.inicio.hora !== undefined;
  const inicio = instanteCivil(intervencion.inicio.fecha, intervencion.inicio.hora ?? ventana.cierre);
  const finConsta = intervencion.fin?.hora !== undefined;
  let fin: number;
  if (finConsta) {
    fin = instanteCivil(intervencion.fin?.fecha ?? intervencion.inicio.fecha, intervencion.fin!.hora!);
  } else {
    let apertura = instanteCivil(intervencion.inicio.fecha, ventana.apertura);
    while (apertura <= inicio) apertura += MS_DIA;
    const declarada = intervencion.fin?.fecha ? instanteCivil(intervencion.fin.fecha, ventana.apertura) : apertura;
    fin = Math.max(apertura, declarada);
  }
  return { inicio, fin: Math.max(fin, inicio), inicioConsta, finConsta, noche: nocheDeInstante(inicio) };
}
