/**
 * Estado de la vista del tablero, solo en el cliente (contrato del tablero, «Estado de la vista»).
 * Todo vive en la URL para volver al mismo encuadre; vista, agrupación, orden, propiedades y completados
 * se recuerdan además en localStorage como preferencia del dispositivo.
 */
import { esFecha, nocheActual as nocheOperativa } from '@compufest/dominio';
import { ESTADOS, PRIORIDADES, type Estado } from './modelo.js';

// TABLERO-INICIO (TMP-156): el Metro pidió el Tablero primero; el selector va en este orden.
export const VISTAS = ['tablero', 'lista', 'linea'] as const;
export type Vista = typeof VISTAS[number];

export const AGRUPACIONES = ['estado', 'empresa', 'sistema', 'zona', 'prioridad', 'ninguno'] as const;
export type Agrupacion = typeof AGRUPACIONES[number];

export const ORDENES = ['prioridad', 'hora', 'actualizado'] as const;
export type Orden = typeof ORDENES[number];

export const SECCIONES = ['avisos', 'mios', 'accion', 'noche', 'activos', 'planificados', 'todos'] as const;
export type Seccion = typeof SECCIONES[number];

export const NOMBRE_SECCION: Record<Seccion, string> = {
  avisos: 'Avisos',
  mios: 'Míos',
  accion: 'Necesitan mi acción',
  noche: 'Esta noche',
  activos: 'Activos',
  planificados: 'Planificados',
  todos: 'Todos',
};

/** Propiedades que la fila y la tarjeta pueden mostrar como chips. */
export const PROPIEDADES = ['referencia', 'estado', 'prioridad', 'etiquetas', 'empresa', 'zona', 'sistema', 'hora', 'actualizado', 'comentarios'] as const;
export type Propiedad = typeof PROPIEDADES[number];

/**
 * Completados (contrato del tablero, clave `completados`): qué aprobadas y canceladas se muestran según su cierre
 * (`actualizadoEn`): todas, las del último día, semana o mes, o ninguna.
 */
export const COMPLETADOS_OPCIONES = ['todos', 'dia', 'semana', 'mes', 'ninguno'] as const;
export type Completados = typeof COMPLETADOS_OPCIONES[number];
/** Días de cada ventana de completados. */
export const DIAS_COMPLETADOS: Record<'dia' | 'semana' | 'mes', number> = { dia: 1, semana: 7, mes: 30 };

/** Valor de filtro para «sin prioridad» y «sin sistema». */
export const SIN = 'sin';

export interface Filtros {
  estado: Estado[];
  empresa: string[];
  sistema: string[];
  zona: string[];
  prioridad: string[];
  conflicto: boolean;
  critico: boolean;
  /** Rango de fechas civiles (contrato, 01:55): va tal cual a `GET /v2/tablero`; sin él, la noche actual. */
  desde: string | null;
  hasta: string | null;
}

export interface EstadoVista {
  vista: Vista;
  agrupar: Agrupacion;
  sub: Agrupacion;
  orden: Orden;
  props: Propiedad[];
  completados: Completados;
  seccion: Seccion;
  filtros: Filtros;
}

export const FILTROS_VACIOS: Filtros = {
  estado: [], empresa: [], sistema: [], zona: [], prioridad: [], conflicto: false, critico: false, desde: null, hasta: null,
};

export const VISTA_INICIAL: EstadoVista = {
  vista: 'tablero',
  agrupar: 'estado',
  sub: 'ninguno',
  orden: 'prioridad',
  props: ['referencia', 'prioridad', 'etiquetas', 'empresa', 'hora'],
  // Última semana: cubre el horizonte de «Próximos 7 días» y deja ver al supervisor lo cerrado en las noches recientes.
  completados: 'semana',
  seccion: 'noche',
  filtros: FILTROS_VACIOS,
};

/**
 * Vista que vale cuando la URL no la nombra. «Míos» sigue en Lista porque así incrusta Mi turno (ADR 0011) y el alias
 * `/turno` solo añade la sección; el resto abre en Tablero (TABLERO-INICIO).
 */
export const vistaInicialDe = (seccion: Seccion): Vista => (seccion === 'mios' ? 'lista' : VISTA_INICIAL.vista);

export const DIA_MS = 86_400_000;
export const sumarDias = (civil: string, dias: number) => new Date(Date.parse(`${civil}T12:00:00Z`) + dias * DIA_MS).toISOString().slice(0, 10);

const LISTAS = ['estado', 'empresa', 'sistema', 'zona', 'prioridad'] as const;
const CLAVES_TABLERO = new Set(['vista', 'agrupar', 'sub', 'orden', 'props', 'completados', 'seccion', 'desde', 'hasta', 'noche']);
export const PARAMETRO_CARGA = 'importada';
const fecha = (valor: string | null) => esFecha(valor) ? valor : null;

export function tieneEncuadre(parametros: URLSearchParams): boolean {
  return [...parametros.keys()].some((clave) => CLAVES_TABLERO.has(clave) || clave.startsWith('f.'));
}

/** Primera noche de un rango explícito, con los mismos límites implícitos que GET /v2/tablero. */
export function primeraNocheDelRango(desde: string | null, hasta: string | null): string | null {
  return fecha(desde) ?? (esFecha(hasta) ? fecha(sumarDias(hasta, -1)) : null);
}
type ClaveLista = typeof LISTAS[number];

function uno<T extends string>(valor: string | null, opciones: readonly T[]): T | undefined {
  return valor !== null && (opciones as readonly string[]).includes(valor) ? valor as T : undefined;
}

function varios(valor: string | null): string[] {
  if (!valor) return [];
  return [...new Set(valor.split(',').map((parte) => parte.trim()).filter(Boolean))];
}

const validosDe: Partial<Record<ClaveLista, readonly string[]>> = {
  estado: ESTADOS,
  prioridad: [...PRIORIDADES, SIN],
};

/**
 * Lee la vista de la URL. Si la URL no trae ninguna clave del tablero (entrada desde la navegación), se parte de la
 * preferencia guardada; si trae alguna, lo que falta vale lo inicial, para que un enlace compartido abra igual en otro dispositivo.
 */
export function leerVista(parametros: URLSearchParams, preferencia: Partial<EstadoVista> = {}): EstadoVista {
  const conEncuadre = tieneEncuadre(parametros);
  const base = conEncuadre ? VISTA_INICIAL : { ...VISTA_INICIAL, ...preferencia };
  const filtros = { ...FILTROS_VACIOS };
  for (const clave of LISTAS) {
    const valores = varios(parametros.get(`f.${clave}`));
    const validos = validosDe[clave];
    (filtros as Record<ClaveLista, string[]>)[clave] = validos ? valores.filter((valor) => validos.includes(valor)) : valores;
  }
  filtros.conflicto = parametros.get('f.conflicto') === '1';
  filtros.critico = parametros.get('f.critico') === '1';
  filtros.desde = fecha(parametros.get('desde'));
  filtros.hasta = fecha(parametros.get('hasta'));
  const seccion = uno(parametros.get('seccion'), SECCIONES) ?? VISTA_INICIAL.seccion;
  const vista = uno(parametros.get('vista'), VISTAS) ?? (conEncuadre ? vistaInicialDe(seccion) : base.vista);
  // Un enlace con noche fija el inicio operativo, incluso cuando cambia la noche actual al mediodía.
  const noche = fecha(parametros.get('noche'));
  if (noche && noche !== primeraNocheDelRango(filtros.desde, filtros.hasta)) {
    filtros.desde = noche;
    filtros.hasta = sumarDias(noche, 1);
  }
  if (vista === 'linea') {
    // La Línea y el filtro del tablero comparten las empresas que cada uno lee de la URL.
    const empresas = parametros.getAll('empresa').filter(Boolean);
    if (empresas.length) filtros.empresa = [...new Set(empresas)];
  }
  const props = parametros.has('props')
    ? varios(parametros.get('props')).filter((p): p is Propiedad => (PROPIEDADES as readonly string[]).includes(p))
    : base.props;
  const agrupar = uno(parametros.get('agrupar'), AGRUPACIONES) ?? base.agrupar;
  const sub = uno(parametros.get('sub'), AGRUPACIONES) ?? base.sub;
  return {
    vista,
    agrupar,
    // Subagrupar por lo mismo que se agrupa no aporta nada.
    sub: sub === agrupar ? 'ninguno' : sub,
    orden: uno(parametros.get('orden'), ORDENES) ?? base.orden,
    props,
    completados: uno(parametros.get('completados'), COMPLETADOS_OPCIONES) ?? base.completados,
    seccion,
    filtros,
  };
}

/**
 * Escribe la vista en la URL sin tocar los parámetros ajenos (zona, ventana o selección de la Línea, por ejemplo).
 * En Línea escribe además `noche` y `empresa` desde el filtro del tablero, y los quita cuando el filtro se limpia.
 */
export function escribirVista(vista: EstadoVista, actuales = new URLSearchParams()): URLSearchParams {
  const salida = new URLSearchParams(actuales);
  const poner = (clave: string, valor: string, inicial: string) => {
    if (valor === inicial) salida.delete(clave);
    else salida.set(clave, valor);
  };
  const vistaInicial = vistaInicialDe(vista.seccion);
  if (actuales.has(PARAMETRO_CARGA) || actuales.get('vista') === vistaInicial) salida.set('vista', vista.vista);
  else poner('vista', vista.vista, vistaInicial);
  poner('agrupar', vista.agrupar, VISTA_INICIAL.agrupar);
  poner('sub', vista.sub, VISTA_INICIAL.sub);
  poner('orden', vista.orden, VISTA_INICIAL.orden);
  poner('props', vista.props.join(','), VISTA_INICIAL.props.join(','));
  poner('completados', vista.completados, VISTA_INICIAL.completados);
  poner('seccion', vista.seccion, VISTA_INICIAL.seccion);
  for (const clave of LISTAS) poner(`f.${clave}`, vista.filtros[clave].join(','), '');
  poner('f.conflicto', vista.filtros.conflicto ? '1' : '', '');
  poner('f.critico', vista.filtros.critico ? '1' : '', '');
  poner('desde', vista.filtros.desde ?? '', '');
  poner('hasta', vista.filtros.hasta ?? '', '');
  if (vista.vista === 'linea' || salida.has('noche')) {
    poner('noche', primeraNocheDelRango(vista.filtros.desde, vista.filtros.hasta) ?? '', '');
  }
  if (vista.vista === 'linea') {
    const actuales = salida.getAll('empresa');
    if (actuales.join('\n') !== vista.filtros.empresa.join('\n')) {
      salida.delete('empresa');
      for (const empresa of vista.filtros.empresa) salida.append('empresa', empresa);
    }
  }
  return salida;
}

/** Misma consulta aunque cambie el orden de las claves: evita reescribir la URL sin necesidad. */
export function mismaConsulta(a: URLSearchParams, b: URLSearchParams): boolean {
  const clave = (parametros: URLSearchParams) => [...parametros].map(([k, v]) => `${k}=${v}`).sort().join('&');
  return clave(a) === clave(b);
}

export function contarFiltros(filtros: Filtros): number {
  return LISTAS.reduce((total, clave) => total + filtros[clave].length, 0) + Number(filtros.conflicto) + Number(filtros.critico)
    + Number(Boolean(filtros.desde || filtros.hasta));
}

const CLAVE_PREFERENCIA = 'pilas:tablero:preferencias';
/**
 * TABLERO-INICIO: hasta la versión 2 se guardaba la vista en cada cambio, y casi siempre era la Lista inicial sin
 * haberla elegido. Línea sí era una elección inequívoca y se conserva al leer una preferencia anterior.
 */
const VERSION_PREFERENCIA = 2;
type Preferencia = Pick<EstadoVista, 'vista' | 'agrupar' | 'sub' | 'orden' | 'props' | 'completados'>;

/** Sin vista guardada vale la inicial (Tablero): la carcasa la usa para volver a Trabajos desde Línea. */
export function leerPreferencia(almacen: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Partial<Preferencia> {
  try {
    const crudo = almacen?.getItem(CLAVE_PREFERENCIA);
    if (!crudo) return { vista: VISTA_INICIAL.vista };
    const guardada = JSON.parse(crudo) as Record<string, unknown>;
    const parametros = new URLSearchParams();
    const claves = guardada.version === VERSION_PREFERENCIA || guardada.vista === 'linea'
      ? ['vista', 'agrupar', 'sub', 'orden', 'completados'] as const : ['agrupar', 'sub', 'orden', 'completados'] as const;
    for (const clave of claves) {
      if (typeof guardada[clave] === 'string') parametros.set(clave, guardada[clave]);
    }
    if (Array.isArray(guardada.props)) parametros.set('props', guardada.props.join(','));
    const leida = leerVista(parametros);
    const salida: Partial<Preferencia> = { vista: VISTA_INICIAL.vista };
    for (const clave of ['vista', 'agrupar', 'sub', 'orden', 'completados', 'props'] as const) {
      if (clave === 'props' ? parametros.has('props') : parametros.has(clave)) Object.assign(salida, { [clave]: leida[clave] });
    }
    return salida;
  } catch {
    return { vista: VISTA_INICIAL.vista };
  }
}

export function guardarPreferencia(vista: EstadoVista, almacen: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage) {
  try {
    const { vista: v, agrupar, sub, orden, props, completados } = vista;
    almacen?.setItem(CLAVE_PREFERENCIA, JSON.stringify({ version: VERSION_PREFERENCIA, vista: v, agrupar, sub, orden, props, completados }));
  } catch {
    // Sin almacenamiento (modo privado o cuota llena): la URL sigue guardando el encuadre.
  }
}


/** Noche operativa en curso (regla única del dominio: de 12:00 a 12:00 en Guayaquil). */
export function nocheActual(ahora = Date.now()): string {
  return nocheOperativa(new Date(ahora));
}

export const ATAJOS_FECHA = ['ayer', 'noche', 'semana'] as const;
export type AtajoFecha = typeof ATAJOS_FECHA[number];
export const NOMBRE_ATAJO: Record<AtajoFecha, string> = { ayer: 'Ayer', noche: 'Esta noche', semana: 'Próximos 7 días' };

/**
 * Rango de cada atajo. Contrato (01:55): la sección y el atajo «Esta noche» fijan `desde`/`hasta` a esa noche.
 * `hoy` es la noche actual que publica el servidor cuando se conoce; si no, la del reloj (12:00–12:00 GYE).
 */
export function rangoDe(atajo: AtajoFecha, hoy = nocheActual()): Pick<Filtros, 'desde' | 'hasta'> {
  if (atajo === 'ayer') return { desde: sumarDias(hoy, -1), hasta: hoy };
  if (atajo === 'semana') return { desde: hoy, hasta: sumarDias(hoy, 7) };
  return { desde: hoy, hasta: sumarDias(hoy, 1) };
}

/** Sin rango también es «Esta noche»: es la noche por defecto del contrato. */
export function atajoDe(filtros: Pick<Filtros, 'desde' | 'hasta'>, hoy = nocheActual()): AtajoFecha | null {
  if (!filtros.desde && !filtros.hasta) return 'noche';
  return ATAJOS_FECHA.find((atajo) => {
    const rango = rangoDe(atajo, hoy);
    return rango.desde === filtros.desde && rango.hasta === filtros.hasta;
  }) ?? null;
}

/** El rango es la noche actual (o no hay rango): la sección «Esta noche» puede conservarlo. */
export function esEstaNoche(filtros: Pick<Filtros, 'desde' | 'hasta'>, hoy = nocheActual()): boolean {
  return atajoDe(filtros, hoy) === 'noche';
}
