import type { RespuestaPreventivo } from '@compufest/dominio';

// TMP-153 · Lectura de GET /v2/preventivo con la sesión simulada del rol activo.
export const SEMANAS_PREVENTIVO = ['4', '8', '12', '26'] as const;
export type SemanasPreventivo = typeof SEMANAS_PREVENTIVO[number];

const mensajes = new Map([
  ['SOLICITUD_INVALIDA', 'Elige un período de 4, 8, 12 o 26 semanas.'],
  ['ACTOR_NO_RECONOCIDO', 'Vuelve a elegir tu rol en la cabecera.'],
  ['ACCION_NO_PERMITIDA', 'Tu rol no puede consultar este plan. Cambia de rol en la cabecera.'],
  ['CONTEXTO_CAMBIO', 'La sesión cambió. Vuelve a consultar.'],
  ['REINTENTAR', 'El registro está ocupado. Vuelve a consultar en unos segundos.'],
]);

async function leer(respuesta: Response): Promise<unknown> {
  if (respuesta.ok) return respuesta.json();
  const cuerpo: { error?: { codigo?: string } } | null = await respuesta.json().catch(() => null);
  throw new Error(mensajes.get(cuerpo?.error?.codigo ?? '') ?? 'El servidor no devolvió las fechas. Vuelve a consultar.');
}

type Rol = 'supervisor' | 'mantenedor' | 'operador';

export async function consultarPreventivo(rol: Rol, semanas: SemanasPreventivo, signal: AbortSignal): Promise<RespuestaPreventivo> {
  const base = { 'X-Actor-Id': rol };
  const sesion = await leer(await fetch('/api/v2/sesion', { headers: base, signal, cache: 'no-store' })) as {
    servidorId?: unknown; revisionPermisos?: unknown;
  };
  if (typeof sesion.servidorId !== 'string' || typeof sesion.revisionPermisos !== 'string') {
    throw new Error('La sesión no está disponible. Actualiza la página y vuelve a consultar.');
  }
  const headers = { ...base, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos };
  return await leer(await fetch(`/api/v2/preventivo?semanas=${semanas}`, { headers, signal, cache: 'no-store' })) as RespuestaPreventivo;
}
