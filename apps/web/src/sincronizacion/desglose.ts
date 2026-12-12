import type { EventoPropuestoV2 } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import { abrirBaseLocal } from '../datos/base-local.js';
import { leerIncidencia, type AlcanceLocal } from '../datos/outbox.js';
import { claveDeAlcance } from './transporte.js';

// Lectura de solo consulta para el popover del indicador: cada captura pendiente del alcance, con su hora y su
// estado. No escribe ni toca el transporte ni la cola; usa las mismas claves públicas que leerEstadoCola.
export interface PendienteDesglose {
  id: string;
  tipo: string;
  capturadoEn: string;
  estado: 'en-espera' | 'reintento' | 'revision';
  reintentoEn?: number;
}

export async function leerDesgloseCola(alcance: AlcanceLocal, ahora = Date.now()): Promise<PendienteDesglose[]> {
  const db = await abrirBaseLocal();
  const clave = claveDeAlcance(alcance);
  const capturas = await db.getAllFromIndex('outbox', 'porProximoIntento', IDBKeyRange.bound([clave, 0], [clave, Number.MAX_SAFE_INTEGER]));
  const incidencias = await Promise.all(capturas.map(({ propuesta }) => leerIncidencia(alcance, propuesta.id)));
  return capturas
    .map(({ propuesta, proximoIntento }, i) => ({
      id: propuesta.id,
      tipo: propuesta.tipo,
      capturadoEn: propuesta.capturadoEnDispositivo,
      estado: incidencias[i]?.revision ? 'revision' as const : proximoIntento > ahora ? 'reintento' as const : 'en-espera' as const,
      reintentoEn: proximoIntento > ahora ? proximoIntento : undefined,
    }))
    .sort((a, b) => a.capturadoEn.localeCompare(b.capturadoEn));
}

const TIPOS = {
  'intervencion-planificada': 'Intervención planificada',
  'intervencion-replanificada': 'Intervención replanificada',
  'intervencion-iniciada': 'Intervención iniciada',
  'intervencion-cancelada': 'Intervención cancelada',
  'respuesta-checklist': 'Respuesta de la lista de chequeo',
  'hallazgo-registrado': 'Hallazgo',
  'hallazgo-corregido': 'Corrección de hallazgo',
  'hallazgo-cerrado': 'Cierre de hallazgo',
  'entrega-registrada': 'Entrega',
  'recepcion-registrada': 'Recepción',
  'verificacion-registrada': 'Verificación',
  'aprobacion-registrada': 'Aprobación',
  'comentario-agregado': 'Comentario',
} satisfies Record<EventoPropuestoV2['tipo'], string>;

export const nombreTipo = (tipo: string) => Object.hasOwn(TIPOS, tipo) ? TIPOS[tipo as keyof typeof TIPOS] : 'Cambio guardado';

export const horaCorta = (iso: string | number) => {
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? 'hora no consta' : fecha.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false });
};
