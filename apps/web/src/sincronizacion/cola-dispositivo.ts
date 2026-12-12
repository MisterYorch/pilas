import { abrirBaseLocal } from '../datos/base-local.js';
import { leerEstadoCola, reintentarSincronizacion, sincronizar } from '../datos/outbox.js';

export async function hayCapturasEnCola() {
  const db = await abrirBaseLocal();
  const tx = db.transaction(['outbox', 'outboxLegado']);
  const conteos = await Promise.all([tx.objectStore('outbox').count(), tx.objectStore('outboxLegado').count()]);
  return conteos.some((total) => total > 0);
}

/** Cada captura conserva el alcance original. El registro valida los permisos al enviar. */
export async function sincronizarColasDelDispositivo(): Promise<boolean> {
  const db = await abrirBaseLocal();
  const capturas = await db.getAll('outbox');
  const alcances = new Map(capturas.map(({ alcance, contexto }) => [alcance, contexto]));
  const legado = await sincronizar();
  let quedanReintentos = legado.pendientes > 0;
  for (const alcance of alcances.values()) {
    if (alcance.servidorId === 'sin-sesion') continue;
    await reintentarSincronizacion(alcance);
    const cola = await leerEstadoCola(alcance);
    if (cola.estadoServidor !== 'contexto-cambio' && cola.pendientes > cola.enRevision) quedanReintentos = true;
  }
  return quedanReintentos;
}
