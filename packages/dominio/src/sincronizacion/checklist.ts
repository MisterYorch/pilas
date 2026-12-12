import { valorAceptableEntrega } from '../entrega/index.js';
import type { ProyeccionV2 } from './contrato.js';

export function ordenesChecklistPendientes(proyeccion: ProyeccionV2, actorId: string): number[] {
  const respuestas = new Map(proyeccion.respuestas.filter((respuesta) => respuesta.actorId === actorId)
    .map(({ orden, valor }) => [orden, valor]));
  return proyeccion.checklist.filter((item) => {
    const valor = respuestas.get(item.orden);
    return valor === undefined || (item.critico && valorAceptableEntrega(item, valor) === undefined);
  }).map(({ orden }) => orden);
}
