import type { VistaEntrega } from '../../../../../packages/dominio/src/entrega/contrato.js';
import { VistaEntregaSchema } from '../../../../../packages/dominio/src/entrega/contrato.js';
import type { RolSimulado } from '../../carcasa/rol-simulado.js';
import { obtenerDispositivoId } from '../../datos/outbox.js';
import type { EventoPropuestoV2 } from '../../datos/contrato-v2.js';
import { alcanceSinRed, guardarCopia, leerCopia, leerSesion, SinConexion, type ContextoLectura } from '../trabajos/fuente.js';

export const rutaEntrega = (id: string) => `/api/entrega/${encodeURIComponent(id)}`;

export class IntervencionNoEncontrada extends Error {
  constructor() { super('Intervención no encontrada.'); }
}

export async function exigirRespuesta(respuesta: Response): Promise<Response> {
  if (respuesta.ok) return respuesta;
  const cuerpo = await respuesta.json().catch(() => null) as {
    error?: string | { mensaje?: string };
    bloqueos?: { mensaje: string }[];
  } | null;
  const mensaje = typeof cuerpo?.error === 'string' ? cuerpo.error : cuerpo?.error?.mensaje;
  throw new Error([mensaje ?? `El servidor respondió ${respuesta.status}. Reintenta la consulta.`,
    ...cuerpo?.bloqueos?.map((bloqueo) => bloqueo.mensaje) ?? []].join(' '));
}

/** Un fetch que no llega al servidor (sin red, laptop apagada) lanza `SinConexion`, no un TypeError cualquiera. */
async function pedir(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new SinConexion('No se alcanza el servidor de la laptop.', { cause: error });
  }
}

export async function cabecerasRegistro(rol: RolSimulado, signal?: AbortSignal): Promise<Record<string, string>> {
  const respuesta = await pedir('/api/v2/sesion', { headers: { 'X-Actor-Id': rol }, cache: 'no-store', signal });
  if (respuesta.status === 501) return {};
  await exigirRespuesta(respuesta);
  const sesion = await respuesta.json() as { servidorId: string; revisionPermisos: string };
  return {
    'X-Actor-Id': rol,
    'X-Servidor-Id': sesion.servidorId,
    'X-Revision-Permisos': sesion.revisionPermisos,
  };
}

export async function obtenerVista(
  id: string, rol: RolSimulado, signal: AbortSignal,
): Promise<{ vista: VistaEntrega; cabeceras: Record<string, string> }> {
  const cabeceras = await cabecerasRegistro(rol, signal);
  const respuesta = await pedir(`${rutaEntrega(id)}?rol=${rol}`, {
    headers: cabeceras, cache: 'no-store', signal,
  });
  if (respuesta.status === 404 && id !== 'demo') throw new IntervencionNoEncontrada();
  await exigirRespuesta(respuesta);
  return { vista: VistaEntregaSchema.parse(await respuesta.json()), cabeceras };
}

export async function prepararPropuesta(
  id: string, version: number, tipo: string, datos: EventoPropuestoV2['datos'],
): Promise<EventoPropuestoV2> {
  return {
    id: crypto.randomUUID(), dispositivoId: await obtenerDispositivoId(), intervencionId: id,
    versionBase: version, capturadoEnDispositivo: new Date().toISOString(), tipo, datos,
  };
}

export async function registrarEnComun(propuesta: EventoPropuestoV2, cabeceras: Record<string, string>): Promise<void> {
  await exigirRespuesta(await fetch('/api/v2/eventos', {
    method: 'POST', headers: { ...cabeceras, 'Content-Type': 'application/json' }, body: JSON.stringify(propuesta),
  }));
}

export async function subirEvidencia(id: string, foto: File, cabeceras: Record<string, string>): Promise<string> {
  if (foto.type !== 'image/jpeg' || !foto.size || foto.size > 2_097_152) {
    throw new Error('Selecciona una foto JPEG de hasta 2 MiB.');
  }
  const bytes = await foto.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  await exigirRespuesta(await fetch(rutaFoto(id, sha256), {
    method: 'PUT', headers: { ...cabeceras, 'Content-Type': 'image/jpeg' }, body: bytes,
  }));
  return sha256;
}

export function rutaFoto(id: string, sha256: string): string {
  return `/api/v2/intervenciones/${encodeURIComponent(id)}/evidencias/${sha256}`;
}

/* ---------- Copia en el teléfono (FICHA-ADJ r3, P2-1 de REV-OF-FICHA-r2) ---------- */

export interface VistaGuardada { vista: VistaEntrega; cabeceras: Record<string, string>; guardadaEn?: string }

/** La copia vale solo para la sesión con la que se leyó: mismo servidor, revisión de permisos y actor. */
const delAlcance = (alcance: ContextoLectura, cabeceras: Record<string, string>) =>
  cabeceras['X-Servidor-Id'] === alcance.servidorId && cabeceras['X-Revision-Permisos'] === alcance.revisionPermisos
  && cabeceras['X-Actor-Id'] === alcance.actorId;

const esVistaGuardada = (valor: unknown): valor is VistaGuardada => {
  if (!valor || typeof valor !== 'object') return false;
  const { vista, cabeceras } = valor as Partial<VistaGuardada>;
  return Boolean(cabeceras) && typeof cabeceras === 'object' && VistaEntregaSchema.safeParse(vista).success;
};

/** Última huella guardada por alcance (con su vigencia) y trabajo: evita reescribir la copia en cada sondeo. */
const ultimasGuardadas = new Map<string, string>();
const GUARDADAS_EN_MEMORIA = 16;

/**
 * Guarda la vista leída en la copia del teléfono, en el alcance de la sesión (el mismo que borra las copias si el
 * servidor rechaza la sesión o cambian los permisos). Solo escribe si cambió algo más que la hora de la consulta.
 */
export async function guardarVistaLocal(id: string, rol: RolSimulado, { vista, cabeceras }: VistaGuardada, signal: AbortSignal) {
  // Sin sesión del registro (servidor sin v2, respuesta 501) no hay alcance con que guardarla.
  if (!cabeceras['X-Servidor-Id'] || !cabeceras['X-Revision-Permisos']) return;
  try {
    let alcance = await alcanceSinRed(rol);
    if (!alcance || !delAlcance(alcance, cabeceras)) alcance = (await leerSesion(rol, signal)).alcance;
    if (!delAlcance(alcance, cabeceras)) return;
    const clave = JSON.stringify([rol, alcance.vigencia, id]);
    const huella = JSON.stringify({ ...vista, consultadoEn: '' });
    if (ultimasGuardadas.get(clave) === huella) return;
    await guardarCopia(alcance, 'entrega', id, { vista, cabeceras }, 'servidor');
    ultimasGuardadas.delete(clave);
    ultimasGuardadas.set(clave, huella);
    if (ultimasGuardadas.size > GUARDADAS_EN_MEMORIA) ultimasGuardadas.delete(ultimasGuardadas.keys().next().value!);
  } catch {
    // Sin copia, la entrega sin red sigue como antes: pide conexión.
  }
}

/** La última vista guardada de este trabajo en el alcance vigente de este rol, o nada. */
export async function leerVistaLocal(id: string, rol: RolSimulado): Promise<VistaGuardada | undefined> {
  try {
    const alcance = await alcanceSinRed(rol);
    if (!alcance) return undefined;
    const copia = await leerCopia(alcance, 'entrega', id, esVistaGuardada);
    if (!copia || !delAlcance(alcance, copia.valor.cabeceras)) return undefined;
    return { ...copia.valor, guardadaEn: copia.guardadaEn };
  } catch {
    return undefined;
  }
}
