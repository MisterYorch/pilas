import { IntervencionSchema, type Actividad, type ItemChecklist, type Zona } from '../contratos/index.js';
import { aviso, clave, error, leerActividad, leerItem, leerPlan, leerZona, type Fila } from './filas.js';
import { filasDe } from './hojas.js';
import { nombresHojas, type Hoja, type HojaExcel } from './libro.js';
import type { Informe } from './protocolo.js';
import { resolverTiempo, type ConfigImportacion, type PlanResuelto } from './tiempo.js';
import { conRequisitosDeSeguridad } from '../inspeccion/index.js';
import { agruparPuntosPorActividad, claveActividad, indexarActividades, vincularPunto, type ItemChecklistCatalogo } from './catalogo-actividades.js';

export { LibroInvalido, leerLibro, limiteArchivo } from './libro.js';
export { horaCivil } from './filas.js';
export {
  agruparPuntosPorActividad, claveActividad, claveCatalogo, indexarActividades,
  ItemChecklistCatalogoSchema, vincularPunto, type ItemChecklistCatalogo,
} from './catalogo-actividades.js';
export type { HojaExcel, ConfigImportacion, PlanResuelto };
export const versionValidador = '1.1.0';
export const columnasAlias = { orden: 'numero_orden', aviso: 'numero_aviso', iot: 'numero_iot' } as const;
export type TipoAlias = keyof typeof columnasAlias;

export interface CatalogoImportacion {
  zonas: Zona[];
  actividades: Actividad[];
  checklist: ItemChecklistCatalogo[];
}

export interface PlanVigente {
  version: number;
  estado: string;
  planResuelto: PlanResuelto;
  checklist: ItemChecklist[];
}

export interface ContextoImportacion {
  catalogo: CatalogoImportacion;
  aliases: ReadonlyMap<string, string>;
  planes: ReadonlyMap<string, PlanVigente>;
}

export interface PlanImportado extends PlanResuelto {
  aliases: Array<{ empresa: string; tipo: TipoAlias; valor: string }>;
  idVigente?: string;
  versionBase: number;
  checklist: ItemChecklist[];
}

export interface ValidacionImportacion {
  filas: Array<Fila & { posicion: number }>;
  resumen: Informe['resumen'];
  catalogo: CatalogoImportacion;
  observadas: Record<string, unknown>;
}

type Candidata<T> = { fila: Fila; valor: T };

export const claveAlias = (empresa: string, tipo: string, valor: string) => JSON.stringify([empresa, tipo, valor]);
const claveItem = (actividad: string, orden: number) => JSON.stringify([actividad, orden]);
const claveDeActividad = ({ empresa, codigo }: Actividad) => claveActividad(empresa, codigo);

export function canonico(valor: unknown): string {
  return JSON.stringify(valor, (_clave: string, elemento: unknown) => {
    if (typeof elemento !== 'object' || elemento === null || Array.isArray(elemento)) return elemento;
    return Object.fromEntries(Object.entries(elemento).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  });
}

function duplicadas<T>(
  candidatas: Candidata<T>[],
  claves: (valor: T) => Array<[string, string | null]>,
) {
  const grupos = new Map<string, Array<{ fila: Fila; columna: string | null }>>();
  for (const { fila, valor } of candidatas) {
    if (fila.decision === 'invalida') continue;
    for (const [clave, columna] of claves(valor)) {
      const grupo = grupos.get(clave) ?? [];
      grupo.push({ fila, columna });
      grupos.set(clave, grupo);
    }
  }
  for (const grupo of grupos.values()) {
    if (grupo.length < 2) continue;
    for (const { fila, columna } of grupo) {
      if (fila.avisos.some(({ codigo }) => codigo === 'ID_DUPLICADO')) continue;
      error(fila, 'ID_DUPLICADO', columna, 'El identificador está repetido en el libro.', 'Conserva una sola fila para cada identificador.');
    }
  }
}

function comoMapa<T>(valores: T[], obtenerClave: (valor: T) => string): Map<string, T> {
  return new Map(valores.map((valor) => [obtenerClave(valor), valor]));
}

function contextoCatalogo<T>(
  base: ReadonlyMap<string, T>,
  candidatas: Candidata<T>[],
  obtenerClave: (valor: T) => string,
  hoja: Hoja,
  observadas: Record<string, unknown>,
) {
  const catalogo = new Map(base);
  for (const { fila, valor } of candidatas) {
    if (fila.decision === 'invalida') continue;
    const key = obtenerClave(valor);
    const previo = base.get(key);
    observadas[`${hoja}:${key}`] = previo ?? null;
    fila.normalizada = valor;
    if (canonico(previo) === canonico(valor)) fila.decision = 'sin_cambio';
    else catalogo.set(key, valor);
  }
  return catalogo;
}

function resolverZonas(candidatas: Candidata<Zona>[], base: ReadonlyMap<string, Zona>) {
  const pendientes = comoMapa(candidatas.filter(({ fila }) => fila.decision !== 'invalida'), ({ valor }) => clave(valor.codigo));
  const referencias = new Map<string, string[]>();
  const alcanza = (codigo: string) => pendientes.get(codigo)?.valor ?? base.get(codigo);
  const enCola: string[] = [];
  function rechazar(codigo: string, columna: string, mensaje: string) {
    const candidata = pendientes.get(codigo);
    if (!candidata) return;
    pendientes.delete(codigo);
    error(candidata.fila, 'ZONA_INEXISTENTE', columna, mensaje, 'Corrige la referencia en la hoja zonas y vuelve a cargar.');
    if (!base.has(codigo)) enCola.push(codigo);
  }

  for (const [codigo, { valor }] of pendientes) {
    const relacionadas = [...(valor.adyacentes ?? [])];
    if (valor.estacionPadre) relacionadas.push(valor.estacionPadre);
    for (const relacionada of relacionadas) {
      const key = clave(relacionada);
      const dependientes = referencias.get(key) ?? [];
      dependientes.push(codigo);
      referencias.set(key, dependientes);
      if (!alcanza(key)) {
        rechazar(codigo, relacionada === valor.estacionPadre ? 'estacion_padre' : 'adyacentes', 'La zona de referencia no existe.');
      }
    }
  }

  const comprobadas = new Set<string>();
  for (const codigo of pendientes.keys()) {
    const camino = new Map<string, number>();
    let actual: string | undefined = codigo;
    while (actual && !comprobadas.has(actual) && !camino.has(actual)) {
      camino.set(actual, camino.size);
      const padre: string | undefined = alcanza(actual)?.estacionPadre;
      actual = padre ? clave(padre) : undefined;
    }
    if (actual && camino.has(actual)) {
      for (const afectada of [...camino.keys()].slice(camino.get(actual))) {
        const candidata = pendientes.get(afectada);
        if (!candidata) continue;
        pendientes.delete(afectada);
        error(candidata.fila, 'CICLO_DE_ZONAS', 'estacion_padre', 'La relación de zonas forma un ciclo.', 'Elige un padre que no dependa de esta zona.');
        if (!base.has(afectada)) enCola.push(afectada);
      }
    }
    for (const visitada of camino.keys()) comprobadas.add(visitada);
  }

  for (const ausente of enCola) {
    for (const codigo of referencias.get(ausente) ?? []) {
      const zona = pendientes.get(codigo)?.valor;
      const columna = zona?.estacionPadre && clave(zona.estacionPadre) === ausente ? 'estacion_padre' : 'adyacentes';
      rechazar(codigo, columna, 'La zona de referencia fue rechazada.');
    }
  }
}

function planComparable(plan: PlanResuelto) {
  const { entrada } = plan;
  return {
    zona: plan.zona, inicioUtc: plan.inicioUtc, finUtc: plan.finUtc, supuestos: plan.supuestos,
    entrada: {
      ...entrada, empresa: clave(entrada.empresa),
      numeroOrden: entrada.numeroOrden ? clave(entrada.numeroOrden) : undefined,
      numeroAviso: entrada.numeroAviso ? clave(entrada.numeroAviso) : undefined,
      numeroIot: entrada.numeroIot ? clave(entrada.numeroIot) : undefined,
    },
  };
}

export function validarLibro(
  datos: HojaExcel[], contexto: ContextoImportacion, config: ConfigImportacion = {},
): ValidacionImportacion {
  const observadas: Record<string, unknown> = {};
  const filasPorHoja = new Map(datos.map((hoja) => [hoja.nombre, filasDe(hoja)]));
  const zonasBase = comoMapa(contexto.catalogo.zonas, (zona) => clave(zona.codigo));
  const actividadesBase = comoMapa(contexto.catalogo.actividades, claveDeActividad);

  function candidatas<T>(hoja: Hoja, convertir: (fila: Fila, datos: Parameters<typeof leerZona>[1]) => T | undefined) {
    return (filasPorHoja.get(hoja) ?? []).flatMap(({ fila, datos }) => {
      if (fila.decision !== 'valida') return [];
      const valor = convertir(fila, datos);
      return valor !== undefined ? [{ fila, valor }] : [];
    });
  }
  const zonas = candidatas('zonas', leerZona);
  duplicadas(zonas, (zona) => [[clave(zona.codigo), 'codigo']]);
  resolverZonas(zonas, zonasBase);
  const zonasFinal = contextoCatalogo(zonasBase, zonas, (zona) => clave(zona.codigo), 'zonas', observadas);
  const zonasFallidas = new Set(zonas.filter(({ fila }) => fila.decision === 'invalida').map(({ valor }) => clave(valor.codigo)));
  const actividades = candidatas('actividades', leerActividad);
  duplicadas(actividades, (actividad) => [[claveDeActividad(actividad), 'codigo']]);
  const actividadesFinal = contextoCatalogo(actividadesBase, actividades, claveDeActividad, 'actividades', observadas);
  const actividadesFallidas = new Set(actividades.filter(({ fila }) => fila.decision === 'invalida').map(({ valor }) => claveDeActividad(valor)));
  const indiceFinal = indexarActividades(actividadesFinal.values());

  function buscar<T>(
    fila: Fila, key: string, columna: string, hoja: 'zonas' | 'actividades',
    mapa: ReadonlyMap<string, T>, rechazadas: ReadonlySet<string>,
  ) {
    const valor = mapa.get(key);
    observadas[`referencia:${hoja}:${key}`] = valor ?? null;
    if (valor === undefined) {
      error(fila, hoja === 'zonas' ? 'ZONA_INEXISTENTE' : 'ACTIVIDAD_INEXISTENTE', columna,
        hoja === 'zonas' ? 'La zona indicada no existe.' : 'La actividad indicada no existe.',
        `Usa un código de la hoja ${hoja} o añade el registro a esa hoja.`);
    } else if (rechazadas.has(key)) {
      aviso(fila, 'REFERENCIA_VIGENTE', columna, 'La actualización de la referencia fue rechazada.', 'Se conserva el valor que ya estaba en el catálogo.');
    }
    return valor;
  }

  function buscarActividad(fila: Fila, empresa: string, codigo: string) {
    const key = claveActividad(empresa, codigo);
    if (!actividadesFinal.has(key) && indiceFinal.porCodigo.has(clave(codigo))) {
      observadas[`referencia:actividades:${key}`] = null;
      error(fila, 'ACTIVIDAD_DE_OTRA_EMPRESA', 'codigo_actividad', 'La actividad no pertenece a la empresa de la intervención.',
        'Usa un código de actividad de la misma empresa.');
      return;
    }
    return buscar(fila, key, 'codigo_actividad', 'actividades', actividadesFinal, actividadesFallidas);
  }

  for (const { fila, valor } of zonas) {
    if (fila.decision === 'invalida') continue;
    if (valor.estacionPadre) buscar(fila, clave(valor.estacionPadre), 'estacion_padre', 'zonas', zonasFinal, zonasFallidas);
    for (const codigo of valor.adyacentes ?? []) buscar(fila, clave(codigo), 'adyacentes', 'zonas', zonasFinal, zonasFallidas);
  }

  const indiceBase = indexarActividades(contexto.catalogo.actividades);
  const itemsBase = new Map<string, ItemChecklistCatalogo>();
  const itemsSinVinculo: ItemChecklistCatalogo[] = [];
  for (const item of contexto.catalogo.checklist) {
    const vinculo = vincularPunto(item, indiceBase);
    if (!vinculo) {
      // Un punto histórico sin origen verificable nunca adquiere dueño al añadir una actividad.
      if (!vincularPunto(item, indiceFinal)) itemsSinVinculo.push(item);
      continue;
    }
    const { actividad } = vinculo;
    // Conserva al dueño conocido si la nueva versión incorpora otra empresa con el mismo código.
    const base = !item.empresa && indiceFinal.porCodigo.get(clave(actividad.codigo)) === null
      ? { ...item, empresa: actividad.empresa } : item;
    itemsBase.set(claveItem(claveDeActividad(actividad), item.orden), base);
  }

  const items = candidatas('checklist', leerItem).flatMap(({ fila, valor }) => {
    const codigo = clave(valor.codigoActividad);
    const unica = indiceFinal.porCodigo.get(codigo);
    if (valor.empresa === undefined && unica == null) {
      observadas[`referencia:actividades:codigo:${codigo}`] = unica ?? null;
      if (unica === null) {
        error(fila, 'ACTIVIDAD_AMBIGUA', 'empresa', 'Varias empresas usan este código de actividad.',
          'Indica en la columna empresa a quién pertenece el punto.');
      } else {
        error(fila, 'ACTIVIDAD_INEXISTENTE', 'codigo_actividad', 'La actividad indicada no existe.',
          'Usa un código de la hoja actividades o añade el registro a esa hoja.');
      }
      return [];
    }
    const actividad = buscarActividad(fila, valor.empresa ?? unica!.empresa, valor.codigoActividad);
    if (!actividad) return [];
    const anterior = itemsBase.get(claveItem(claveDeActividad(actividad), valor.orden));
    return [{ fila, valor: {
      ...valor, empresa: valor.empresa !== undefined || anterior?.empresa !== undefined ? actividad.empresa : undefined,
    } }];
  });
  const claveDelPunto = (item: ItemChecklistCatalogo) =>
    claveItem(claveDeActividad(vincularPunto(item, indiceFinal)!.actividad), item.orden);
  duplicadas(items, (item) => [[claveDelPunto(item), 'orden']]);
  const itemsFinal = contextoCatalogo(itemsBase, items, claveDelPunto, 'checklist', observadas);
  const porActividad = agruparPuntosPorActividad(itemsFinal.values(), indiceFinal);
  for (const agrupados of porActividad.values()) agrupados.sort((a, b) => a.orden - b.orden);

  const planes: Candidata<PlanImportado>[] = [];
  // Lista de la actividad sin requisitos, para reconocer una lista histórica sellada antes de TMP-52 P2-1.
  const listaAnterior = new WeakMap<PlanImportado, ItemChecklist[]>();
  for (const { fila, datos, columnaOrden } of filasPorHoja.get('intervenciones') ?? []) {
    if (fila.decision !== 'valida') continue;
    const plan = leerPlan(fila, datos, columnaOrden);
    const zonaIndicada = plan.zona ? buscar(fila, clave(plan.zona), 'zona', 'zonas', zonasFinal, zonasFallidas) : undefined;
    const actividad = plan.empresa && plan.codigoActividad && buscarActividad(fila, plan.empresa, plan.codigoActividad);
    if (!plan.empresa || fila.decision !== 'valida') continue;
    const empresa = clave(plan.empresa);
    const aliases: PlanImportado['aliases'] = [];
    for (const [tipo, valor] of [['orden', plan.numeroOrden], ['aviso', plan.numeroAviso], ['iot', plan.numeroIot]] as const) {
      if (valor) aliases.push({ empresa, tipo, valor: clave(valor) });
    }
    const ids = new Set(aliases.flatMap(({ tipo, valor }) => {
      const key = claveAlias(empresa, tipo, valor);
      const id = contexto.aliases.get(key);
      observadas[`alias:${key}`] = id ?? null;
      return id ? [id] : [];
    }));
    const [idVigente] = ids;
    if (ids.size > 1) {
      error(fila, 'ID_DUPLICADO', columnaOrden, 'Los identificadores pertenecen a intervenciones distintas.',
        'Comprueba qué números corresponden al mismo trabajo.');
      continue;
    }
    const vigente = idVigente ? contexto.planes.get(idVigente) : undefined;
    if (idVigente) observadas[`plan:${idVigente}`] = vigente ?? null;

    const anterior = vigente?.planResuelto.entrada;
    if (plan.numeroOrden && anterior?.numeroOrden && clave(plan.numeroOrden) !== clave(anterior.numeroOrden)
      && plan.numeroAviso && contexto.aliases.has(claveAlias(empresa, 'aviso', clave(plan.numeroAviso)))
      && !contexto.aliases.has(claveAlias(empresa, 'orden', clave(plan.numeroOrden)))) {
      error(fila, 'ORDEN_NO_COINCIDE', 'numero_orden', 'Este aviso ya tiene otra orden registrada.', 'Comprueba el número de orden y el aviso relacionado.');
      continue;
    }
    if (plan.numeroOrden && anterior?.numeroOrden && clave(plan.numeroOrden) === clave(anterior.numeroOrden)
      && plan.numeroAviso && anterior.numeroAviso && clave(plan.numeroAviso) !== clave(anterior.numeroAviso)) {
      aviso(fila, 'AVISO_DISTINTO', 'numero_aviso', `Esta orden ya tenía el aviso ${anterior.numeroAviso}.`,
        'Confirma que el nuevo aviso corresponde a la misma orden.');
    }
    const codigoZona = plan.zona ?? anterior?.zona;
    if (!codigoZona) {
      error(fila, plan.ubicacionOriginal ? 'UBICACION_SIN_ZONA' : 'OBLIGATORIA_VACIA', 'zona',
        plan.ubicacionOriginal ? 'Ubicación sin zona confirmada.' : 'Falta una ubicación.',
        'Añade la columna zona si falta y escribe un código de la hoja zonas.');
      continue;
    }
    const zona = zonaIndicada ?? buscar(fila, clave(codigoZona), 'zona', 'zonas', zonasFinal, zonasFallidas);
    if (!zona || fila.decision !== 'valida') continue;
    if (!plan.zona) {
      aviso(fila, 'ZONA_VIGENTE', 'zona', 'Se conserva la zona registrada para este trabajo.', 'Confirma que corresponda al reporte.');
    }
    const parsed = IntervencionSchema.safeParse({
      ...plan, zona,
      numeroOrden: plan.numeroOrden ?? anterior?.numeroOrden,
      numeroAviso: plan.numeroAviso ?? anterior?.numeroAviso,
      numeroIot: plan.numeroIot ?? anterior?.numeroIot,
      empresa: anterior?.empresa ?? plan.empresa,
      ubicacionOriginal: plan.ubicacionOriginal ?? anterior?.ubicacionOriginal,
      codigoCierre: plan.codigoCierre ?? anterior?.codigoCierre,
      referenciaChecklist: plan.referenciaChecklist ?? anterior?.referenciaChecklist,
      fuente: plan.fuente ?? anterior?.fuente,
    });
    if (!parsed.success) {
      error(fila, 'PLAN_INVALIDO', null, 'La fila no se puede convertir en una intervención.', 'Comprueba las columnas de la plantilla.');
      continue;
    }
    const { zona: zonaResuelta, ...dominio } = parsed.data;
    const resuelto = resolverTiempo({ ...dominio, zona: zonaResuelta.codigo, codigoActividad: actividad ? actividad.codigo : undefined },
      zonaResuelta, fila, config);
    const propios = actividad ? porActividad.get(claveDeActividad(actividad)) ?? [] : [];
    // La lista sellada lleva los requisitos de seguridad de la actividad como puntos críticos (TMP-52 P2-1).
    const checklist = actividad ? conRequisitosDeSeguridad(actividad, propios) : [];
    const valor = { ...resuelto, aliases, idVigente, versionBase: vigente?.version ?? 0, checklist };
    listaAnterior.set(valor, propios);
    planes.push({ fila, valor });
  }

  duplicadas(planes, (plan) => {
    const claves: Array<[string, string | null]> = plan.aliases.map(({ empresa, tipo, valor }) => [claveAlias(empresa, tipo, valor), columnasAlias[tipo]]);
    if (plan.idVigente) claves.push([`plan:${plan.idVigente}`, null]);
    return claves;
  });
  for (const { fila, valor } of planes) {
    if (fila.decision === 'invalida') continue;
    const vigente = valor.idVigente ? contexto.planes.get(valor.idVigente) : undefined;
    const aliasNuevo = valor.aliases.some(({ empresa, tipo, valor }) => !contexto.aliases.has(claveAlias(empresa, tipo, valor)));
    fila.normalizada = valor;
    // Una lista histórica sellada sin los requisitos se conserva: reimportar el mismo Excel no la cambia.
    const historica = canonico(vigente?.checklist) === canonico(listaAnterior.get(valor));
    if (vigente && !aliasNuevo && canonico(planComparable(vigente.planResuelto)) === canonico(planComparable(valor))
      && (canonico(vigente.checklist) === canonico(valor.checklist) || historica)) {
      fila.decision = 'sin_cambio';
      if (historica) fila.normalizada = { ...valor, checklist: vigente.checklist };
    } else if (vigente && vigente.estado !== 'planificada') {
      error(fila, 'PLAN_NO_EDITABLE', null, 'La intervención ya dejó la etapa de planificación.', 'Gestiona la corrección con la persona responsable de la intervención.');
    }
  }
  const filas = nombresHojas.flatMap((hoja) => (filasPorHoja.get(hoja) ?? []).map(({ fila }) => fila))
    .map((fila, indice) => ({ ...fila, posicion: indice + 1 }));
  const resumen = { validas: 0, invalidas: 0, sinCambio: 0, advertencias: 0 };
  for (const fila of filas) {
    if (fila.decision === 'valida') resumen.validas++;
    if (fila.decision === 'invalida') resumen.invalidas++;
    if (fila.decision === 'sin_cambio') resumen.sinCambio++;
    resumen.advertencias += fila.avisos.filter(({ gravedad }) => gravedad === 'advertencia').length;
  }
  return {
    filas, resumen, observadas,
    catalogo: { zonas: [...zonasFinal.values()], actividades: [...actividadesFinal.values()], checklist: [...itemsFinal.values(), ...itemsSinVinculo] },
  };
}
