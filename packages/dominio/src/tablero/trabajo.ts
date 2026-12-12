import { catalogoReglasV1, evaluarDecisiones, type VentanaNocturna } from '../conflictos/index.js';
import { esHora, instanteCivil, instanteGuayaquil, MS_MINUTO, nocheDeInstante, sumarDias } from '../conflictos/tiempo.js';
import type { Intervencion } from '../contratos/index.js';
import { puntuarIntervencion, type EntradaRiesgo } from '../riesgo/index.js';
import { ordenesChecklistPendientes } from '../sincronizacion/checklist.js';
import type { ActorV2, ProyeccionV2 } from '../sincronizacion/contrato.js';
import type { ConflictoTablero, TrabajoTablero } from './contrato.js';

export interface DatosTablero {
  actualizadoEn: string;
  ventana?: VentanaNocturna;
  duracionMin?: number;
  riesgo?: Omit<EntradaRiesgo, 'riesgoPlan'>;
  conflictos?: ConflictoTablero[];
}

const nivelesDelPlan = { alta: 'alto', media: 'medio', baja: 'bajo' } as const;
const apertura = catalogoReglasV1.reglas.find(({ tipo }) => tipo === 'invade_apertura');
const codigoConflictosTruncados = 'conflictos-truncados';
const maxParesPorTrabajo = 40;
const maxConflictosPorTrabajo = 20;
const pesoSeveridad = { bloquea: 0, alerta: 1, 'por-confirmar': 2 };
const accionesPorRol: Record<ActorV2['rol'], ProyeccionV2['estado'][]> = {
  mantenedor: ['planificada', 'en_curso'],
  operador: ['entregada'],
  supervisor: ['recibida', 'verificada'],
};

function prioridadDe(puntaje: number | null): TrabajoTablero['prioridad'] {
  if (puntaje === null) return null;
  if (puntaje >= 90) return 'critica';
  if (puntaje >= 70) return 'alta';
  if (puntaje >= 40) return 'media';
  return 'baja';
}

function pendientes(proyeccion: ProyeccionV2, actor: ActorV2): number | null {
  if (!proyeccion.checklist.length) return null;
  const enCampo = accionesPorRol.mantenedor.includes(proyeccion.estado);
  if ((enCampo && actor.rol === 'mantenedor') || (proyeccion.estado === 'recibida' && actor.rol === 'supervisor')) {
    return ordenesChecklistPendientes(proyeccion, actor.id).length;
  }
  if (enCampo && actor.rol === 'supervisor') {
    const mantenedores = new Set(proyeccion.respuestas.filter(({ rol }) => rol === 'mantenedor').map(({ actorId }) => actorId));
    let faltan = proyeccion.checklist.length;
    for (const id of mantenedores) faltan = Math.min(faltan, ordenesChecklistPendientes(proyeccion, id).length);
    return faltan;
  }
  return null;
}

export function nocheTablero(fecha: string, hora: string | undefined): string {
  return hora === undefined ? fecha : nocheDeInstante(instanteCivil(fecha, hora));
}

function vencimiento({ entrada, zona }: ProyeccionV2['planResuelto'], ventana?: VentanaNocturna): string | null {
  const porZona = apertura?.parametros.horario_servicio_por_zona;
  const aperturaZona = porZona && typeof porZona === 'object' ? (porZona as Record<string, unknown>)[zona.codigo] : undefined;
  const hora = esHora(aperturaZona) ? aperturaZona : ventana?.apertura;
  if (!hora) return null;
  const fecha = sumarDias(nocheTablero(entrada.inicio.fecha, entrada.inicio.hora), 1);
  const declarado = Number(apertura?.parametros.margen_restitucion_min ?? 0);
  const margen = Number.isFinite(declarado) && declarado > 0 ? declarado : 0;
  const utc = instanteGuayaquil(fecha, hora);
  return Number.isFinite(utc) ? new Date(utc - margen * MS_MINUTO).toISOString() : null;
}

export function componerTrabajo(proyeccion: ProyeccionV2, actor: ActorV2, datos: DatosTablero): TrabajoTablero {
  const { id, version, estado, planResuelto } = proyeccion;
  const { entrada, zona, inicioUtc, finUtc } = planResuelto;
  const inicio = entrada.inicio.hora ? inicioUtc : null;
  const fin = entrada.fin?.hora ? finUtc : null;
  const horaConsta = inicio !== null && fin !== null;
  const estimadoMin = datos.duracionMin !== undefined && Number.isSafeInteger(datos.duracionMin) && datos.duracionMin >= 0
    ? datos.duracionMin : null;
  const venceA = vencimiento(planResuelto, datos.ventana);
  const { puntaje } = puntuarIntervencion({
    ...datos.riesgo, riesgoPlan: entrada.categoriaRiesgo ? nivelesDelPlan[entrada.categoriaRiesgo] : null,
  });
  const abiertos = proyeccion.hallazgos.filter(({ abierto }) => abierto);
  const criticosAbiertos = abiertos.filter(({ severidad }) => severidad === 'crítica').length;
  const conflictos = datos.conflictos ?? [];
  const zonaOrden = Number.isFinite(zona.ordenLineal) ? zona.ordenLineal : null;
  const referencia = entrada.numeroIot ?? entrada.numeroOrden ?? id;
  const descripcion = entrada.descripcion?.trim() || null;
  const tituloCompleto = descripcion ?? referencia;
  const titulo = tituloCompleto.length <= 120 ? tituloCompleto : `${tituloCompleto.slice(0, 119).replace(/[\uD800-\uDBFF]$/, '')}…`;
  const etiquetas = [
    entrada.sistema, entrada.categoriaRiesgo,
    conflictos.length ? 'conflicto' : null,
    conflictos.some(({ codigo }) => codigo === codigoConflictosTruncados) ? codigoConflictosTruncados : null,
    criticosAbiertos ? 'hallazgo-critico' : null,
    (!horaConsta || estimadoMin === null || venceA === null || puntaje === null || zonaOrden === null || !entrada.via
      || !entrada.sistema || conflictos.some(({ severidad }) => severidad === 'por-confirmar')) ? 'dato-pendiente' : null,
  ].filter((etiqueta): etiqueta is string => Boolean(etiqueta));
  return {
    id, version, estado, referencia, titulo, descripcion, prioridad: prioridadDe(puntaje), puntajeRiesgo: puntaje,
    empresa: entrada.empresa, cuadrilla: entrada.cuadrilla?.join(', ') || null, sistema: entrada.sistema ?? null,
    zona: zona.nombre || zona.codigo, zonaOrden, via: entrada.via ?? null, fecha: entrada.inicio.fecha,
    inicio, fin, horaConsta, estimadoMin, venceA, etiquetas: [...new Set(etiquetas)], conflictos,
    checklistPendiente: pendientes(proyeccion, actor), hallazgosAbiertos: abiertos.length, criticosAbiertos,
    comentarios: proyeccion.comentarios ?? 0, actualizadoEn: datos.actualizadoEn,
    fuente: entrada.fuente?.documento ? { plan: entrada.fuente.documento, pagina: entrada.fuente.pagina ?? null } : null,
    necesitaMiAccion: accionesPorRol[actor.rol].includes(estado),
  };
}

function aIntervencion({ planResuelto: { entrada, zona, inicioUtc, finUtc } }: ProyeccionV2): Intervencion {
  return {
    ...entrada, zona, cuadrilla: entrada.cuadrilla ?? [], zonasEstacion: undefined,
    inicio: { ...entrada.inicio, hora: inicioUtc ? entrada.inicio.hora : undefined },
    fin: entrada.fin && { ...entrada.fin, hora: finUtc ? entrada.fin.hora : undefined },
  };
}

export function indexarConflictos(
  proyecciones: ProyeccionV2[], ventana?: VentanaNocturna,
): Map<string, ConflictoTablero[]> {
  const activas = proyecciones.filter(({ estado }) => estado !== 'cancelada' && estado !== 'aprobada');
  const intervenciones = activas.map(aIntervencion);
  const omitidos = new Set<number>();
  const decisiones = evaluarDecisiones(intervenciones, [], catalogoReglasV1, {
    ventana, limitePares: { maximo: maxParesPorTrabajo, omitidos },
  });
  const porTrabajo = new Map<string, ConflictoTablero[]>();
  for (const { conflicto, indices } of decisiones) {
    const [primero, segundo = primero] = indices as [number, number?];
    if (conflicto.tipo === 'invade-apertura' && vencimiento(activas[primero]!.planResuelto, ventana) === null) continue;
    const porConfirmar = conflicto.decision === 'indeterminado' || (indices.length > 1
      && indices.some((indice) => !intervenciones[indice]?.inicio.hora || !intervenciones[indice]?.fin?.hora));
    const datos = {
      codigo: conflicto.reglaId, regla: conflicto.explicacion,
      severidad: porConfirmar ? 'por-confirmar' : (conflicto.severidad ?? 'alerta'),
    } as const;
    const a = activas[primero]!.id;
    const b = activas[segundo]!.id;
    const guardar = (id: string, con: string) => {
      const lista = porTrabajo.get(id) ?? [];
      lista.push({ ...datos, con });
      porTrabajo.set(id, lista);
    };
    guardar(a, b);
    if (a !== b) guardar(b, a);
  }
  for (const [indice, { id }] of activas.entries()) {
    const lista = porTrabajo.get(id) ?? [];
    lista.sort((a, b) => pesoSeveridad[a.severidad] - pesoSeveridad[b.severidad]);
    if (!omitidos.has(indice) && lista.length <= maxConflictosPorTrabajo) continue;
    lista.splice(maxConflictosPorTrabajo - 1);
    lista.push({
      codigo: codigoConflictosTruncados,
      regla: 'Análisis parcial de conflictos. Revisa los solapes de este trabajo en la vista Noche.',
      severidad: 'por-confirmar',
      con: id,
    });
    porTrabajo.set(id, lista);
  }
  return porTrabajo;
}
