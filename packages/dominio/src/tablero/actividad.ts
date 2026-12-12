import { HashV2Schema, type EventoConfirmadoV2, type EventoPropuestoV2 } from '../sincronizacion/contrato.js';
import type { ActividadItem } from './contrato.js';

const resumenes = {
  'intervencion-planificada': 'Planificó la intervención.',
  'intervencion-replanificada': 'Actualizó la planificación.',
  'intervencion-iniciada': 'Inició el trabajo.',
  'intervencion-cancelada': 'Canceló la intervención.',
  'respuesta-checklist': 'Registró una respuesta de la lista de chequeo.',
  'hallazgo-registrado': 'Registró un hallazgo.',
  'hallazgo-corregido': 'Registró la corrección de un hallazgo.',
  'hallazgo-cerrado': 'Cerró un hallazgo.',
  'entrega-registrada': 'Registró la entrega de la vía.',
  'recepcion-registrada': 'Registró la recepción de la vía.',
  'verificacion-registrada': 'Registró la verificación del trabajo.',
  'aprobacion-registrada': 'Aprobó la intervención.',
  'comentario-agregado': 'Agregó un comentario.',
} satisfies Record<EventoPropuestoV2['tipo'], string>;

const rotuloPorRol = { mantenedor: 'Mantenedor', operador: 'Operador', supervisor: 'Supervisor' };

export function resumirActividad(evento: EventoConfirmadoV2, empresa: string | null): ActividadItem {
  const { id, tipo, actor, datos } = evento;
  const resumen = evento.importacionId
    ? (tipo === 'intervencion-replanificada' ? 'Actualizó el plan desde una importación.' : 'Importó la intervención.')
    : Object.hasOwn(resumenes, tipo) ? resumenes[tipo as keyof typeof resumenes] : 'Registró actividad en la intervención.';
  const texto = tipo === 'comentario-agregado' ? datos.texto : datos.observacion ?? datos.motivo ?? datos.descripcion;
  const fotos = Array.isArray(datos.evidencias) ? datos.evidencias : [];
  const nombre = actor.id === 'supervisor-revisor' ? 'Supervisor revisor' : rotuloPorRol[actor.rol];
  return {
    id, tipo, momento: evento.sincronizadoEnServidor,
    actor: { rol: actor.rol, nombre, empresa },
    resumen, texto: typeof texto === 'string' ? texto : null,
    adjuntos: fotos.flatMap((foto) => {
      const id = HashV2Schema.safeParse(foto);
      return id.success ? [{ tipo: 'foto', id: id.data }] : [];
    }),
  };
}
