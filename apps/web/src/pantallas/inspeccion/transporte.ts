import type { CapturaPendiente } from '../../datos/contrato-v2.js';
import { leerEstadoCola, leerIncidencia, reintentarSincronizacion, sincronizar, type AlcanceLocal } from '../../datos/outbox.js';

// Envío del registro común (C-SYNC): reintentos, ACK, concesión entre pestañas y feed viven en datos/outbox.ts.
export interface ResultadoEnvio {
  enviados: number;
  pendientes: number;
  fallo: 'sin_red' | 'servidor' | 'rechazado' | null;
}

export async function sincronizarCampo(alcance: AlcanceLocal, ahora = false): Promise<ResultadoEnvio> {
  const { enviados, pendientes } = await (ahora ? reintentarSincronizacion(alcance) : sincronizar(alcance));
  if (pendientes === 0) return { enviados, pendientes, fallo: null };
  if (globalThis.navigator?.onLine === false) return { enviados, pendientes, fallo: 'sin_red' };
  const { enRevision } = await leerEstadoCola(alcance);
  return { enviados, pendientes, fallo: enRevision > 0 ? 'rechazado' : 'servidor' };
}

export async function leerEnvioCampo(
  alcance: AlcanceLocal, capturas: readonly CapturaPendiente[],
): Promise<Pick<ResultadoEnvio, 'pendientes' | 'fallo'>> {
  const { pendientes, enRevision, estadoServidor } = await leerEstadoCola(alcance);
  if (pendientes === 0) return { pendientes, fallo: null };
  if (!navigator.onLine) return { pendientes, fallo: 'sin_red' };
  if (enRevision > 0) return { pendientes, fallo: 'rechazado' };
  if (estadoServidor === 'sin-contacto' || estadoServidor === 'contexto-cambio') return { pendientes, fallo: 'servidor' };
  // Puede haber capturas pendientes mientras otra vista envía. Solo una incidencia guardada acredita el fallo.
  const incidencias = await Promise.all(capturas.map(({ propuesta }) => leerIncidencia(alcance, propuesta.id)));
  return { pendientes, fallo: incidencias.some(Boolean) ? 'servidor' : null };
}
