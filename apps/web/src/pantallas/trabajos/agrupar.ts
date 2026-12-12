/**
 * Secciones, filtros, orden y agrupación del tablero. Funciones puras: la pantalla solo las llama
 * y las pruebas unitarias las cubren sin navegador.
 */
import {
  ACTIVOS, COMPLETADOS, ESTADOS, NOMBRE_ESTADO, NOMBRE_PRIORIDAD, PRIORIDADES,
  tieneConflicto, tieneCritico, type Estado, type Rol, type TrabajoTablero,
} from './modelo.js';
import {
  DIA_MS, DIAS_COMPLETADOS, nocheActual, SIN, SECCIONES, type Agrupacion, type Completados, type EstadoVista, type Filtros, type Orden, type Seccion,
} from './vista.js';

export interface Contexto {
  rol: Rol;
  /** Fecha civil de la noche actual (inicio del rango del tablero). */
  noche: string;
  /** Instante de referencia para la ventana de completados (por defecto, ahora). */
  ahora?: number;
}

/**
 * Noche operativa del trabajo (12:00–12:00 GYE, UTC−5): un inicio a las 02:00 del 11 es de la noche del 10.
 * TABLERO-API devuelve en `fecha` la fecha civil del inicio, así que se calcula desde `inicio` cuando consta.
 */
export function nocheDe(trabajo: Pick<TrabajoTablero, 'inicio' | 'fecha'>): string {
  if (!trabajo.inicio) return trabajo.fecha;
  const instante = Date.parse(trabajo.inicio);
  if (Number.isNaN(instante)) return trabajo.fecha;
  return nocheActual(instante);
}

/** Tramo de la cadena que pertenece a cada rol: su paso y el estado en que lo deja. */
const TRAMO: Record<Rol, readonly Estado[]> = {
  mantenedor: ['planificada', 'en_curso', 'entregada'],
  operador: ['entregada', 'recibida'],
  supervisor: ['recibida', 'verificada', 'aprobada'],
};

export function enSeccion(trabajo: TrabajoTablero, seccion: Seccion, { rol, noche }: Contexto): boolean {
  switch (seccion) {
    case 'avisos':
      return tieneCritico(trabajo) || trabajo.conflictos.some(({ severidad }) => severidad === 'bloquea');
    case 'mios':
      return TRAMO[rol].includes(trabajo.estado);
    case 'accion':
      return trabajo.necesitaMiAccion;
    case 'noche':
      return nocheDe(trabajo) === noche && trabajo.estado !== 'cancelada';
    case 'activos':
      return ACTIVOS.includes(trabajo.estado);
    case 'planificados':
      return trabajo.estado === 'planificada';
    case 'todos':
      return true;
  }
}

export function contarSecciones(trabajos: readonly TrabajoTablero[], contexto: Contexto): Record<Seccion, number> {
  const cuentas = Object.fromEntries(SECCIONES.map((seccion) => [seccion, 0])) as Record<Seccion, number>;
  for (const trabajo of trabajos) {
    for (const seccion of SECCIONES) if (enSeccion(trabajo, seccion, contexto)) cuentas[seccion] += 1;
  }
  return cuentas;
}

function dentro(lista: readonly string[], valor: string | null): boolean {
  return !lista.length || lista.includes(valor ?? SIN);
}

export function cumpleFiltros(trabajo: TrabajoTablero, filtros: Filtros): boolean {
  return dentro(filtros.estado, trabajo.estado)
    && dentro(filtros.empresa, trabajo.empresa)
    && dentro(filtros.sistema, trabajo.sistema)
    && dentro(filtros.zona, trabajo.zona)
    && dentro(filtros.prioridad, trabajo.prioridad)
    && (!filtros.desde || nocheDe(trabajo) >= filtros.desde)
    && (!filtros.hasta || nocheDe(trabajo) < filtros.hasta)
    && (!filtros.conflicto || tieneConflicto(trabajo))
    && (!filtros.critico || tieneCritico(trabajo));
}

export function cumpleCompletados(trabajo: TrabajoTablero, completados: Completados, filtros: Filtros, ahora = Date.now()): boolean {
  // Un filtro explícito por estado manda: si se piden las canceladas, se ven.
  if (filtros.estado.includes(trabajo.estado)) return true;
  if (!COMPLETADOS.includes(trabajo.estado) || completados === 'todos') return true;
  if (completados === 'ninguno') return false;
  const cierre = Date.parse(trabajo.cerradoEn ?? '');
  return Number.isNaN(cierre) || ahora - cierre <= DIAS_COMPLETADOS[completados] * DIA_MS;
}

export function filtrar(trabajos: readonly TrabajoTablero[], vista: Pick<EstadoVista, 'seccion' | 'filtros' | 'completados'>, contexto: Contexto) {
  return trabajos.filter((trabajo) => enSeccion(trabajo, vista.seccion, contexto)
    && cumpleCompletados(trabajo, vista.completados, vista.filtros, contexto.ahora)
    && cumpleFiltros(trabajo, vista.filtros));
}

const rangoPrioridad = (trabajo: TrabajoTablero) => trabajo.prioridad === null ? PRIORIDADES.length : PRIORIDADES.indexOf(trabajo.prioridad);
const instante = (iso: string | null) => (iso ? Date.parse(iso) : Number.POSITIVE_INFINITY);
const comparador = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

const porPrioridad = (a: TrabajoTablero, b: TrabajoTablero) => rangoPrioridad(a) - rangoPrioridad(b);
const porHora = (a: TrabajoTablero, b: TrabajoTablero) => instante(a.inicio) - instante(b.inicio);
const porReferencia = (a: TrabajoTablero, b: TrabajoTablero) => comparador.compare(a.referencia, b.referencia);
const porActualizado = (a: TrabajoTablero, b: TrabajoTablero) => Date.parse(b.actualizadoEn) - Date.parse(a.actualizadoEn);

/** Orden estable: prioridad (sin prioridad al final), hora (la que no consta al final) o lo último actualizado primero. */
export function ordenar(trabajos: readonly TrabajoTablero[], orden: Orden): TrabajoTablero[] {
  const cadenas: Record<Orden, Array<(a: TrabajoTablero, b: TrabajoTablero) => number>> = {
    prioridad: [porPrioridad, porHora, porReferencia],
    hora: [porHora, porPrioridad, porReferencia],
    actualizado: [porActualizado, porPrioridad, porReferencia],
  };
  const pasos = cadenas[orden];
  return [...trabajos].sort((a, b) => {
    for (const paso of pasos) {
      const resultado = paso(a, b);
      if (resultado) return resultado;
    }
    return 0;
  });
}

export interface Grupo {
  clave: string;
  titulo: string;
  agrupacion: Agrupacion;
  trabajos: TrabajoTablero[];
  subgrupos?: Grupo[];
}

function claveDe(trabajo: TrabajoTablero, por: Agrupacion): string {
  switch (por) {
    case 'estado': return trabajo.estado;
    case 'empresa': return trabajo.empresa;
    case 'sistema': return trabajo.sistema ?? SIN;
    case 'zona': return trabajo.zona;
    case 'prioridad': return trabajo.prioridad ?? SIN;
    case 'ninguno': return 'todos';
  }
}

export function tituloGrupo(clave: string, por: Agrupacion): string {
  if (por === 'estado') return NOMBRE_ESTADO[clave as Estado] ?? clave;
  if (por === 'prioridad') return clave === SIN ? 'Sin prioridad' : NOMBRE_PRIORIDAD[clave as keyof typeof NOMBRE_PRIORIDAD] ?? clave;
  if (por === 'sistema' && clave === SIN) return 'Sin sistema';
  if (por === 'ninguno') return 'Todos los trabajos';
  return clave;
}

function ordenGrupos(claves: string[], por: Agrupacion, trabajos: readonly TrabajoTablero[]): string[] {
  if (por === 'estado') return [...ESTADOS].filter((estado) => claves.includes(estado));
  if (por === 'prioridad') return [...PRIORIDADES, SIN].filter((clave) => claves.includes(clave));
  if (por === 'zona') {
    const orden = new Map<string, number>();
    for (const trabajo of trabajos) {
      if (!orden.has(trabajo.zona)) orden.set(trabajo.zona, trabajo.zonaOrden ?? Number.POSITIVE_INFINITY);
    }
    return [...claves].sort((a, b) => (orden.get(a)! - orden.get(b)!) || comparador.compare(a, b));
  }
  return [...claves].sort((a, b) => (a === SIN ? 1 : b === SIN ? -1 : comparador.compare(a, b)));
}

/**
 * Agrupa los trabajos ya ordenados; dentro de cada grupo se conserva el orden recibido.
 * `columnasFijas` añade los estados vacíos (columnas del tablero), sin la de canceladas salvo que tenga trabajos.
 */
export function agrupar(
  trabajos: readonly TrabajoTablero[],
  por: Agrupacion,
  sub: Agrupacion = 'ninguno',
  { columnasFijas = false }: { columnasFijas?: boolean } = {},
): Grupo[] {
  const cubos = new Map<string, TrabajoTablero[]>();
  if (columnasFijas && por === 'estado') {
    for (const estado of ESTADOS) if (estado !== 'cancelada') cubos.set(estado, []);
  }
  for (const trabajo of trabajos) {
    const clave = claveDe(trabajo, por);
    const cubo = cubos.get(clave);
    if (cubo) cubo.push(trabajo);
    else cubos.set(clave, [trabajo]);
  }
  return ordenGrupos([...cubos.keys()], por, trabajos).map((clave) => {
    const delGrupo = cubos.get(clave)!;
    const grupo: Grupo = { clave, titulo: tituloGrupo(clave, por), agrupacion: por, trabajos: delGrupo };
    if (sub !== 'ninguno' && sub !== por) grupo.subgrupos = agrupar(delGrupo, sub);
    return grupo;
  });
}

/** Opciones de cada filtro con su cuenta, a partir de los trabajos de la sección. */
export function opcionesFiltro(trabajos: readonly TrabajoTablero[], campo: 'estado' | 'empresa' | 'sistema' | 'zona' | 'prioridad') {
  const cuentas = new Map<string, number>();
  for (const trabajo of trabajos) {
    const valor = claveDe(trabajo, campo);
    cuentas.set(valor, (cuentas.get(valor) ?? 0) + 1);
  }
  return ordenGrupos([...cuentas.keys()], campo, trabajos).map((valor) => ({ valor, titulo: tituloGrupo(valor, campo), cuenta: cuentas.get(valor)! }));
}
