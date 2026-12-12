import type { EventoEntrega } from '../contratos/index.js';
import type { ProyeccionV2 } from '../sincronizacion/contrato.js';

export interface Entrega {
  consultar(intervencionId: string): Promise<readonly EventoEntrega[]>;
}

export const etapasEntrega = [
  { tipo: 'entrega-registrada', antes: 'planificada', despues: 'entregada', rol: 'mantenedor' },
  { tipo: 'recepcion-registrada', antes: 'entregada', despues: 'recibida', rol: 'operador' },
  { tipo: 'verificacion-registrada', antes: 'recibida', despues: 'verificada', rol: 'supervisor' },
  { tipo: 'aprobacion-registrada', antes: 'verificada', despues: 'aprobada', rol: 'supervisor' },
] as const;

export type EtapaEntrega = typeof etapasEntrega[number]['tipo'];
export type EstadoEntrega = ProyeccionV2['estado'];
export type RolEntrega = typeof etapasEntrega[number]['rol'];
export type ActorEntrega = { id: string; rol: RolEntrega };

type Evidencias = { evidencias: string[] };
type Observacion = { observacion?: string };
type ChecklistEntrega = {
  orden: number;
  critico: boolean;
  tipoRespuesta?: 'si_no' | 'medida' | 'texto';
  rangoAceptable?: string;
};
type RespuestaEntrega = { orden: number; valor: boolean | number | string; criterio?: 'cumple' | 'no_cumple' | 'indeterminado' };
type RegistroHallazgo = {
  hallazgoId: string;
  severidad: 'menor' | 'mayor' | 'crítica';
  descripcion: string;
  ordenChecklist?: number;
  evidencias?: string[];
};

type DatosCadena = {
  'intervencion-planificada': { checklist: ChecklistEntrega[] };
  'intervencion-replanificada': { checklist: ChecklistEntrega[] };
  'intervencion-iniciada': Record<string, never>;
  'intervencion-cancelada': { motivo: string };
  'respuesta-checklist': RespuestaEntrega;
  'hallazgo-registrado': RegistroHallazgo;
  'hallazgo-corregido': { hallazgoId: string; descripcion: string } & Evidencias;
  'hallazgo-cerrado': { hallazgoId: string; correccionEventoId: string } & Observacion;
  'entrega-registrada': Evidencias & Observacion;
  'recepcion-registrada': Observacion;
  'verificacion-registrada': Observacion;
  'aprobacion-registrada': Observacion;
};

export type EventoCadena<T extends keyof DatosCadena = keyof DatosCadena> = {
  [Tipo in T]: {
    tipo: Tipo;
    datos: DatosCadena[Tipo];
    id: string;
    actor: ActorEntrega;
    capturadoEnDispositivo: string | null;
    sincronizadoEnServidor: string;
  }
}[T];

type HallazgoEntrega = {
  registro: EventoCadena<'hallazgo-registrado'>;
  correccion: EventoCadena<'hallazgo-corregido'> | null;
  cierre: EventoCadena<'hallazgo-cerrado'> | null;
};

export type ProyeccionEntrega = {
  estado: EstadoEntrega;
  version: number;
  checklist: ChecklistEntrega[];
  hallazgos: HallazgoEntrega[];
  custodia: EventoCadena<EtapaEntrega>[];
  respuestas: EventoCadena<'respuesta-checklist'>[];
  ejecutores: string[];
  cancelacion: EventoCadena<'intervencion-cancelada'> | null;
};

export type BloqueoEntrega = {
  codigo: 'ROL' | 'ETAPA_INVALIDA' | 'R05' | 'R06' | 'R07' | 'CHECKLIST_INCOMPLETA' | 'HALLAZGO_TRAMO' | 'CONFLICTO_TRAMO' | 'DATOS_PENDIENTES';
  mensaje: string;
  referencia?: string;
  intervencionId?: string;
};

export type ContextoEntrega = {
  evidenciasDisponibles: ReadonlySet<string>;
  incidenciasTramo: readonly BloqueoEntrega[];
};

function identidad(id: string): string {
  return id.normalize('NFC').trim().toLowerCase();
}

function esEtapa(evento: EventoCadena): evento is EventoCadena<EtapaEntrega> {
  return etapasEntrega.some(({ tipo }) => tipo === evento.tipo);
}

export function proyectarEntrega(eventos: readonly EventoCadena[]): ProyeccionEntrega | null {
  const alta = eventos[0];
  if (alta?.tipo !== 'intervencion-planificada') return null;

  const avance: { estado: EstadoEntrega } = { estado: 'planificada' };
  let checklist = alta.datos.checklist;
  let cancelacion: ProyeccionEntrega['cancelacion'] = null;
  const hallazgos = new Map<string, HallazgoEntrega>();
  const respuestas = new Map<string, EventoCadena<'respuesta-checklist'>>();
  const ejecutores = new Set<string>();
  const custodia: ProyeccionEntrega['custodia'] = [];

  // El registro entrega los eventos en orden causal; los relojes del dispositivo se conservan para auditoría.
  for (const evento of eventos.slice(1)) {
    if (avance.estado === 'cancelada') break;
    const actor = identidad(evento.actor.id);
    if (esEtapa(evento)) {
      const etapa = etapasEntrega.find(({ tipo }) => tipo === evento.tipo);
      if (etapa && admiteEtapa(etapa, avance.estado) && etapa.rol === evento.actor.rol) {
        avance.estado = etapa.despues;
        custodia.push(evento);
        if (etapa.tipo === 'entrega-registrada') ejecutores.add(actor);
      }
      continue;
    }

    if (evento.tipo === 'intervencion-replanificada') {
      if (avance.estado === 'planificada') checklist = evento.datos.checklist;
      continue;
    }
    if (evento.tipo === 'intervencion-iniciada') {
      if (avance.estado === 'planificada' && evento.actor.rol === 'mantenedor') avance.estado = 'en_curso';
      continue;
    }
    if (evento.tipo === 'intervencion-cancelada') {
      if (avance.estado === 'planificada' && evento.actor.rol === 'supervisor') {
        avance.estado = 'cancelada';
        cancelacion = evento;
      }
      continue;
    }

    if (evento.tipo === 'hallazgo-registrado') {
      if (hallazgos.has(evento.datos.hallazgoId)) continue;
      if (avance.estado === 'aprobada' && (evento.actor.rol !== 'supervisor' || evento.datos.severidad !== 'crítica')) continue;
      hallazgos.set(evento.datos.hallazgoId, { registro: evento, correccion: null, cierre: null });
    } else if (evento.tipo === 'respuesta-checklist') {
      if (avance.estado === 'aprobada') continue;
      respuestas.set(JSON.stringify([actor, evento.actor.rol, evento.datos.orden]), evento);
      if (evento.actor.rol === 'mantenedor') ejecutores.add(actor);
    } else if (evento.tipo === 'hallazgo-corregido' || evento.tipo === 'hallazgo-cerrado') {
      const hallazgo = hallazgos.get(evento.datos.hallazgoId);
      if (!hallazgo || hallazgo.cierre || avance.estado === 'aprobada') continue;
      if (evento.tipo === 'hallazgo-corregido') {
        if (!evento.datos.evidencias.length) continue;
        hallazgo.correccion = evento;
        ejecutores.add(actor);
      } else {
        const correccion = hallazgo.correccion;
        if (!correccion || correccion.id !== evento.datos.correccionEventoId ||
          evento.actor.rol !== 'supervisor' || identidad(correccion.actor.id) === actor) continue;
        hallazgo.cierre = evento;
      }
    } else {
      continue;
    }
    if (avance.estado === 'verificada' || avance.estado === 'aprobada') avance.estado = 'recibida';
  }
  return {
    estado: avance.estado, version: eventos.length, checklist, custodia, cancelacion,
    hallazgos: [...hallazgos.values()], respuestas: [...respuestas.values()], ejecutores: [...ejecutores],
  };
}

function evidenciaValida(hashes: readonly string[] | undefined, contexto: ContextoEntrega): boolean {
  return !!hashes?.length && hashes.every((hash) => contexto.evidenciasDisponibles.has(hash));
}

export function valorAceptableEntrega(
  item: ChecklistEntrega, valor: RespuestaEntrega['valor'],
): boolean | undefined {
  if (item.tipoRespuesta === 'si_no' && typeof valor === 'boolean') return valor;
  if (item.tipoRespuesta !== 'medida' || typeof valor !== 'number') return;
  const rango = item.rangoAceptable?.match(/^\s*(-?\d+(?:[.,]\d+)?)\s*(?:-|–|a)\s*(-?\d+(?:[.,]\d+)?)\s*$/);
  if (!rango) return;
  const minimo = Number(rango[1]!.replace(',', '.'));
  const maximo = Number(rango[2]!.replace(',', '.'));
  if (minimo <= maximo) return minimo <= valor && valor <= maximo;
}

function checklistPendiente(proyeccion: ProyeccionEntrega, actor: ActorEntrega): number[] {
  return proyeccion.checklist.filter((item) => {
    const respuesta = proyeccion.respuestas.find((entrada) =>
      identidad(entrada.actor.id) === identidad(actor.id) && entrada.actor.rol === actor.rol && entrada.datos.orden === item.orden,
    );
    if (!respuesta) return true;
    if (!item.critico) return false;
    const criterio = respuesta.datos.criterio;
    const cumple = criterio ? (criterio === 'indeterminado' ? undefined : criterio === 'cumple')
      : valorAceptableEntrega(item, respuesta.datos.valor);
    if (cumple === true) return false;
    return cumple === undefined || !proyeccion.hallazgos.some(({ registro }) =>
      registro.datos.ordenChecklist === item.orden && registro.datos.severidad === 'crítica');
  }).map(({ orden }) => orden);
}

function admiteEtapa(etapa: typeof etapasEntrega[number], estado: EstadoEntrega): boolean {
  return etapa.antes === estado || (etapa.tipo === 'entrega-registrada' && estado === 'en_curso');
}

export function siguienteEtapaEntrega(estado: EstadoEntrega) {
  return etapasEntrega.find((etapa) => admiteEtapa(etapa, estado));
}

export function evaluarEntrega(
  proyeccion: ProyeccionEntrega,
  propuesta: Pick<EventoCadena<'intervencion-cancelada'>, 'tipo' | 'actor'> |
    { tipo: EtapaEntrega; actor: ActorEntrega; datos?: { evidencias?: string[]; observacion?: string } } |
    EventoCadena<'hallazgo-cerrado' | 'hallazgo-corregido'>,
  contexto: ContextoEntrega,
): BloqueoEntrega[] {
  const resultado: BloqueoEntrega[] = [];
  if (propuesta.tipo === 'hallazgo-cerrado' || propuesta.tipo === 'hallazgo-corregido') {
    const hallazgo = proyeccion.hallazgos.find(({ registro }) => registro.datos.hallazgoId === propuesta.datos.hallazgoId);
    if (!hallazgo || hallazgo.cierre || proyeccion.estado === 'cancelada' || proyeccion.estado === 'aprobada') {
      return [{ codigo: 'ETAPA_INVALIDA', mensaje: 'El hallazgo debe estar abierto en una intervención activa.' }];
    }
    const referencia = hallazgo.registro.datos.hallazgoId;
    if (propuesta.tipo === 'hallazgo-corregido') {
      if (propuesta.actor.rol === 'operador') resultado.push({ codigo: 'ROL', mensaje: 'La corrección corresponde a Mantenedor o Supervisor.' });
      if (!evidenciaValida(propuesta.datos.evidencias, contexto)) resultado.push({ codigo: 'R07', mensaje: 'Adjunta la evidencia de la corrección.', referencia });
    } else {
      if (propuesta.actor.rol !== 'supervisor') resultado.push({ codigo: 'ROL', mensaje: 'El cierre corresponde a Supervisor.' });
      const correccion = hallazgo.correccion;
      if (!correccion || correccion.id !== propuesta.datos.correccionEventoId || !evidenciaValida(correccion.datos.evidencias, contexto)) {
        resultado.push({ codigo: 'R07', mensaje: 'El cierre requiere evidencia disponible en la corrección vigente.', referencia });
      }
      if (correccion && identidad(correccion.actor.id) === identidad(propuesta.actor.id)) {
        resultado.push({ codigo: 'R06', mensaje: 'Otro supervisor debe aceptar la corrección.', referencia });
      }
    }
    return resultado;
  }

  const etapa = etapasEntrega.find(({ tipo }) => tipo === propuesta.tipo);
  const rol = etapa?.rol ?? 'supervisor';
  if (propuesta.actor.rol !== rol) resultado.push({ codigo: 'ROL', mensaje: `Esta acción corresponde a ${rol}.` });
  const estadoRequerido = etapa?.antes ?? 'planificada';
  if (etapa ? !admiteEtapa(etapa, proyeccion.estado) : proyeccion.estado !== estadoRequerido) {
    const requisito = propuesta.tipo === 'entrega-registrada' ? 'planificada o en curso' : estadoRequerido;
    resultado.push({ codigo: 'ETAPA_INVALIDA', mensaje: `La intervención debe estar ${requisito}.` });
  }

  // R05 impide verificar y aprobar; no retiene la entrega ni la recepción del operador (acta CUX2-L2 r2, ADR 0012).
  if (propuesta.tipo !== 'entrega-registrada' && propuesta.tipo !== 'recepcion-registrada') {
    for (const { registro, cierre } of proyeccion.hallazgos) {
      const { hallazgoId, severidad } = registro.datos;
      if (!cierre && severidad === 'crítica') resultado.push({ codigo: 'R05', mensaje: `Hallazgo crítico ${hallazgoId} abierto.`, referencia: hallazgoId });
      if (!cierre && severidad !== 'crítica' && propuesta.tipo === 'aprobacion-registrada') {
        resultado.push({ codigo: 'HALLAZGO_TRAMO', mensaje: `Hallazgo ${hallazgoId} abierto.`, referencia: hallazgoId });
      }
    }
  }

  if (propuesta.tipo === 'verificacion-registrada' || propuesta.tipo === 'aprobacion-registrada') {
    if (proyeccion.ejecutores.includes(identidad(propuesta.actor.id))) {
      resultado.push({ codigo: 'R06', mensaje: 'Un supervisor ajeno a la ejecución debe verificar y aprobar.' });
    }
  }
  if (propuesta.tipo === 'entrega-registrada' || propuesta.tipo === 'verificacion-registrada') {
    const pendientes = checklistPendiente(proyeccion, propuesta.actor);
    if (pendientes.length) resultado.push({ codigo: 'CHECKLIST_INCOMPLETA', mensaje: `Completa los puntos ${pendientes.join(', ')} de tu lista de chequeo.` });
  }
  if (propuesta.tipo === 'entrega-registrada' && !evidenciaValida(propuesta.datos?.evidencias, contexto)) {
    resultado.push({ codigo: 'R07', mensaje: 'Registra la evidencia de la entrega.' });
  }
  if (propuesta.tipo === 'aprobacion-registrada') {
    resultado.push(...contexto.incidenciasTramo);
    const ultimaEntrega = proyeccion.custodia.find((evento) => evento.tipo === 'entrega-registrada');
    if (ultimaEntrega?.tipo !== 'entrega-registrada' || !evidenciaValida(ultimaEntrega.datos.evidencias, contexto)) {
      resultado.push({ codigo: 'R07', mensaje: 'La aprobación requiere evidencia de entrega disponible.' });
    }
    for (const { registro, cierre, correccion } of proyeccion.hallazgos) {
      if (cierre && !evidenciaValida(correccion?.datos.evidencias, contexto)) {
        resultado.push({ codigo: 'R07', mensaje: `Falta la evidencia de cierre de ${registro.datos.hallazgoId}.`, referencia: registro.datos.hallazgoId });
      }
    }
  }
  return resultado;
}
