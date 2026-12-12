import type { Intervencion, Zona } from '../contratos/index.js';
import { catalogoReglasV1, type CatalogoReglas } from './catalogo.js';
import { evaluarDecisiones, identificador, type DecisionEvaluada } from './motor.js';
import { horasPendientesDe, viaPendienteDe } from './pendientes.js';
import {
  horaDe, limitesDeNoche, MS_MINUTO, resolverIntervalo, rotuloCivil, ventanaPorDefecto,
  type IntervaloResuelto, type VentanaNocturna,
} from './tiempo.js';

export type Confianza = 'alta' | 'media' | 'baja';
const rangoConfianza: Record<Confianza, number> = { alta: 3, media: 2, baja: 1 };

/** Una intervención con un identificador estable de su origen (evento o proyección). */
export interface IntervencionConId {
  id: string;
  intervencion: Intervencion;
}

export interface TrabajoNoche {
  id: string;
  orden: string;
  numeroOrden?: string;
  numeroIot?: string;
  empresa: string;
  sistema?: string;
  tipo: Intervencion['tipo'];
  descripcion: string;
  zona: string;
  via: '1' | '2' | 'ambas' | null;
  /** Instantes civiles `AAAA-MM-DDTHH:MM`; si la hora no consta, el límite supuesto de la ventana. */
  inicio: string;
  fin: string;
  inicioConsta: boolean;
  finConsta: boolean;
  confianza: Confianza | null;
  requiereCorteTraccion: boolean | null;
  requiereEnergia: boolean | null;
  categoriaRiesgo: Confianza | null;
  /** Conflictos de este trabajo que el filtro de confianza deja fuera de la vista. */
  conflictosOcultos: number;
}

export interface ReglaAplicada {
  reglaId: string;
  tipo: string;
  severidad: 'bloquea' | 'alerta';
  decision: 'conflicto' | 'indeterminado';
  explicacion: string;
  explicacionCatalogo: string;
  parametros: Record<string, unknown>;
  /** Referencia pública de la regla en el catálogo (norma o reglamento), para mostrarla junto a «validar con el Metro». */
  fuente?: string;
  /** Confianza de esta regla: baja si queda por confirmar; media si usa horas supuestas o datos de confianza media. */
  confianza: Confianza;
  /** Datos que faltan para decidir esta regla; vacío si la regla está confirmada con datos que constan. */
  pendientes: string[];
}

export interface ConflictoNoche {
  /** Código visible y estable dentro de la noche: C-1, C-2… por hora de inicio. */
  codigo: string;
  /** Clave estable entre recargas: reglas y trabajos implicados. */
  clave: string;
  trabajos: string[];
  ordenes: string[];
  zonas: string[];
  reglas: ReglaAplicada[];
  severidad: 'bloquea' | 'alerta';
  decision: 'conflicto' | 'indeterminado';
  /** Explicación en una frase: quién, dónde, cuánto tiempo y qué dato falta si queda por confirmar. */
  frase: string;
  desde: string;
  hasta: string;
  /** Si la hora de cada extremo de la franja consta; si no, sale de la ventana nocturna y la franja es estimada. */
  desdeConsta: boolean;
  hastaConsta: boolean;
  minutos: number;
  confianza: Confianza;
  pendientes: string[];
}

export interface FiltrosNoche {
  empresas?: readonly string[];
  zonas?: readonly string[];
  /** Confianza mínima del conflicto. Por defecto `alta`. */
  confianza?: Confianza;
  /** Muestra decisiones pendientes aunque queden por debajo de la confianza mínima. */
  soloPendientes?: boolean;
}

export interface Noche {
  fecha: string;
  noches: string[];
  ventana: VentanaNocturna;
  /** Cierre y apertura de esta noche y el eje horario visible (horas completas). */
  cierre: string;
  apertura: string;
  ejeDesde: string;
  ejeHasta: string;
  zonas: Zona[];
  empresas: string[];
  trabajos: TrabajoNoche[];
  conflictos: ConflictoNoche[];
  versionCatalogo: number;
  resumen: {
    trabajos: number;
    trabajosVisibles: number;
    empresas: number;
    conflictos: number;
    bloquean: number;
    porVerificar: number;
    /** Conflictos por confirmar (falta un dato) en la noche, estén o no ocultos por el filtro de confianza. */
    porConfirmar: number;
    ocultosPorConfianza: number;
    horaNoConsta: number;
  };
}

export interface OpcionesNoche {
  fecha?: string;
  /** Fecha civil de hoy para elegir la noche por defecto; la pone quien llama (el dominio no lee el reloj). */
  hoy?: string;
  ventana?: VentanaNocturna;
  catalogo?: CatalogoReglas;
  /** Catálogo de zonas de la línea. Se completa con las zonas de los trabajos de la noche; sin catálogo, el eje son solo esas. */
  zonas?: readonly Zona[];
  filtros?: FiltrosNoche;
}

const MS_HORA = 60 * MS_MINUTO;
const prioridadRegla: Record<string, number> = { 'traccion-energia': 0, 'invade-apertura': 1, proximidad: 2 };

/** Conjunción «y» con eufonía: «e» ante palabras que suenan /i/ (IOT, Interestación, hilo). */
export function conY(siguiente: string): string {
  const inicio = siguiente.slice(0, 3).normalize('NFD').replace(/\p{M}/gu, '');
  return /^(i|hi(?!e))/i.test(inicio) ? 'e' : 'y';
}

/** Elige la noche por defecto: la de hoy si tiene trabajos, si no la siguiente con trabajos, si no la última. */
export function elegirNoche(noches: readonly string[], hoy?: string): string | undefined {
  if (!noches.length) return undefined;
  if (!hoy) return noches[0];
  return noches.find((noche) => noche >= hoy) ?? noches.at(-1);
}

function ordenarZonas(catalogo: readonly Zona[], deTrabajos: Iterable<Zona>): Zona[] {
  const porCodigo = new Map<string, Zona>();
  for (const zona of catalogo) porCodigo.set(zona.codigo, zona);
  for (const zona of deTrabajos) if (!porCodigo.has(zona.codigo)) porCodigo.set(zona.codigo, zona);
  return [...porCodigo.values()].sort((a, b) => a.ordenLineal - b.ordenLineal || a.codigo.localeCompare(b.codigo));
}

function confianzaDeTrabajo(trabajo: TrabajoNoche): Confianza {
  if (trabajo.confianza === 'baja') return 'baja';
  if (trabajo.confianza === 'media' || !trabajo.inicioConsta || !trabajo.finConsta) return 'media';
  return 'alta';
}

/** Confianza de una decisión del motor: baja si queda por verificar o algún dato es de confianza baja. */
export function confianzaDeIntervenciones(intervenciones: readonly Intervencion[], decision: 'conflicto' | 'indeterminado'): Confianza {
  if (decision === 'indeterminado' || intervenciones.some((intervencion) => intervencion.confianza === 'baja')) return 'baja';
  const supuesta = intervenciones.some((intervencion) => intervencion.confianza === 'media' || !intervencion.inicio.hora || !intervencion.fin?.hora);
  return supuesta ? 'media' : 'alta';
}

export function cumpleConfianza(confianza: Confianza, minima: Confianza): boolean {
  return rangoConfianza[confianza] >= rangoConfianza[minima];
}

function minimo(a: Confianza, b: Confianza): Confianza {
  return rangoConfianza[a] <= rangoConfianza[b] ? a : b;
}

function maximo(a: Confianza, b: Confianza): Confianza {
  return rangoConfianza[a] >= rangoConfianza[b] ? a : b;
}

/** Horas que no constan de los trabajos implicados, inicio antes que fin. */
function horasPendientes(trabajos: readonly TrabajoNoche[]): string[] {
  return trabajos.flatMap((trabajo) => horasPendientesDe(trabajo.orden, trabajo));
}

/**
 * Datos que faltan para decidir una regla, sacados de la misma evidencia que la regla usó: horas supuestas,
 * la vía si la regla quedó por confirmar por ella, y el corte o la energía que no constan frente al otro trabajo.
 */
function pendientesDeRegla(regla: Pick<ReglaAplicada, 'tipo' | 'decision'>, trabajos: readonly TrabajoNoche[]): string[] {
  // Un R04 confirmado solo usa la hora de fin, que consta: el inicio supuesto no le falta para decidir.
  const usaHoras = !(regla.tipo === 'invade-apertura' && regla.decision === 'conflicto');
  const pendientes = usaHoras ? horasPendientes(trabajos) : [];
  if (regla.decision === 'indeterminado' && regla.tipo !== 'invade-apertura') {
    for (const trabajo of trabajos) if (trabajo.via === null) pendientes.push(viaPendienteDe(trabajo.orden));
  }
  if (regla.decision === 'indeterminado' && regla.tipo === 'traccion-energia') {
    for (const [x, y] of [[trabajos[0], trabajos[1]], [trabajos[1], trabajos[0]]] as const) {
      if (!x || !y) continue;
      if (x.requiereCorteTraccion === null && y.requiereEnergia === true) pendientes.push(`si ${x.orden} requiere corte de tracción`);
      if (x.requiereCorteTraccion === true && y.requiereEnergia === null) pendientes.push(`si ${y.orden} requiere energía`);
    }
  }
  for (const trabajo of trabajos) if (trabajo.confianza === 'baja') pendientes.push(`confirmar los datos de ${trabajo.orden} (confianza baja)`);
  return [...new Set(pendientes)];
}

const asuntoDeRegla: Record<string, string> = {
  proximidad: 'el solape en la misma vía',
  'traccion-energia': 'el corte de tracción frente a energía',
  'invade-apertura': 'la restitución antes de la apertura',
};

/** «falta la hora de…» o «falta saber si…», según cómo empiece el dato pendiente. */
function falta(pendientes: readonly string[]): string {
  return pendientes.map((pendiente) => (pendiente.startsWith('si ') ? `saber ${pendiente}` : pendiente)).join(' y ');
}

function textoVia(via: '1' | '2' | 'ambas'): string {
  return via === 'ambas' ? 'ambas vías' : `vía ${via}`;
}

function nombreZona(zonas: ReadonlyMap<string, Zona>, codigo: string): string {
  return zonas.get(codigo)?.nombre ?? codigo;
}

/** Franja de tiempo de un conflicto y si constan sus extremos. */
interface Franja {
  desde: number;
  hasta: number;
  desdeConsta: boolean;
  hastaConsta: boolean;
}

function redactarFrase(reglas: readonly ReglaAplicada[], trabajos: readonly TrabajoNoche[], zonas: ReadonlyMap<string, Zona>, franja: Franja): string {
  const principal = reglas[0]!;
  if (principal.tipo === 'proximidad' && principal.decision === 'indeterminado') {
    return principal.explicacion;
  }
  const { desde, hasta, desdeConsta, hastaConsta } = franja;
  const minutos = Math.round((hasta - desde) / MS_MINUTO);
  const estimado = !desdeConsta || !hastaConsta;
  // Las horas que salen de la ventana nocturna se nombran como supuestas donde se leen.
  const duracion = estimado ? `unos ${minutos} min estimados` : `${minutos} min`;
  const horas = `${horaDe(desde)}${desdeConsta ? '' : ' supuesta'}–${horaDe(hasta)}${hastaConsta ? '' : ' supuesta'}`;
  const [a, b] = trabajos;
  let frase: string;
  if (principal.tipo === 'invade-apertura' && a) {
    const apertura = String(principal.parametros.apertura_aplicada ?? '');
    frase = principal.decision === 'indeterminado'
      ? `No consta a qué hora termina ${a.orden} en ${nombreZona(zonas, a.zona)}: confirma que la vía queda libre antes de la apertura de las ${apertura}.`
      : `${a.orden} termina a las ${horaDe(Date.parse(`${a.fin}:00Z`))} en ${nombreZona(zonas, a.zona)}, después del límite para la apertura de las ${apertura}.`;
    return frase;
  }
  if (a && b) {
    const mismaZona = a.zona === b.zona;
    const lugar = mismaZona ? ` en ${nombreZona(zonas, a.zona)}` : '';
    const sujetoA = mismaZona ? a.orden : `${a.orden} en ${nombreZona(zonas, a.zona)}`;
    const sujetoB = mismaZona ? b.orden : `${b.orden} en ${nombreZona(zonas, b.zona)}, zona contigua,`;
    if (principal.tipo === 'traccion-energia' && principal.decision === 'conflicto') {
      const corte = a.requiereCorteTraccion === true && b.requiereEnergia === true ? a : b;
      const energia = corte === a ? b : a;
      frase = mismaZona
        ? `${corte.orden} pide corte de tracción mientras ${energia.orden} necesita energía${lugar} durante ${duracion} (${horas}).`
        : `${corte.orden} pide corte de tracción en ${nombreZona(zonas, corte.zona)} mientras ${energia.orden} necesita energía en ${nombreZona(zonas, energia.zona)}, zona contigua, durante ${duracion} (${horas}).`;
    } else {
      const via = a.via && b.via ? (a.via === b.via ? `, ${textoVia(a.via)}` : `, ${textoVia(a.via)} frente a ${textoVia(b.via)}`) : '';
      frase = `${sujetoA} ${conY(b.orden)} ${sujetoB} coinciden ${duracion}${lugar} (${horas})${via}.`;
    }
  } else {
    frase = principal.explicacion;
  }
  const horasQueFaltan = horasPendientes(trabajos);
  if (estimado && horasQueFaltan.length) {
    frase = `${frase} ${horasQueFaltan.length > 1 ? 'Horas supuestas' : 'Hora supuesta'} con la ventana nocturna: falta ${falta(horasQueFaltan)}.`;
  }
  const sinHoras = (regla: ReglaAplicada) => regla.pendientes.filter((pendiente) => !horasQueFaltan.includes(pendiente));
  if (principal.decision === 'indeterminado') {
    const [dato] = sinHoras(principal);
    if (dato) frase = `${frase} Falta un dato: ${dato}.`;
  }
  for (const regla of reglas.slice(1)) {
    const datos = sinHoras(regla);
    if (regla.decision === 'indeterminado' && principal.decision === 'conflicto' && datos.length) {
      frase = `${frase} Por confirmar ${asuntoDeRegla[regla.tipo] ?? regla.reglaId}: falta ${falta(datos)}.`;
    }
  }
  return frase;
}

function aTrabajo(id: string, intervencion: Intervencion, intervalo: IntervaloResuelto, posicion: number): TrabajoNoche {
  const trabajo: TrabajoNoche = {
    id,
    orden: identificador(intervencion, posicion),
    empresa: intervencion.empresa,
    tipo: intervencion.tipo,
    descripcion: intervencion.descripcion,
    zona: intervencion.zona.codigo,
    via: intervencion.via ?? null,
    inicio: rotuloCivil(intervalo.inicio),
    fin: rotuloCivil(intervalo.fin),
    inicioConsta: intervalo.inicioConsta,
    finConsta: intervalo.finConsta,
    confianza: intervencion.confianza ?? null,
    requiereCorteTraccion: intervencion.requiereCorteTraccion ?? null,
    requiereEnergia: intervencion.requiereEnergia ?? null,
    categoriaRiesgo: intervencion.categoriaRiesgo ?? null,
    conflictosOcultos: 0,
  };
  if (intervencion.numeroOrden) trabajo.numeroOrden = intervencion.numeroOrden;
  if (intervencion.numeroIot) trabajo.numeroIot = intervencion.numeroIot;
  if (intervencion.sistema) trabajo.sistema = intervencion.sistema;
  return trabajo;
}

/** Agrupa las decisiones del motor por conjunto de trabajos: un par con R01 y R02 es un solo conflicto. */
function agrupar(decisiones: readonly DecisionEvaluada[]): Array<{ indices: number[]; decisiones: DecisionEvaluada[] }> {
  const grupos = new Map<string, { indices: number[]; decisiones: DecisionEvaluada[] }>();
  for (const decision of decisiones) {
    const indices = [...decision.indices].sort((a, b) => a - b);
    const clave = `${indices.join('|')}#${decision.conflicto.tipo === 'invade-apertura' ? 'apertura' : 'par'}`;
    const grupo = grupos.get(clave) ?? { indices, decisiones: [] };
    grupo.decisiones.push(decision);
    grupos.set(clave, grupo);
  }
  return [...grupos.values()];
}

/**
 * Compone la noche: trabajos de la fecha elegida, eje de zonas por `ordenLineal`, conflictos
 * agrupados y explicados en una frase. Los filtros solo deciden qué se muestra: la evaluación
 * siempre usa todos los trabajos de la noche, porque un choque con otra empresa sigue existiendo.
 */
export function componerNoche(fuente: readonly IntervencionConId[], opciones: OpcionesNoche = {}): Noche {
  const ventana = opciones.ventana ?? ventanaPorDefecto;
  const catalogo = opciones.catalogo ?? catalogoReglasV1;
  const intervalos = fuente.map(({ intervencion }) => resolverIntervalo(intervencion, ventana));
  const noches = [...new Set(intervalos.map(({ noche }) => noche))].sort();
  const fecha = opciones.fecha ?? elegirNoche(noches, opciones.hoy) ?? opciones.hoy ?? '1970-01-01';
  const posiciones = intervalos.flatMap((intervalo, posicion) => (intervalo.noche === fecha ? [posicion] : []));
  const zonas = ordenarZonas(opciones.zonas ?? [], posiciones.map((posicion) => fuente[posicion]!.intervencion.zona));
  const zonasPorCodigo = new Map(zonas.map((zona) => [zona.codigo, zona]));
  const fuenteDeRegla = new Map(catalogo.reglas.map((regla) => [regla.id, regla.fuente.referencia]));
  posiciones.sort((x, y) => intervalos[x]!.inicio - intervalos[y]!.inicio || x - y);
  const delaNoche = posiciones.map((posicion) => fuente[posicion]!);
  const trabajos = posiciones.map((posicion) => aTrabajo(fuente[posicion]!.id, fuente[posicion]!.intervencion, intervalos[posicion]!, posicion));
  const decisiones = evaluarDecisiones(delaNoche.map(({ intervencion }) => intervencion), [], catalogo, { ventana });

  const conflictos: ConflictoNoche[] = agrupar(decisiones).map(({ indices, decisiones: propias }) => {
    const implicados = indices.map((indice) => trabajos[indice]!);
    const confianzaDeDatos = implicados.map(confianzaDeTrabajo).reduce(minimo, 'alta' as Confianza);
    // Para R04 confirmado solo cuenta la confianza declarada del trabajo, no sus horas supuestas.
    const confianzaDeclarada = implicados.map((trabajo) => trabajo.confianza ?? 'alta').reduce(minimo, 'alta' as Confianza);
    const reglas: ReglaAplicada[] = propias.map(({ conflicto }) => {
      const decision = conflicto.decision ?? 'conflicto';
      return {
        reglaId: conflicto.reglaId,
        tipo: conflicto.tipo,
        severidad: conflicto.severidad ?? 'alerta',
        decision,
        explicacion: conflicto.explicacion,
        explicacionCatalogo: conflicto.explicacionCatalogo ?? conflicto.explicacion,
        parametros: conflicto.parametros ?? {},
        ...(fuenteDeRegla.has(conflicto.reglaId) ? { fuente: fuenteDeRegla.get(conflicto.reglaId) } : {}),
        confianza: decision === 'indeterminado' ? 'baja' : conflicto.tipo === 'invade-apertura' ? confianzaDeclarada : confianzaDeDatos,
        pendientes: pendientesDeRegla({ tipo: conflicto.tipo, decision }, implicados),
      };
    });
    if (reglas.length > 1) {
      reglas.sort((x, y) => (x.decision === y.decision ? 0 : x.decision === 'conflicto' ? -1 : 1)
        || (prioridadRegla[x.tipo] ?? 9) - (prioridadRegla[y.tipo] ?? 9) || x.reglaId.localeCompare(y.reglaId));
    }
    let desde = propias[0]!.desde;
    let hasta = propias[0]!.hasta;
    for (const propia of propias) {
      if (propia.desde < desde) desde = propia.desde;
      if (propia.hasta > hasta) hasta = propia.hasta;
    }
    // Decisión, severidad y confianza salen de la misma evidencia: las reglas que sostienen la decisión.
    const decision = reglas.some((regla) => regla.decision === 'conflicto') ? 'conflicto' : 'indeterminado';
    const decisivas = reglas.filter((regla) => regla.decision === decision);
    const esApertura = reglas[0]!.tipo === 'invade-apertura';
    const unico = implicados[0]!;
    const franja: Franja = {
      desde,
      hasta,
      // En R04 la franja empieza en el límite de restitución (configuración) salvo que el trabajo empiece después.
      desdeConsta: esApertura ? unico.inicioConsta || desde > Date.parse(`${unico.inicio}:00Z`) : implicados.every((trabajo) => trabajo.inicioConsta),
      hastaConsta: implicados.every((trabajo) => trabajo.finConsta),
    };
    return {
      codigo: '',
      clave: `${reglas.map((regla) => regla.reglaId).sort().join('+')}:${implicados.map((trabajo) => trabajo.id).join('+')}`,
      trabajos: implicados.map((trabajo) => trabajo.id),
      ordenes: implicados.map((trabajo) => trabajo.orden),
      zonas: [...new Set(implicados.map((trabajo) => trabajo.zona))],
      reglas,
      severidad: decisivas.some((regla) => regla.severidad === 'bloquea') ? 'bloquea' : 'alerta',
      decision,
      frase: redactarFrase(reglas, implicados, zonasPorCodigo, franja),
      desde: rotuloCivil(desde),
      hasta: rotuloCivil(hasta),
      desdeConsta: franja.desdeConsta,
      hastaConsta: franja.hastaConsta,
      minutos: Math.round((hasta - desde) / MS_MINUTO),
      confianza: decisivas.map((regla) => regla.confianza).reduce(maximo),
      pendientes: [...new Set(reglas.flatMap((regla) => regla.pendientes))],
    };
  });
  conflictos.sort((a, b) => a.desde.localeCompare(b.desde) || a.clave.localeCompare(b.clave));
  conflictos.forEach((conflicto, posicion) => { conflicto.codigo = `C-${posicion + 1}`; });

  const filtros = opciones.filtros ?? {};
  const confianzaMinima = filtros.confianza ?? 'alta';
  const empresas = filtros.empresas?.length ? new Set(filtros.empresas) : undefined;
  const zonasFiltro = filtros.zonas?.length ? new Set(filtros.zonas) : undefined;
  const pasaFiltro = (trabajo: TrabajoNoche) => (!empresas || empresas.has(trabajo.empresa)) && (!zonasFiltro || zonasFiltro.has(trabajo.zona));
  const porId = new Map(trabajos.map((trabajo) => [trabajo.id, trabajo]));
  const coincidentes = conflictos.filter((conflicto) => conflicto.trabajos.some((id) => pasaFiltro(porId.get(id)!)));
  const quedaAlgoPorConfirmar = (conflicto: ConflictoNoche) => conflicto.reglas.some((regla) => regla.decision === 'indeterminado');
  const pasaVista = filtros.soloPendientes
    ? quedaAlgoPorConfirmar
    : (conflicto: ConflictoNoche) => cumpleConfianza(conflicto.confianza, confianzaMinima);
  const visibles = coincidentes.filter(pasaVista);
  for (const oculto of coincidentes) {
    if (pasaVista(oculto)) continue;
    for (const id of oculto.trabajos) porId.get(id)!.conflictosOcultos += 1;
  }
  const idsEnConflictoVisible = new Set(visibles.flatMap((conflicto) => conflicto.trabajos));
  const trabajosVisibles = trabajos.filter((trabajo) => pasaFiltro(trabajo) || idsEnConflictoVisible.has(trabajo.id));

  const limites = limitesDeNoche(fecha, ventana);
  const desdeEje = Math.min(limites.cierre, ...trabajos.map((trabajo) => Date.parse(`${trabajo.inicio}:00Z`)));
  const hastaEje = Math.max(limites.apertura + 30 * MS_MINUTO, ...trabajos.map((trabajo) => Date.parse(`${trabajo.fin}:00Z`)));

  return {
    fecha,
    noches,
    ventana,
    cierre: rotuloCivil(limites.cierre),
    apertura: rotuloCivil(limites.apertura),
    ejeDesde: rotuloCivil(Math.floor(desdeEje / MS_HORA) * MS_HORA),
    ejeHasta: rotuloCivil(Math.ceil(hastaEje / MS_HORA) * MS_HORA),
    zonas,
    empresas: [...new Set(trabajos.map((trabajo) => trabajo.empresa))].sort((a, b) => a.localeCompare(b, 'es')),
    trabajos: trabajosVisibles,
    conflictos: visibles,
    versionCatalogo: catalogo.version,
    resumen: {
      trabajos: trabajos.length,
      trabajosVisibles: trabajosVisibles.length,
      empresas: new Set(trabajos.map((trabajo) => trabajo.empresa)).size,
      conflictos: visibles.length,
      bloquean: visibles.filter((conflicto) => conflicto.severidad === 'bloquea' && conflicto.decision === 'conflicto').length,
      porVerificar: visibles.filter(quedaAlgoPorConfirmar).length,
      porConfirmar: coincidentes.filter(quedaAlgoPorConfirmar).length,
      ocultosPorConfianza: filtros.soloPendientes ? 0 : coincidentes.length - visibles.length,
      horaNoConsta: trabajos.filter((trabajo) => !trabajo.inicioConsta || !trabajo.finConsta).length,
    },
  };
}
