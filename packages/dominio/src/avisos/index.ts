import type { ActorV2, ProyeccionV2 } from '../sincronizacion/contrato.js';
import type { Aviso } from './contrato.js';
export { AvisoSchema, RespuestaAvisosSchema, type Aviso } from './contrato.js';

export const CONSECUENCIA_CRITICO = 'Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.';

export interface TrabajoParaAvisos {
  proyeccion: Pick<ProyeccionV2, 'id' | 'estado' | 'planResuelto' | 'hallazgos' | 'custodia'>;
  inicioCampo?: string;
  inicioConfirmado?: string;
}

export interface ConflictoParaAviso {
  reglaId: string;
  intervencionIds: readonly string[];
  severidad: 'bloquea' | 'alerta';
  momento: string;
  clave: string;
}

type Contenido = Pick<Aviso, 'tipo' | 'severidad' | 'texto' | 'estadoMascota'>;
type Rol = ActorV2['rol'];

const etapasAviso: Partial<Record<ProyeccionV2['estado'], Omit<Contenido, 'severidad'> & {
  evento: string;
  rol?: Rol;
}>> = {
  entregada: {
    rol: 'operador', evento: 'entrega-registrada', tipo: 'trabajo-entregado',
    texto: 'Trabajo entregado. Falta recibirlo.', estadoMascota: 'en-camino',
  },
  recibida: {
    rol: 'supervisor', evento: 'recepcion-registrada', tipo: 'trabajo-recibido',
    texto: 'Trabajo recibido. Falta verificarlo.', estadoMascota: 'trabajando',
  },
  verificada: {
    rol: 'supervisor', evento: 'verificacion-registrada', tipo: 'trabajo-verificado',
    texto: 'Trabajo verificado. Falta aprobarlo.', estadoMascota: 'trabajando',
  },
  aprobada: {
    evento: 'aprobacion-registrada', tipo: 'aprobacion', texto: 'Trabajo aprobado.', estadoMascota: 'exito',
  },
};

function referencia({ id, planResuelto: { entrada } }: TrabajoParaAvisos['proyeccion']): Aviso['intervencion'] {
  return { id, referencia: entrada.numeroIot ?? entrada.numeroOrden ?? id };
}

function avisosDelTrabajo({ proyeccion, inicioCampo, inicioConfirmado }: TrabajoParaAvisos, rol: Rol): Aviso[] {
  const { estado, hallazgos, custodia } = proyeccion;
  const intervencion = referencia(proyeccion);
  const avisos: Aviso[] = [];
  const agregar = (clave: string, momento: string, contenido: Contenido) => {
    avisos.push({ ...contenido, id: contenido.tipo + ':' + clave, momento, intervencion });
  };
  const porEtapa = new Map(custodia.map((evento) => [evento.tipo, evento]));
  const criticos = hallazgos.filter(({ abierto, severidad }) => abierto && severidad === 'crítica')
    .sort((a, b) => b.registradoEn.localeCompare(a.registradoEn) || a.hallazgoId.localeCompare(b.hallazgoId));
  const critico = criticos[0];
  // El operador del PCC recibe el aviso del crítico en todo estado activo: antes de la entrega, tras la recepción y al
  // reabrir un trabajo aprobado (P1-1 de CUX2-L2 r2). Con él decide sobre la vía (ADR 0012).
  const bloquea = critico && estado !== 'aprobada' ? critico : undefined;

  const inicio = estado === 'en_curso' ? inicioConfirmado : estado === 'planificada' ? inicioCampo : undefined;
  if (inicio && rol === 'supervisor') {
    agregar(estado === 'en_curso' ? proyeccion.id + ':confirmado' : proyeccion.id, inicio, {
      tipo: 'trabajo-iniciado', severidad: 'info',
      texto: estado === 'en_curso' ? 'Trabajo en curso. El mantenedor registró el inicio.'
        : 'Trabajo iniciado. Hay actividad de campo registrada.',
      estadoMascota: 'trabajando',
    });
  }

  if (rol !== 'operador') {
    for (const hallazgo of hallazgos) {
      if (hallazgo.hallazgoId === bloquea?.hallazgoId) continue;
      agregar(proyeccion.id + ':' + hallazgo.hallazgoId, hallazgo.registradoEn, {
        tipo: 'inspeccion-con-hallazgo', severidad: !hallazgo.abierto ? 'info' : hallazgo.severidad === 'crítica' ? 'critica' : 'advertencia',
        texto: hallazgo.abierto ? 'Inspección con hallazgo abierto.' : 'Hallazgo de inspección cerrado.',
        estadoMascota: hallazgo.abierto ? 'alerta' : 'exito',
      });
    }
  }

  if (bloquea) {
    const entrega = porEtapa.get('entrega-registrada');
    const momento = [bloquea.registradoEn, entrega?.sincronizadoEnServidor ?? ''].sort().at(-1)!;
    agregar(proyeccion.id + ':' + bloquea.hallazgoId, momento, {
      tipo: 'entrega-bloqueada', severidad: 'critica', estadoMascota: 'alerta',
      texto: CONSECUENCIA_CRITICO,
    });
  }

  // El crítico solo retiene la verificación y la aprobación: la recepción se sigue pidiendo (acta CUX2-L2 r2).
  const etapa = etapasAviso[estado];
  if (etapa && (etapa.tipo === 'aprobacion' || ((!critico || etapa.rol === 'operador') && rol === etapa.rol))) {
    const evento = porEtapa.get(etapa.evento);
    if (evento) {
      const { tipo, texto, estadoMascota } = etapa;
      agregar(evento.eventoId, evento.sincronizadoEnServidor, { tipo, texto, estadoMascota, severidad: 'info' });
    }
  }
  return avisos;
}

export function derivarAvisos(
  trabajos: readonly TrabajoParaAvisos[], conflictos: readonly ConflictoParaAviso[], rol: Rol,
): Aviso[] {
  const vigentes = trabajos.filter(({ proyeccion }) => proyeccion.estado !== 'cancelada');
  const porId = new Map(vigentes.map(({ proyeccion }) => [proyeccion.id, proyeccion]));
  const avisos = vigentes.flatMap((trabajo) => avisosDelTrabajo(trabajo, rol));
  if (rol !== 'mantenedor') {
    for (const conflicto of conflictos) {
      const ids = [...new Set(conflicto.intervencionIds)].sort();
      const [primero, ...otros] = ids.map((id) => porId.get(id));
      if (!primero || !otros.length || [primero, ...otros].some((plan) => !plan || plan.estado === 'aprobada')) continue;
      avisos.push({
        id: 'conflicto-nuevo:' + JSON.stringify([conflicto.reglaId, ids, conflicto.clave]),
        tipo: 'conflicto-nuevo', severidad: conflicto.severidad === 'bloquea' ? 'critica' : 'advertencia',
        intervencion: referencia(primero), texto: 'Conflicto entre trabajos. Revisa la planificación.',
        momento: conflicto.momento, estadoMascota: 'alerta',
      });
    }
  }
  return [...new Map(avisos.map((aviso) => [aviso.id, aviso])).values()]
    .sort((a, b) => b.momento.localeCompare(a.momento) || a.id.localeCompare(b.id));
}
