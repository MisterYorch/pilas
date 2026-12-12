import type { BusquedaAsistente, EntregaAsistente, FuentesAsistente, Lectura, NocheAsistente, PeriodoAsistente } from './fuentes.js';
import { normalizarOrden, type OrdenAsistente } from './ordenes.js';

export type EnlaceAsistente =
  | { pantalla: 'noche'; fecha?: string; conflicto?: string; trabajo?: string; zona?: string }
  | { pantalla: 'cumplimiento'; periodo: PeriodoAsistente; corte?: string }
  | { pantalla: 'entrega'; id: string; hallazgoId?: string };

type LineaAsistente = {
  texto: string; enlaces: readonly EnlaceAsistente[]; referencia?: string;
  ficha?: { id: string; descripcion?: string };
};
export type RespuestaAsistente = {
  titulo: string; lineas: LineaAsistente[]; guardadaEn?: string;
  criterio?: 'Parecido por significado' | 'Coincidencia de palabras' | 'Identificador exacto';
  avisoMetodo?: string;
  /** No hay resultado que citar: la respuesta solo orienta para volver a preguntar. */
  vacia?: true;
};
export type PasoAsistente = { rotulo: string; estado: 'pendiente' | 'en curso' | 'hecho' | 'fallo'; detalle?: string };
export type ResultadoAsistente = { pasos: readonly PasoAsistente[]; respuesta?: RespuestaAsistente };

const rotulos = {
  parte: ['Leer la noche', 'Contar críticos abiertos', 'Calcular minutos a la apertura'],
  choques: ['Leer la noche', 'Agrupar conflictos por confianza'],
  buscar: ['Consultar el índice', 'Vincular coincidencias con su origen'],
  consulta: ['Consultar el índice', 'Comprobar relevancia y vincular las fuentes'],
  via: ['Leer la noche', 'Ubicar la zona', 'Consultar las etapas de los trabajos'],
  aprobar: ['Leer la noche', 'Identificar la intervención', 'Leer requisitos de aprobación'],
  exportar: ['Leer la noche', 'Fijar el corte de cumplimiento', 'Descargar el archivo Excel'],
};

const UMBRAL_SEMANTICO = 0.83;
const palabrasComunes = new Set(
  'a al con como cual cuales cuando de del donde el en es esa eso esta hay la las lo los me o para por que se si sin son su un una y'.split(' '),
);
const palabras = (texto: string) => normalizarOrden(texto).match(/[\p{L}\p{N}]+/gu) ?? [];
export function identificadoresConsulta(texto: string): string[] {
  const tokens = texto.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}_-]+/gu) ?? [];
  return tokens.filter((token) => /^r[0-9]{2}$/u.test(token) || /^[\p{L}\p{M}\p{N}_]+(?:-[\p{L}\p{M}\p{N}_]+)+$/u.test(token)
    && /\p{N}/u.test(token) && !/^\d{4}-\d{2}-\d{2}$/u.test(token));
}

const fuentesIndice = {
  actividad: 'Catálogo de actividades', checklist: 'Punto de checklist', intervencion: 'Intervención',
  falla: 'Antecedente de falla', incidente: 'Antecedente de incidente',
  regla: 'Regla operativa', hallazgo: 'Hallazgo de inspección',
};

function lineasBusqueda(busqueda: BusquedaAsistente, identificadores: readonly string[], pregunta?: string): LineaAsistente[] {
  const terminos = pregunta === undefined ? [] : palabras(pregunta).filter((palabra) => !palabrasComunes.has(palabra));
  const resultados = busqueda.resultados.filter(({ id, intervencionId, puntaje, titulo, descripcion, referencia }) => {
    if (identificadores.length) {
      const claves = new Set(identificadoresConsulta([id, intervencionId, referencia].filter(Boolean).join(' ')));
      return identificadores.some((codigo) => claves.has(codigo));
    }
    if (pregunta === undefined) return true;
    if (puntaje === undefined) return false;
    if (busqueda.modo === 'semantico') return puntaje > UMBRAL_SEMANTICO;
    const documento = new Set(palabras([titulo, descripcion, referencia].filter(Boolean).join(' ')));
    return puntaje > 0 && terminos.some((palabra) => documento.has(palabra));
  });
  return (pregunta === undefined ? resultados : resultados.slice(0, 3)).map(({ id, tipo, titulo, descripcion, referencia, intervencionId, hallazgoId, noche }) => {
    const enlace: EnlaceAsistente | undefined = !intervencionId ? undefined : noche
      ? { pantalla: 'noche', fecha: noche, trabajo: intervencionId }
      : { pantalla: 'entrega', id: intervencionId, ...(hallazgoId ? { hallazgoId } : {}) };
    return {
      texto: enlace && descripcion && descripcion !== titulo ? `${titulo}. ${descripcion}` : titulo,
      enlaces: enlace ? [enlace] : [],
      referencia: [tipo && fuentesIndice[tipo], referencia].filter(Boolean).join(' · ') || 'Índice local de Pilas',
      ficha: !enlace || tipo === 'checklist' ? { id, descripcion: enlace || descripcion === titulo ? undefined : descripcion } : undefined,
    };
  });
}

function periodoDe(noche: NocheAsistente): PeriodoAsistente {
  const limite = new Date(noche.apertura + ':00Z');
  limite.setUTCDate(limite.getUTCDate() + 1);
  return { desde: noche.fecha, hasta: limite.toISOString().slice(0, 10) };
}

function aperturaEnGuayaquil(noche: NocheAsistente): number {
  return Date.parse(noche.apertura + ':00-05:00');
}

function minutosHasta(noche: NocheAsistente, ahora: number): string {
  const restantes = Math.ceil((aperturaEnGuayaquil(noche) - ahora) / 60_000);
  return restantes > 0 ? `${restantes} min para la apertura` : 'Hora de apertura alcanzada';
}

function contar(cantidad: number, singular: string, plural: string): string {
  return `${cantidad} ${cantidad === 1 ? singular : plural}`;
}

function porConfianza(noche: NocheAsistente): string {
  const conteo = { alta: 0, media: 0, baja: 0 };
  for (const conflicto of noche.conflictos) conteo[conflicto.confianza]++;
  return `Conflictos por confianza: ${conteo.alta} alta, ${conteo.media} media y ${conteo.baja} baja`;
}

function estadoLegible(estado: EntregaAsistente['proyeccion']['estado']) {
  return estado === 'en_curso' ? 'en curso' : estado;
}

function bloqueosDe(entrega: EntregaAsistente): LineaAsistente[] {
  const vistos = new Set<string>();
  return [...entrega.bloqueosProximaEtapa, ...entrega.bloqueosAprobacion].flatMap(({ codigo, mensaje }) => {
    const texto = `${codigo}. ${mensaje}`;
    if (vistos.has(texto)) return [];
    vistos.add(texto);
    return [{ texto, enlaces: [{ pantalla: 'entrega', id: entrega.id }] }];
  });
}

export async function ejecutarOrden(
  orden: OrdenAsistente, fuentes: FuentesAsistente,
  alCambiar: (pasos: readonly PasoAsistente[]) => void = () => {},
  senal?: AbortSignal,
): Promise<ResultadoAsistente> {
  let pasos: readonly PasoAsistente[] = rotulos[orden.tipo].map((rotulo) => ({ rotulo, estado: 'pendiente' }));
  let guardadaEn: string | undefined;
  alCambiar(pasos);

  function registrar(indice: number, estado: PasoAsistente['estado'], detalle?: string) {
    pasos = pasos.map((anterior, posicion) => posicion === indice ? { rotulo: anterior.rotulo, estado, detalle } : anterior);
    alCambiar(pasos);
  }

  async function paso<T>(indice: number, hacer: () => T | Promise<T>): Promise<T> {
    senal?.throwIfAborted();
    registrar(indice, 'en curso');
    try {
      const valor = await hacer();
      senal?.throwIfAborted();
      registrar(indice, 'hecho');
      return valor;
    } catch (error) {
      if (!senal?.aborted) registrar(indice, 'fallo', error instanceof Error ? error.message : 'No se pudo completar el paso.');
      throw error;
    }
  }

  function dato<T>(lectura: Lectura<T>): T {
    if (lectura.origen === 'guardada' && (!guardadaEn || lectura.guardadaEn < guardadaEn)) guardadaEn = lectura.guardadaEn;
    return lectura.dato;
  }

  function respuesta(titulo: string, lineas: LineaAsistente[], criterio?: RespuestaAsistente['criterio'], avisoMetodo?: string): ResultadoAsistente {
    return { pasos, respuesta: { titulo, lineas, guardadaEn, criterio, avisoMetodo } };
  }

  function sinCoincidencias(titulo: string, texto: string, enlaces: EnlaceAsistente[], criterio?: RespuestaAsistente['criterio'], avisoMetodo?: string): ResultadoAsistente {
    return { pasos, respuesta: { titulo, lineas: [{ texto, enlaces }], guardadaEn, criterio, avisoMetodo, vacia: true } };
  }

  try {
    if (orden.tipo === 'buscar' || orden.tipo === 'consulta') {
      const libre = orden.tipo === 'consulta';
      const identificadores = identificadoresConsulta(orden.texto);
      const busqueda = await paso(0, async () => dato(await (libre
        ? fuentes.buscar(orden.texto, 'indice') : fuentes.buscar(orden.texto))));
      const lineas = await paso(1, () => lineasBusqueda(busqueda, identificadores, libre ? orden.texto : undefined));
      const criterio = identificadores.length ? 'Identificador exacto'
        : busqueda.modo === 'semantico' ? 'Parecido por significado' : 'Coincidencia de palabras';
      if (libre) {
        const avisoMetodo = busqueda.modo === 'lexico' ? 'Búsqueda local con BM25.' : undefined;
        return lineas.length ? respuesta(criterio, lineas, criterio, avisoMetodo)
          : sinCoincidencias('No encontré coincidencias suficientes', identificadores.length
            ? 'Comprueba el código o prueba con un equipo o un síntoma del registro.'
            : 'Prueba con un número de orden, un equipo o un síntoma del registro.', [], criterio, avisoMetodo);
      }
      if (identificadores.length && lineas.length) return respuesta(criterio, lineas, criterio);
      const tituloBusqueda = busqueda.modo === 'lexico' ? 'Coincidencias por palabras' : 'Coincidencias por significado';
      return lineas.length ? respuesta(tituloBusqueda, lineas)
        : sinCoincidencias(tituloBusqueda, 'No hay coincidencias en el índice consultado. Prueba otro texto.', [{ pantalla: 'noche' }]);
    }

    const noche = await paso(0, async () => dato(await fuentes.noche()));
    const enlaceNoche = { pantalla: 'noche', fecha: noche.fecha } as const;
    const referencia = `Noche ${noche.fecha} · corte ${noche.corteSeq}`;
    const periodo = periodoDe(noche);
    const enlaceCumplimiento = { pantalla: 'cumplimiento', periodo } as const;

    if (orden.tipo === 'parte') {
      let criticos = 'Críticos abiertos: dato pendiente';
      let corteHallazgos: string | undefined;
      try {
        const informe = await paso(1, async () => dato(await fuentes.indicadores(periodo)));
        const trabajos = new Set(noche.trabajos.map(({ id }) => id));
        const abiertos = informe.hallazgos.filter(({ intervencionId, severidad, estado }) =>
          trabajos.has(intervencionId) && severidad === 'crítica' && estado === 'abierto');
        const total = contar(abiertos.length, 'crítico abierto', 'críticos abiertos');
        criticos = noche.trabajos.some(({ inicioConsta }) => !inicioConsta) ? `${total} con hora de inicio · cobertura parcial` : total;
        corteHallazgos = informe.metadatos.corteSeq;
      } catch {
        senal?.throwIfAborted();
      }
      const apertura = await paso(2, () => minutosHasta(noche, fuentes.ahora()));
      return respuesta(`Parte de la noche · ${noche.fecha}`, [
        { texto: contar(noche.trabajos.length, 'trabajo programado', 'trabajos programados'), enlaces: [enlaceNoche], referencia },
        { texto: porConfianza(noche), enlaces: [enlaceNoche], referencia },
        { texto: `${criticos} · ${apertura}`, enlaces: [{ ...enlaceCumplimiento, corte: corteHallazgos }, enlaceNoche], referencia: corteHallazgos ? `Hallazgos · corte ${corteHallazgos}` : referencia },
      ]);
    }

    if (orden.tipo === 'choques') {
      const detalle = await paso(1, () => [...noche.conflictos].sort((a, b) =>
        ['alta', 'media', 'baja'].indexOf(a.confianza) - ['alta', 'media', 'baja'].indexOf(b.confianza)));
      return respuesta(`Conflictos de la noche · ${noche.fecha}`, [
        { texto: porConfianza(noche), enlaces: [enlaceNoche], referencia },
        ...detalle.map(({ codigo, frase, confianza }) => ({
          texto: `${codigo} · Confianza ${confianza}. ${frase}`, enlaces: [{ ...enlaceNoche, conflicto: codigo }],
        })),
      ]);
    }

    if (orden.tipo === 'aprobar') {
      const id = await paso(1, () => {
        const consulta = normalizarOrden(orden.texto);
        const trabajos = noche.trabajos.filter(({ id, orden, numeroIot, numeroOrden, descripcion }) =>
          [id, orden, numeroIot, numeroOrden, descripcion].some((valor) => valor && normalizarOrden(valor) === consulta));
        if (trabajos.length > 1) throw new Error('Hay varias intervenciones con ese nombre. Escribe el número de orden o IOT.');
        if (trabajos[0]) return trabajos[0].id;
        if (/^[\p{L}\p{N}_-]{1,128}$/u.test(orden.texto)) return orden.texto;
        throw new Error('No encontré esa intervención en la noche consultada. Escribe el número de orden o IOT.');
      });
      const entrega = await paso(2, async () => dato(await fuentes.entrega(id)));
      const enlace = { pantalla: 'entrega', id: entrega.id } as const;
      const bloqueos = bloqueosDe(entrega);
      return respuesta(`Aprobación de ${orden.texto}`, [
        {
          texto: `Etapa registrada: ${estadoLegible(entrega.proyeccion.estado)}.${bloqueos.length ? '' : ' La compuerta no reportó requisitos pendientes en esta lectura.'}`,
          enlaces: [enlace],
        },
        ...bloqueos,
      ]);
    }

    if (orden.tipo === 'via') {
      const { zona, trabajos } = await paso(1, () => {
        const consulta = normalizarOrden(orden.texto);
        const zonas = noche.zonas.filter(({ codigo, nombre }) =>
          [codigo, nombre].some((valor) => normalizarOrden(valor) === consulta));
        if (zonas.length !== 1) throw new Error('No pude identificar una zona única. Escribe el código exacto de la zona.');
        const zona = zonas[0]!;
        return { zona, trabajos: noche.trabajos.filter((trabajo) => trabajo.zona === zona.codigo) };
      });
      const enlaceZona = { ...enlaceNoche, zona: zona.codigo };
      const conflictos = noche.conflictos.filter(({ zonas }) => zonas.includes(zona.codigo));
      const entregas = new Map<string, EntregaAsistente>();
      await paso(2, async () => {
        for (const { id } of trabajos) {
          senal?.throwIfAborted();
          try {
            entregas.set(id, dato(await fuentes.entrega(id)));
          } catch {
            senal?.throwIfAborted();
          }
        }
        if (entregas.size < trabajos.length) throw new Error('Quedan intervenciones pendientes de consulta.');
      }).catch(() => undefined);
      senal?.throwIfAborted();
      return respuesta(`Estado de la zona · ${zona.nombre}`, [
        {
          texto: trabajos.length ? 'El operador del PCC usa este estado para decidir sobre la vía.' : 'No hay intervenciones registradas en esa zona para la noche consultada.',
          enlaces: [enlaceZona], referencia,
        },
        ...conflictos.map(({ codigo, confianza, frase }) => ({
          texto: `${codigo} · confianza ${confianza}. ${frase}`, enlaces: [{ ...enlaceNoche, conflicto: codigo }],
        })),
        ...[...entregas.values()].flatMap(bloqueosDe),
        ...trabajos.map(({ id, orden }) => {
          const entrega = entregas.get(id);
          return {
            texto: entrega ? `${orden} · Etapa registrada: ${estadoLegible(entrega.proyeccion.estado)}.` : `${orden} · Estado pendiente de consulta.`,
            enlaces: [{ pantalla: 'entrega', id } as const], referencia: `Intervención · ${orden}`,
          };
        }),
      ]);
    }

    if (orden.tipo === 'exportar') {
      const informe = await paso(1, async () => dato(await fuentes.indicadores(periodo)));
      const corte = informe.metadatos.corteSeq;
      await paso(2, () => {
        if (guardadaEn) throw new Error('La descarga requiere una noche y un corte confirmados en línea.');
        return fuentes.exportar(periodo, corte);
      });
      return respuesta('Exportación de cumplimiento', [{ texto: `Descarga de Excel iniciada · corte ${corte}`, enlaces: [{ ...enlaceCumplimiento, corte }] }]);
    }
  } catch {
    senal?.throwIfAborted();
  }

  return { pasos };
}
