import type Database from 'better-sqlite3';
import { evaluarConflictos, type Intervencion } from '@compufest/dominio';
import { catalogoReglasV1 } from '../../../../packages/dominio/src/conflictos/catalogo.js';
import { ordenesChecklistPendientes } from '../../../../packages/dominio/src/sincronizacion/checklist.js';
import type {
  ActorV2, EventoPropuestoV2, ProyeccionV2,
} from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import { valorAceptableEntrega } from '../../../../packages/dominio/src/entrega/index.js';
import { ErrorRegistro } from './error-registro-v2.js';

export { ordenesChecklistPendientes } from '../../../../packages/dominio/src/sincronizacion/checklist.js';

const roles = {
  'intervencion-planificada': ['supervisor'],
  'intervencion-replanificada': ['supervisor'],
  'intervencion-iniciada': ['mantenedor'],
  'intervencion-cancelada': ['supervisor'],
  'respuesta-checklist': ['mantenedor', 'supervisor'],
  'hallazgo-registrado': ['mantenedor', 'supervisor'],
  'hallazgo-corregido': ['mantenedor', 'supervisor'],
  'hallazgo-cerrado': ['supervisor'],
  'entrega-registrada': ['mantenedor'],
  'recepcion-registrada': ['operador'],
  'verificacion-registrada': ['supervisor'],
  'aprobacion-registrada': ['supervisor'],
  'comentario-agregado': ['supervisor', 'operador', 'mantenedor'],
} satisfies Record<EventoPropuestoV2['tipo'], ActorV2['rol'][]>;

type Estado = ProyeccionV2['estado'];
const fasesActivas: Estado[] = ['planificada', 'en_curso', 'entregada', 'recibida', 'verificada'];

function denegar(mensaje: string): never {
  throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', mensaje);
}

function validarFase(estadoActual: Estado, ...estadosPermitidos: Estado[]) {
  if (!estadosPermitidos.includes(estadoActual)) {
    throw new ErrorRegistro(409, 'ETAPA_INVALIDA', 'La etapa actual no admite esta acción.', { estadoActual, estadosPermitidos });
  }
}

function comprobarChecklist(anterior: ProyeccionV2, actor: ActorV2) {
  const ordenes = ordenesChecklistPendientes(anterior, actor.id);
  if (ordenes.length > 0) {
    throw new ErrorRegistro(409, 'CHECKLIST_INCOMPLETA', 'Completa la lista y confirma el criterio de los puntos críticos.', { ordenes });
  }
}

function comprobarSegregacion(db: Database.Database, id: string, actor: ActorV2) {
  const participo = db.prepare(`
    SELECT 1 FROM eventos_v2 e
    WHERE e.intervencion_id=@id AND e.actor_id=@actor AND (
      e.tipo IN ('entrega-registrada', 'hallazgo-corregido') OR
      (e.tipo='respuesta-checklist' AND e.seq < (
        SELECT MIN(entrega.seq) FROM eventos_v2 entrega
        WHERE entrega.intervencion_id=@id AND entrega.tipo='entrega-registrada'
      ))
    ) LIMIT 1`).get({ id, actor: actor.id });
  if (participo) denegar('Pide la revisión a un supervisor ajeno a la ejecución.');
}

export function decidirEvento(
  db: Database.Database, actor: ActorV2, propuesta: EventoPropuestoV2, anterior: ProyeccionV2 | undefined,
): void {
  const { tipo } = propuesta;
  const permitidos: readonly ActorV2['rol'][] = roles[tipo];
  if (!permitidos.includes(actor.rol)) denegar('El rol actual no puede registrar esta acción.');
  if (tipo === 'comentario-agregado' && actor.rol === 'operador' && propuesta.datos.evidencias?.length) {
    denegar('El operador consulta las evidencias, no las sube.');
  }
  if (!anterior) return;
  const { estado, id } = anterior;
  const criticos = anterior.hallazgos.filter(({ abierto, severidad }) => abierto && severidad === 'crítica');
  // El crítico abierto no retiene la recepción del operador (acta CUX2-L2 r2, ADR 0012).
  if (criticos.length > 0 && (tipo === 'intervencion-cancelada'
    || tipo === 'verificacion-registrada' || tipo === 'aprobacion-registrada')) {
    throw new ErrorRegistro(409, 'HALLAZGO_CRITICO_ABIERTO', 'Revisa los hallazgos críticos abiertos.', {
      hallazgoIds: criticos.map(({ hallazgoId }) => hallazgoId),
    });
  }
  switch (tipo) {
    case 'intervencion-replanificada': {
      validarFase(estado, 'planificada');
      if (anterior.respuestas.length || anterior.hallazgos.length || anterior.custodia.length) {
        throw new ErrorRegistro(409, 'ETAPA_INVALIDA', 'La planificación tiene actividad de campo.', {
          estadoActual: estado, estadosPermitidos: [],
        });
      }
      const anteriorPlan = anterior.planResuelto.entrada;
      const normalizar = (valor?: string) => valor?.normalize('NFC').toLowerCase();
      if (normalizar(propuesta.datos.plan.numeroOrden) !== normalizar(anteriorPlan.numeroOrden)
        || normalizar(propuesta.datos.plan.numeroIot) !== normalizar(anteriorPlan.numeroIot)) {
        throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'La replanificación conserva los alias reservados.');
      }
      break;
    }
    case 'intervencion-iniciada':
      if (!actor.empresa || actor.empresa !== anterior.planResuelto.entrada.empresa.trim().normalize('NFC').toLowerCase()) {
        denegar('El inicio corresponde al mantenedor de la empresa del trabajo.');
      }
      validarFase(estado, 'planificada');
      break;
    case 'intervencion-cancelada':
      validarFase(estado, 'planificada');
      break;
    case 'respuesta-checklist': {
      validarFase(estado, ...(actor.rol === 'mantenedor' ? ['planificada', 'en_curso'] as const : fasesActivas));
      const { orden, valor, reemplazaEventoId } = propuesta.datos;
      const item = anterior.checklist.find((entrada) => entrada.orden === orden);
      const tipos = { si_no: 'boolean', medida: 'number', texto: 'string' } as const;
      if (!item || typeof valor !== tipos[item.tipoRespuesta]) {
        throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'Revisa el punto de la lista y el tipo de respuesta.');
      }
      const previa = anterior.respuestas.find((entrada) => entrada.orden === orden && entrada.actorId === actor.id);
      if (previa?.eventoId !== reemplazaEventoId) {
        throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'La corrección debe indicar la respuesta vigente.');
      }
      if (item.critico && valorAceptableEntrega(item, valor) === false && !criticos.some((hallazgo) => hallazgo.ordenChecklist === orden)) {
        throw new ErrorRegistro(409, 'CHECKLIST_INCOMPLETA', 'Registra primero el hallazgo crítico para este punto.', { ordenes: [orden] });
      }
      break;
    }
    case 'hallazgo-registrado': {
      const { hallazgoId, severidad, ordenChecklist } = propuesta.datos;
      const permiteReabrir = actor.rol === 'supervisor' && severidad === 'crítica';
      validarFase(estado, ...fasesActivas, ...(permiteReabrir ? ['aprobada'] as const : []));
      if (anterior.hallazgos.some((hallazgo) => hallazgo.hallazgoId === hallazgoId)
        || (ordenChecklist !== undefined && !anterior.checklist.some(({ orden }) => orden === ordenChecklist))) {
        throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'Revisa el identificador del hallazgo y el punto asociado.');
      }
      break;
    }
    case 'hallazgo-corregido':
    case 'hallazgo-cerrado': {
      validarFase(estado, ...fasesActivas);
      const hallazgo = anterior.hallazgos.find(({ hallazgoId }) => hallazgoId === propuesta.datos.hallazgoId);
      if (!hallazgo?.abierto) throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'Selecciona un hallazgo abierto.');
      if (tipo === 'hallazgo-cerrado') {
        if (hallazgo.correccionEventoId !== propuesta.datos.correccionEventoId) {
          throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'Selecciona la corrección vigente del hallazgo.');
        }
        const correccion = db.prepare('SELECT actor_id FROM eventos_v2 WHERE id=? AND intervencion_id=?')
          .get(hallazgo.correccionEventoId, id) as { actor_id: string } | undefined;
        if (!correccion || correccion.actor_id === actor.id) denegar('Pide el cierre a un supervisor ajeno a la corrección.');
      }
      break;
    }
    case 'entrega-registrada':
      validarFase(estado, 'planificada', 'en_curso');
      comprobarChecklist(anterior, actor);
      break;
    case 'recepcion-registrada':
      validarFase(estado, 'entregada');
      break;
    case 'verificacion-registrada':
      validarFase(estado, 'recibida');
      comprobarSegregacion(db, id, actor);
      comprobarChecklist(anterior, actor);
      break;
    case 'aprobacion-registrada':
      validarFase(estado, 'verificada');
      comprobarSegregacion(db, id, actor);
      break;
  }
}

function comoIntervencion(proyeccion: ProyeccionV2): Intervencion {
  const { entrada, zona } = proyeccion.planResuelto;
  return {
    ...entrada, zonasEstacion: entrada.zonasEstacion?.join(', '), numeroIot: proyeccion.id,
    zona, cuadrilla: entrada.cuadrilla ?? [],
  };
}

export function evaluarAprobacion(db: Database.Database, actual: ProyeccionV2): NonNullable<ProyeccionV2['evaluacionUltima']> {
  const versionCatalogoReglas = String(catalogoReglasV1.version);
  const { inicioUtc, finUtc } = actual.planResuelto;
  if (!inicioUtc || !finUtc) {
    throw new ErrorRegistro(409, 'REGLA_BLOQUEANTE', 'Confirma el horario para evaluar el solape.', {
      versionCatalogoReglas, reglaIds: ['R01'],
    });
  }
  const filas = db.prepare(`
    SELECT estado_json FROM proyecciones_v2
    WHERE intervencion_id<>? AND estado<>'cancelada' AND
      (inicio_utc IS NULL OR fin_utc IS NULL OR (inicio_utc<? AND fin_utc>?))`)
    .all(actual.id, finUtc, inicioUtc) as Array<{ estado_json: string }>;
  const otros = filas.map(({ estado_json }) => JSON.parse(estado_json) as ProyeccionV2);
  const decisiones = otros.flatMap((otro) => {
    const { planResuelto: plan } = otro;
    const zona = actual.planResuelto.zona;
    const relacionada = plan.zona.codigo === zona.codigo || (zona.adyacentes || plan.zona.adyacentes
      ? !!(zona.adyacentes?.includes(plan.zona.codigo) || plan.zona.adyacentes?.includes(zona.codigo))
      : Math.abs(zona.ordenLineal - plan.zona.ordenLineal) === 1);
    const fechas = [actual.planResuelto.entrada.inicio.fecha, actual.planResuelto.entrada.fin?.fecha];
    if (!plan.inicioUtc || !plan.finUtc) {
      return relacionada && fechas.includes(plan.entrada.inicio.fecha) ? [{
        reglaId: 'R01', decision: 'indeterminado', severidad: 'bloquea', parametros: {},
        explicacion: 'Falta confirmar el horario de un trabajo en zona relacionada.', intervencionIds: [actual.id, otro.id],
      }] : [];
    }
    return evaluarConflictos([actual, otro].map(comoIntervencion)).map((conflicto) => ({
      reglaId: conflicto.reglaId, decision: conflicto.decision ?? 'indeterminado',
      severidad: conflicto.severidad ?? 'bloquea',
      parametros: (conflicto.parametros ?? {}) as NonNullable<ProyeccionV2['evaluacionUltima']>['decisiones'][number]['parametros'],
      explicacion: conflicto.explicacion, intervencionIds: [actual.id, otro.id],
    }));
  });
  const reglaIds = [...new Set(decisiones.filter(({ severidad }) => severidad === 'bloquea').map(({ reglaId }) => reglaId))];
  if (reglaIds.length > 0) {
    throw new ErrorRegistro(409, 'REGLA_BLOQUEANTE', 'Revisa las reglas de planificación que impiden la aprobación.', {
      versionCatalogoReglas, reglaIds,
    });
  }
  return { versionCatalogoReglas, decisiones };
}
