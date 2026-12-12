import type { ConflictoNoche, TrabajoNoche, Zona } from '@compufest/dominio';

/** Por encima de este número de trabajos visibles, la unifilar dibuja ocupación agregada por franja. */
export const UMBRAL_AGREGADO = 400;
export const MINUTOS_FRANJA = 15;

const MS_MINUTO = 60_000;

export function instante(civil: string): number {
  return Date.parse(`${civil}:00Z`);
}

export function hora(civil: string): string {
  return civil.slice(11, 16);
}

const diasSemana = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function diaCorto(fecha: string): string {
  const dia = new Date(`${fecha}T00:00:00Z`);
  return `${diasSemana[dia.getUTCDay()]} ${dia.getUTCDate()}`;
}

/** «Noche del jue 10 al vie 11 dic». */
export function tituloNoche(fecha: string): string {
  const siguiente = new Date(Date.parse(`${fecha}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const mes = meses[new Date(`${siguiente}T00:00:00Z`).getUTCMonth()];
  return `Noche del ${diaCorto(fecha)} al ${diaCorto(siguiente)} ${mes}`;
}

export interface Escala {
  desde: number;
  hasta: number;
  /** Posición horizontal en porcentaje del lienzo. */
  x: (instante: number) => number;
}

export function crearEscala(desde: string, hasta: string): Escala {
  const inicio = instante(desde);
  const fin = instante(hasta);
  const total = Math.max(fin - inicio, MS_MINUTO);
  return { desde: inicio, hasta: fin, x: (momento) => Math.min(100, Math.max(0, ((momento - inicio) / total) * 100)) };
}

export interface MarcaHora {
  instante: number;
  rotulo: string;
  /** Rótulo de cambio de fecha en la medianoche. */
  fecha?: string;
}

export function marcasDeHora(escala: Escala): MarcaHora[] {
  const marcas: MarcaHora[] = [];
  for (let momento = escala.desde; momento <= escala.hasta; momento += 60 * MS_MINUTO) {
    const civil = new Date(momento).toISOString();
    const rotulo = civil.slice(11, 16);
    marcas.push(rotulo === '00:00' ? { instante: momento, rotulo, fecha: diaCorto(civil.slice(0, 10)) } : { instante: momento, rotulo });
  }
  return marcas;
}

const ordenDeVia: Record<string, number> = { '1': 0, ambas: 1, desconocida: 2, '2': 3 };

export interface Colocacion {
  trabajo: TrabajoNoche;
  /** Carril dentro de la fila de su zona (0 arriba). */
  carril: number;
  /** El número no cabe en el bloque: se rotula al lado, en el hueco que el subcarril le reserva. */
  rotuloFuera: boolean;
}

export interface FilaZona {
  zona: Zona;
  colocaciones: Colocacion[];
  carriles: number;
  /** Posición y alto de la fila en píxeles: una zona sin trabajos ocupa una franja fina. */
  arriba: number;
  alto: number;
  altoCarril: number;
  cabecera: number;
}

export const ALTO_CARRIL = 48;
export const ALTO_VACIO = 22;
/** Ancho de lectura mínimo del eje horario antes de ampliar. */
export const LIENZO_MIN_REM = 40;
/** Relleno y bordes del bloque (2 × espacio-1 + 3 px + 1 px) y separación entre bloque y rótulo exterior. */
const RELLENO_BLOQUE_PX = 12;
const SEPARACION_ROTULO_PX = 6;
/** Avance de Atkinson Hyperlegible Mono (0,6 em) con margen por redondeo y negrita. */
export const AVANCE_MONO_EM = 0.64;

/** El bloque interactivo mide el carril menos 4 px: en Túnel debe llegar al objetivo de 56 px. */
export function altoCarrilPara(objetivoMin: number): number {
  return Math.max(ALTO_CARRIL, Math.ceil(objetivoMin) + 4);
}

export interface MedidasRotulo {
  /** Milisegundos por píxel en el lienzo más estrecho. */
  msPorPx: number;
  /** Ancho de un carácter del número en píxeles. */
  pxPorCaracter: number;
  /** Área de toque mínima reservada a la derecha de los intervalos breves. */
  objetivoPx?: number;
}

export interface OpcionesColocacion {
  altoVacio?: number;
  altoCarril?: number;
  zonasConMarcador?: ReadonlySet<string>;
  /** Sin medidas, el rótulo no reserva sitio (pruebas de solo geometría temporal). */
  medidas?: MedidasRotulo;
}

/**
 * Coloca los trabajos de cada zona en subcarriles sin solaparse: vía 1 arriba, ambas o sin vía en
 * medio y vía 2 abajo. Dos trabajos de la misma vía que se cruzan nunca se tapan, y un número que no
 * cabe en su bloque se rotula al lado con su hueco reservado en el subcarril (P1-5 de REV-NOCHE).
 */
export function colocarTrabajos(zonas: readonly Zona[], trabajos: readonly TrabajoNoche[], opciones: OpcionesColocacion = {}): FilaZona[] {
  const altoVacio = opciones.altoVacio ?? ALTO_VACIO;
  const altoCarril = opciones.altoCarril ?? ALTO_CARRIL;
  const medidas = opciones.medidas;
  const ocupacion = (trabajo: TrabajoNoche): { fin: number; fuera: boolean } => {
    const inicio = instante(trabajo.inicio);
    const fin = instante(trabajo.fin);
    if (!medidas) return { fin, fuera: false };
    const rotulo = trabajo.orden.length * medidas.pxPorCaracter + RELLENO_BLOQUE_PX;
    const bloque = (fin - inicio) / medidas.msPorPx;
    const finDeObjetivo = inicio + (medidas.objetivoPx ?? 0) * medidas.msPorPx;
    if (bloque >= rotulo) return { fin: Math.max(fin, finDeObjetivo), fuera: false };
    const exterior = trabajo.orden.length * medidas.pxPorCaracter + SEPARACION_ROTULO_PX + 2;
    const finDeRotulo = Math.max(fin, inicio + 20 * medidas.msPorPx) + exterior * medidas.msPorPx;
    return { fin: Math.max(finDeRotulo, finDeObjetivo), fuera: true };
  };
  const porZona = new Map<string, TrabajoNoche[]>();
  for (const trabajo of trabajos) {
    const lista = porZona.get(trabajo.zona) ?? [];
    lista.push(trabajo);
    porZona.set(trabajo.zona, lista);
  }
  let arriba = 0;
  return zonas.map((zona) => {
    const propios = porZona.get(zona.codigo) ?? [];
    const colocaciones: Colocacion[] = [];
    let base = 0;
    for (const grupo of ['1', 'ambas', 'desconocida', '2']) {
      const delGrupo = propios
        .filter((trabajo) => (trabajo.via ?? 'desconocida') === grupo)
        .sort((a, b) => a.inicio.localeCompare(b.inicio) || a.id.localeCompare(b.id));
      const finDeCarril: number[] = [];
      for (const trabajo of delGrupo) {
        const inicio = instante(trabajo.inicio);
        const { fin, fuera } = ocupacion(trabajo);
        let carril = finDeCarril.findIndex((ocupadoHasta) => ocupadoHasta <= inicio);
        if (carril === -1) carril = finDeCarril.length;
        finDeCarril[carril] = fin;
        colocaciones.push({ trabajo, carril: base + carril, rotuloFuera: fuera });
      }
      base += finDeCarril.length;
    }
    colocaciones.sort((a, b) => ordenDeVia[a.trabajo.via ?? 'desconocida']! - ordenDeVia[b.trabajo.via ?? 'desconocida']! || a.carril - b.carril);
    const cabecera = base && opciones.zonasConMarcador?.has(zona.codigo) ? altoCarril : 0;
    const alto = base ? base * altoCarril + cabecera + 6 : altoVacio;
    const fila = { zona, colocaciones, carriles: base, arriba, alto, altoCarril, cabecera };
    arriba += alto;
    return fila;
  });
}

export interface Franja {
  zona: string;
  inicio: number;
  cantidad: number;
}

/** Ocupación por zona y franja de 15 min para la vista agregada. */
export function agregarOcupacion(trabajos: readonly TrabajoNoche[], escala: Escala): Franja[] {
  const paso = MINUTOS_FRANJA * MS_MINUTO;
  const conteo = new Map<string, Franja>();
  for (const trabajo of trabajos) {
    const desde = Math.max(instante(trabajo.inicio), escala.desde);
    const hasta = Math.min(instante(trabajo.fin), escala.hasta);
    for (let franja = Math.floor((desde - escala.desde) / paso) * paso + escala.desde; franja < hasta; franja += paso) {
      const clave = `${trabajo.zona}|${franja}`;
      const actual = conteo.get(clave) ?? { zona: trabajo.zona, inicio: franja, cantidad: 0 };
      actual.cantidad += 1;
      conteo.set(clave, actual);
    }
  }
  return [...conteo.values()];
}

/** Nivel de 1 a 4 para sombrear una franja agregada. */
export function nivelDeOcupacion(cantidad: number, maximo: number): number {
  if (maximo <= 1) return cantidad > 0 ? 1 : 0;
  return Math.max(1, Math.ceil((cantidad / maximo) * 4));
}

export function arribaDe(fila: FilaZona, carril: number): number {
  return fila.arriba + fila.cabecera + 3 + carril * fila.altoCarril;
}

export interface RectanguloConflicto {
  conflicto: ConflictoNoche;
  izquierda: number;
  ancho: number;
  arriba: number;
  abajo: number;
  marcador: number;
}

/** Recuadro de cada choque: tiempo común × carriles de los trabajos implicados. */
export function rectangulosDeConflicto(conflictos: readonly ConflictoNoche[], filas: readonly FilaZona[], escala: Escala): RectanguloConflicto[] {
  const posicionesDeTrabajo = new Map<string, { arriba: number; fila: FilaZona }>();
  const altoCarril = filas[0]?.altoCarril ?? ALTO_CARRIL;
  for (const fila of filas) for (const { trabajo, carril } of fila.colocaciones) {
    posicionesDeTrabajo.set(trabajo.id, { arriba: arribaDe(fila, carril), fila });
  }
  return conflictos.flatMap((conflicto) => {
    const posiciones = conflicto.trabajos.flatMap((id) => posicionesDeTrabajo.get(id) ?? []);
    if (!posiciones.length) return [];
    const comienzos = posiciones.map(({ arriba }) => arriba);
    const izquierda = escala.x(instante(conflicto.desde));
    return [{
      conflicto,
      izquierda,
      ancho: Math.max(escala.x(instante(conflicto.hasta)) - izquierda, 0.4),
      arriba: Math.min(...comienzos) - 2,
      abajo: Math.max(...comienzos) + altoCarril - 2,
      marcador: Math.min(...posiciones.map(({ fila }) => fila.arriba + fila.cabecera / 2)),
    }];
  });
}

/** Ventana de filas visibles para listas largas con alto de fila fijo. */
export function ventanaVisible(total: number, desplazamiento: number, altoVisible: number, altoFila: number, margen = 8) {
  const desde = Math.max(0, Math.floor(desplazamiento / altoFila) - margen);
  const hasta = Math.min(total, Math.ceil((desplazamiento + altoVisible) / altoFila) + margen);
  return { desde, hasta };
}
