import { VistaEntregaSchema, type VistaEntrega } from '../../../../../packages/dominio/src/entrega/contrato.js';
import type { RolSimulado } from '../../carcasa/rol-simulado.js';
import { abrirBaseLocal } from '../../datos/base-local.js';
import type { CapturaPendiente, EventoConfirmadoV2 } from '../../datos/contrato-v2.js';
import { guardarCaptura, leerAck, leerIncidencia, obtenerDispositivoId, type AlcanceLocal } from '../../datos/outbox.js';
import { claveDeAlcance, enviarV2 } from '../../sincronizacion/transporte.js';
import { abrirSesion } from '../inspeccion/campo.js';
import { prepararFoto, type FotoPreparada } from '../inspeccion/foto.js';

/**
 * Evidencia donde se pide (OF-FICHA, TMP-121): la corrección de un hallazgo con su foto va por la cola del teléfono,
 * la misma de la inspección. `enviarV2` sube la foto con el PUT de evidencias y registra el evento; sin red queda
 * en IndexedDB y sale sola al volver la conexión. La foto se comprime en el teléfono (JPEG de hasta 2 MiB).
 */

/** Lo que se lee de cada captura del outbox para calcular la base. */
type CapturaEnCola = { alcance: string; propuesta: { id: string; intervencionId: string; tipo: string } };

/**
 * Base de la corrección: la versión leída de la entrega más los cambios operativos de este trabajo que esperan antes
 * en la cola (se publican primero, por `predecesores`). Los comentarios no mueven la versión operativa.
 */
export function baseDeCorreccion(
  version: number, cola: readonly CapturaEnCola[], { alcance, intervencionId }: { alcance: string; intervencionId: string },
): { versionBase: number; predecesores: string[] } {
  const anteriores = cola.filter((captura) => captura.alcance === alcance && captura.propuesta.intervencionId === intervencionId);
  return {
    versionBase: version + anteriores.filter(({ propuesta }) => propuesta.tipo !== 'comentario-agregado').length,
    predecesores: anteriores.map(({ propuesta }) => propuesta.id),
  };
}

/** La sesión con la que se leyó la entrega; sin ella (respuesta 501 o sin red al abrir), la última de este teléfono. */
async function alcanceDe(cabeceras: Record<string, string>, rol: RolSimulado): Promise<AlcanceLocal> {
  const servidorId = cabeceras['X-Servidor-Id'];
  const revisionPermisos = cabeceras['X-Revision-Permisos'];
  if (servidorId && revisionPermisos) {
    return { servidorId, revisionPermisos, actorId: cabeceras['X-Actor-Id'] ?? rol, dispositivoId: await obtenerDispositivoId() };
  }
  return abrirSesion(rol);
}

export interface CorreccionRegistrada {
  id: string;
  /** Acuse del registro: el estado confirmado de la corrección, sin esperar a otra lectura. Sin él, sigue en cola. */
  ack?: EventoConfirmadoV2;
  foto: FotoPreparada;
  alcance: AlcanceLocal;
}

export async function registrarCorreccion({ intervencionId, version, hallazgoId, descripcion, archivo, cabeceras, rol }: {
  intervencionId: string;
  version: number;
  hallazgoId: string;
  descripcion: string;
  archivo: File;
  cabeceras: Record<string, string>;
  rol: RolSimulado;
}): Promise<CorreccionRegistrada> {
  const foto = await prepararFoto(archivo);
  const alcance = await alcanceDe(cabeceras, rol);
  const cola = await abrirBaseLocal().then((db) => db.getAll('outbox')) as CapturaPendiente[];
  const { versionBase, predecesores } = baseDeCorreccion(version, cola, { alcance: claveDeAlcance(alcance), intervencionId });
  const id = crypto.randomUUID();
  await guardarCaptura(alcance, {
    id,
    dispositivoId: alcance.dispositivoId,
    intervencionId,
    versionBase,
    capturadoEnDispositivo: new Date().toISOString(),
    tipo: 'hallazgo-corregido',
    datos: { hallazgoId, descripcion, evidencias: [foto.sha256] },
    predecesores,
  }, [{ sha256: foto.sha256, bytes: foto.bytes }]);
  // Aunque corra el sondeo del indicador, la vuelta relee la cola y publica ya, sin esperar a descargar el feed.
  await enviarV2(alcance).catch(() => undefined);
  const [ack, incidencia] = await Promise.all([leerAck(alcance, id), leerIncidencia(alcance, id)]);
  if (!ack && incidencia?.revision) {
    throw new Error(MENSAJE_RECHAZO_CORRECCION);
  }
  return { id, ack, foto, alcance };
}

export type EstadoEnvioCorreccion = { estado: 'confirmada'; ack: EventoConfirmadoV2 } | { estado: 'rechazada' | 'en-cola' };

/** Tras volver la red se envía y se consulta: confirmada (con su acuse), rechazada (queda en revisión) o aún en cola. */
export async function confirmarCorreccion(
  { id, alcance }: Pick<CorreccionRegistrada, 'id' | 'alcance'>,
): Promise<EstadoEnvioCorreccion> {
  await enviarV2(alcance).catch(() => undefined);
  const [ack, incidencia] = await Promise.all([leerAck(alcance, id), leerIncidencia(alcance, id)]);
  if (ack) return { estado: 'confirmada', ack };
  return { estado: incidencia?.revision ? 'rechazada' : 'en-cola' };
}

/**
 * La vista con la corrección que el registro acaba de confirmar (su acuse), para que el hallazgo pase a «Pendiente de
 * cierre» sin esperar a la siguiente lectura. Sigue la regla de `proyectarEntrega` (dominio): la corrección queda en el
 * hallazgo abierto y su autor entre los ejecutores. Si la regla cambiaría el estado (corrección sobre un trabajo
 * verificado: vuelve a recibido y cambian los bloqueos) o la ignora (aprobado, sin fotos, hallazgo cerrado), la vista
 * no cambia y manda la lectura que sigue. Tampoco cambia si ya es de esa versión o posterior.
 */
export function conCorreccionConfirmada(vista: VistaEntrega, ack: EventoConfirmadoV2): VistaEntrega {
  if (ack.tipo !== 'hallazgo-corregido' || ack.intervencionId !== vista.id) return vista;
  const { proyeccion } = vista;
  const { hallazgoId, evidencias, versionOperativa } = ack.datos;
  const version = typeof versionOperativa === 'number' ? versionOperativa : ack.version;
  const fotos = Array.isArray(evidencias) ? evidencias.filter((hash) => typeof hash === 'string') : [];
  const indice = proyeccion.hallazgos.findIndex(({ registro }) => registro.datos.hallazgoId === hallazgoId);
  if (indice < 0 || proyeccion.hallazgos[indice]!.cierre || !fotos.length || version <= proyeccion.version
    || proyeccion.estado === 'verificada' || proyeccion.estado === 'aprobada') return vista;
  // La misma identidad con que el dominio cuenta a los ejecutores (`identidad` en entrega/index.ts).
  const ejecutor = ack.actor.id.normalize('NFC').trim().toLowerCase();
  const nueva = VistaEntregaSchema.safeParse({
    ...vista,
    proyeccion: {
      ...proyeccion, version,
      hallazgos: proyeccion.hallazgos.map((hallazgo, i) => i === indice ? { ...hallazgo, correccion: ack } : hallazgo),
      ejecutores: proyeccion.ejecutores.includes(ejecutor) ? proyeccion.ejecutores : [...proyeccion.ejecutores, ejecutor],
    },
    // La foto subió con el PUT de evidencias antes del acuse.
    evidenciasDisponibles: [...new Set([...vista.evidenciasDisponibles, ...fotos])],
  });
  return nueva.success ? nueva.data : vista;
}

/** Lo que se lee de una corrección guardada en la cola (OF-FICHA r2, P2-1). */
type CapturaCorreccion = {
  alcance: string;
  ordenLocal: number;
  propuesta: { id: string; intervencionId: string; tipo: string; datos: Record<string, unknown> };
};

export interface CorreccionEnColaLeida { id: string; hallazgoId: string; descripcion: string; sha256: string }

/**
 * Correcciones de este trabajo que siguen en la cola del teléfono, en el alcance de la sesión: una por hallazgo (la
 * última guardada), para que al reabrir la ficha «Después» muestre la foto en cola y no ofrezca otro envío.
 */
export function correccionesEnCola(
  cola: readonly CapturaCorreccion[], { alcance, intervencionId }: { alcance: string; intervencionId: string },
): CorreccionEnColaLeida[] {
  const porHallazgo = new Map<string, { orden: number; correccion: CorreccionEnColaLeida }>();
  for (const { alcance: suyo, ordenLocal, propuesta } of cola) {
    if (suyo !== alcance || propuesta.intervencionId !== intervencionId || propuesta.tipo !== 'hallazgo-corregido') continue;
    const { hallazgoId, descripcion, evidencias } = propuesta.datos;
    const sha256 = Array.isArray(evidencias) ? evidencias[0] : undefined;
    if (typeof hallazgoId !== 'string' || typeof sha256 !== 'string') continue;
    const previa = porHallazgo.get(hallazgoId);
    if (previa && previa.orden > ordenLocal) continue;
    porHallazgo.set(hallazgoId, {
      orden: ordenLocal,
      correccion: { id: propuesta.id, hallazgoId, descripcion: typeof descripcion === 'string' ? descripcion : '', sha256 },
    });
  }
  return [...porHallazgo.values()].map(({ correccion }) => correccion);
}

/**
 * Lee de IndexedDB las correcciones en cola de este trabajo con su foto (blob del mismo alcance). Una rechazada por el
 * servidor queda en revisión en la cola de sincronización y no se muestra aquí (como al rechazarse en vivo).
 */
export async function leerCorreccionesEnCola({ intervencionId, cabeceras, rol }: {
  intervencionId: string; cabeceras: Record<string, string>; rol: RolSimulado;
}): Promise<Array<CorreccionEnColaLeida & { alcance: AlcanceLocal; foto: Blob | null }>> {
  const alcance = await alcanceDe(cabeceras, rol);
  const clave = claveDeAlcance(alcance);
  const db = await abrirBaseLocal();
  const cola = await db.getAll('outbox') as CapturaPendiente[];
  const leidas = await Promise.all(correccionesEnCola(cola, { alcance: clave, intervencionId }).map(async (correccion) => {
    const [incidencia, foto] = await Promise.all([leerIncidencia(alcance, correccion.id), db.get('blobs', [clave, correccion.sha256])]);
    // Sin su foto local (caso anómalo) sigue en la cola: se muestra sin imagen para no ofrecer un segundo envío.
    return incidencia?.revision ? null : { ...correccion, alcance, foto: foto?.bytes ?? null };
  }));
  return leidas.filter((leida) => leida !== null);
}

export const MENSAJE_RECHAZO_CORRECCION = 'El servidor no aceptó la corrección. Revisa el estado del hallazgo en la cola de sincronización.';
