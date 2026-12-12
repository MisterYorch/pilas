import { NOMBRE_ROL, type Rol, type TrabajoTablero } from './modelo.js';

/** Secciones de la ficha a las que lleva una acción. Inspección y Entrega viven dentro de la ficha (ADR 0011). */
export type DestinoFicha = 'inspeccion' | 'entrega' | 'actividad';

export interface AccionFicha {
  /** Verbo de la acción, corto: cabe en la barra flotante a 320 px. */
  texto: string;
  /** Qué pasa al pulsarla o por qué no le toca a este rol. Se lee como descripción del botón. */
  detalle: string;
  destino: DestinoFicha;
  /** `true` si el paso le toca al rol simulado: el botón va en grafito; si no, en tono suave. */
  propia: boolean;
}

const quien = (rol: Rol) => `Le toca al ${NOMBRE_ROL[rol].toLowerCase()}`;

function puntosPendientes(pendiente: number | null): string {
  if (pendiente === null) return 'Lista de chequeo de este trabajo';
  return pendiente === 1 ? 'Falta 1 punto de la lista' : `Faltan ${pendiente} puntos de la lista`;
}

/**
 * UNA acción principal para la barra flotante, según el estado del trabajo y el rol (FICHA-MOVIL, TMP-96).
 * La acción lleva a la sección donde se confirma: la barra nunca firma sola una etapa de la cadena de custodia,
 * porque la entrega pide foto y la aprobación, confirmación, y ambas muestran antes sus bloqueos.
 */
export function accionPrincipal(trabajo: TrabajoTablero, rol: Rol): AccionFicha {
  const { estado, checklistPendiente } = trabajo;
  const inspeccionAbierta = checklistPendiente === null || checklistPendiente > 0;
  switch (estado) {
    case 'planificada':
    case 'en_curso':
      if (rol === 'operador') return { texto: 'Ver la entrega', detalle: quien('mantenedor'), destino: 'entrega', propia: false };
      if (inspeccionAbierta) {
        return {
          texto: rol === 'supervisor' ? 'Revisar inspección' : estado === 'planificada' ? 'Empezar inspección' : 'Seguir inspección',
          detalle: puntosPendientes(checklistPendiente),
          destino: 'inspeccion',
          // El paso es del mantenedor; el supervisor puede revisar y registrar, pero no le toca (necesitaAccion).
          propia: rol === 'mantenedor',
        };
      }
      return rol === 'mantenedor'
        ? { texto: 'Entregar', detalle: 'Foto y firma en Entrega de vía', destino: 'entrega', propia: true }
        : { texto: 'Ver la entrega', detalle: quien('mantenedor'), destino: 'entrega', propia: false };
    case 'entregada':
      return rol === 'operador'
        ? { texto: 'Recibir', detalle: 'Confirma la recepción en Entrega de vía', destino: 'entrega', propia: true }
        : { texto: 'Ver la entrega', detalle: quien('operador'), destino: 'entrega', propia: false };
    case 'recibida':
      // La verificación exige el punto propio del supervisor en la lista (CHECKLIST_INCOMPLETA): primero ese punto,
      // en vez de llevar a un «Verificar entrega» desactivado.
      if (rol === 'supervisor' && checklistPendiente !== null && checklistPendiente > 0) {
        return { texto: 'Responder tu lista', detalle: puntosPendientes(checklistPendiente), destino: 'inspeccion', propia: true };
      }
      return rol === 'supervisor'
        ? { texto: 'Verificar', detalle: 'Revisa y firma en Entrega de vía', destino: 'entrega', propia: true }
        : { texto: 'Ver la entrega', detalle: quien('supervisor'), destino: 'entrega', propia: false };
    case 'verificada':
      return rol === 'supervisor'
        ? {
          texto: 'Aprobar',
          detalle: trabajo.criticosAbiertos > 0 ? 'Bloqueada: hay un hallazgo crítico abierto' : 'Confirma la aprobación en Entrega de vía',
          destino: 'entrega',
          propia: true,
        }
        : { texto: 'Ver la entrega', detalle: quien('supervisor'), destino: 'entrega', propia: false };
    case 'aprobada':
      return { texto: 'Ver la cadena', detalle: 'Trabajo aprobado', destino: 'entrega', propia: false };
    case 'cancelada':
    default:
      return { texto: 'Ver actividad', detalle: 'Trabajo cancelado', destino: 'actividad', propia: false };
  }
}

/** Nombre visible de cada sección, el mismo que su encabezado en la ficha. */
export const NOMBRE_DESTINO: Record<DestinoFicha, string> = {
  inspeccion: 'Inspección',
  entrega: 'Entrega de vía',
  actividad: 'Actividad',
};
