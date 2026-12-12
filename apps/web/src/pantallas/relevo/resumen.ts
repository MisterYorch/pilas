import type { EventoPropuestoV2 } from '../../datos/contrato-v2.js';

type PlanResuelto = { entrada?: { numeroIot?: unknown; numeroOrden?: unknown } };

/** La sincronización guarda la proyección directa y la ficha la guarda dentro de su copia. */
export function rotuloDeTrabajo(estado: unknown): string | undefined {
  const copia = estado as { planResuelto?: PlanResuelto; proyeccion?: { planResuelto?: PlanResuelto } } | undefined;
  const entrada = (copia?.planResuelto ?? copia?.proyeccion?.planResuelto)?.entrada;
  const rotulo = entrada?.numeroIot ?? entrada?.numeroOrden;
  return typeof rotulo === 'string' ? rotulo : undefined;
}

const ACCIONES: Record<string, string> = {
  'intervencion-iniciada': 'Inicio del trabajo',
  'respuesta-checklist': 'Respuesta de la lista de chequeo',
  'hallazgo-registrado': 'Hallazgo',
  'hallazgo-corregido': 'Corrección de hallazgo',
  'hallazgo-cerrado': 'Cierre de hallazgo',
  'entrega-registrada': 'Entrega de la vía',
  'recepcion-registrada': 'Recepción de la vía',
  'verificacion-registrada': 'Verificación',
  'aprobacion-registrada': 'Aprobación',
  'intervencion-cancelada': 'Cancelación',
  'comentario-agregado': 'Comentario',
};

const CLASES: Record<string, string> = { observacion: 'Observación', no_conformidad: 'No conformidad' };

function valorLegible(valor: unknown) {
  if (valor === true) return 'Sí';
  if (valor === false) return 'No';
  return String(valor);
}

/** Qué registró la captura, en lenguaje de campo, para la vista previa del relevo y la lista del emisor. */
export function detalleDe({ tipo, datos }: Pick<EventoPropuestoV2, 'tipo'> & Partial<Pick<EventoPropuestoV2, 'datos'>>): { accion: string; detalle: string | null } {
  const accion = ACCIONES[tipo] ?? 'Registro';
  if (!datos) return { accion, detalle: null };
  if (tipo === 'respuesta-checklist') return { accion, detalle: `Punto ${String(datos.orden)}: ${valorLegible(datos.valor)}` };
  if (tipo === 'hallazgo-registrado') {
    return { accion, detalle: `${CLASES[String(datos.clase)] ?? 'Hallazgo'} ${String(datos.severidad)}: ${String(datos.descripcion)}` };
  }
  if (tipo === 'comentario-agregado') return { accion, detalle: `«${String(datos.texto)}»` };
  if (typeof datos.observacion === 'string') return { accion, detalle: datos.observacion };
  if (typeof datos.motivo === 'string') return { accion, detalle: datos.motivo };
  return { accion, detalle: null };
}

/** «1 registro», «3 registros»: la misma forma en el teléfono y en la laptop. */
export function contar(n: number, singular: string, plural: string) {
  return `${n} ${n === 1 ? singular : plural}`;
}
