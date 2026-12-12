/**
 * Fuente de datos del tablero detrás de una sola interfaz.
 * - `GET /api/v2/tablero` y `GET /api/v2/intervenciones/:id/actividad` cuando TABLERO-API (TMP-81) está desplegado.
 * - Si falta (404 o 501) o está vacío, un adaptador consulta la misma noche que Línea con `/api/noche`
 *   y el registro v2 (`/api/v2/eventos`), plegado con la misma proyección del dominio que usa la cola.
 * - Sin red, la última lectura guardada en el dispositivo.
 * Los comentarios se escriben solo por `POST /v2/eventos` (`comentario-agregado`), con la cola sin red.
 */
import { esFecha, type ConflictoNoche, type Noche, type TrabajoNoche } from '@compufest/dominio';
import type { EventoConfirmadoV2 as ConfirmadoDominio } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import { reducirEventoV2 } from '../../../../../packages/dominio/src/sincronizacion/proyeccion.js';
import { abrirBaseLocal } from '../../datos/base-local.js';
import type { AlcanceLocal, CapturaPendiente, EventoConfirmadoV2, FotoCaptura } from '../../datos/contrato-v2.js';
import { FotoError, prepararFoto, type FotoPreparada } from '../inspeccion/foto.js';
import { guardarCaptura, leerAck, leerEstadoCola, leerIncidencia, obtenerDispositivoId } from '../../datos/outbox.js';
import { claveDeAlcance, sincronizarV2 } from '../../sincronizacion/transporte.js';
import {
  esTablero, necesitaAccion, NOMBRE_ROL, type ActividadItem, type ConflictoTablero, type Estado, type Prioridad,
  type Rol, type Tablero, type TrabajoTablero,
} from './modelo.js';
import { primeraNocheDelRango, sumarDias } from './vista.js';

export type Origen = 'servidor' | 'adaptador' | 'dispositivo';

export type LecturaTablero =
  | { estado: 'cargando' }
  | {
    estado: 'lista'; tablero: Tablero; origen: Origen; guardadaEn?: string; aviso?: string;
    /** El servidor publica el tablero (y acepta `comentario-agregado`) en este alcance, ahora o en la última lectura guardada. */
    admiteComentarios: boolean; alcance: ContextoLectura;
  }
  | { estado: 'error'; mensaje: string };

/** Cierra el cuerpo de una respuesta que no se lee: si no, la petición sigue abierta (y la página nunca queda en reposo). */
async function descartar(respuesta: Response) {
  await respuesta.body?.cancel().catch(() => undefined);
}

/** Clave de empresa como la guarda el servidor (`actores_v2.empresa_clave`). */
export const claveEmpresa = (empresa: string) => empresa.trim().normalize('NFC').toLowerCase();

export interface AlcanceLectura extends AlcanceLocal {
  rol: Rol;
  empresa: string | null;
}

export interface ContextoLectura extends AlcanceLectura {
  vigencia: string;
}

const prefijoCopias = (rol: Rol) => `lectura-v2:${rol}:`;
const claveUltimoAlcance = (rol: Rol) => `lectura-v2:sesion:${rol}`;
const identidad = (alcance: AlcanceLectura) => JSON.stringify([claveDeAlcance(alcance), alcance.empresa]);
const claveCopia = (alcance: ContextoLectura, tipo: string, ...consulta: Array<string | null>) =>
  prefijoCopias(alcance.rol) + JSON.stringify([identidad(alcance), alcance.vigencia, tipo, ...consulta]);
export const claveTablero = (alcance: ContextoLectura, desde: string | null, hasta: string | null) =>
  claveCopia(alcance, 'tablero', desde, hasta);

interface Guardado<T> { valor: T; guardadaEn: string; origen: Origen }
const memoria = new Map<string, Guardado<unknown>>();
const alcances = new Map<Rol, ContextoLectura | null>();
const suscriptores = new Set<() => void>();

export function observarAlcances(notificar: () => void) {
  suscriptores.add(notificar);
  return () => { suscriptores.delete(notificar); };
}

export const vigenciaDe = (rol: Rol) => alcances.get(rol)?.vigencia;

const roles: readonly Rol[] = ['supervisor', 'operador', 'mantenedor'];
const canalAlcance = typeof window !== 'undefined' && typeof BroadcastChannel === 'function'
  ? new BroadcastChannel('pilas:lectura-v2') : undefined;
canalAlcance?.addEventListener('message', (evento: MessageEvent<Rol>) => {
  const rol = evento.data;
  if (!roles.includes(rol)) return;
  void abrirBaseLocal().then(async (db) => {
    const contexto = await db.get('offline', claveUltimoAlcance(rol)) as ContextoLectura | undefined;
    publicarAlcance(rol, contexto ?? null);
  }).catch(() => undefined);
});

function publicarAlcance(rol: Rol, contexto: ContextoLectura | null) {
  if (alcances.has(rol) && vigenciaDe(rol) === contexto?.vigencia) return;
  alcances.set(rol, contexto);
  for (const clave of memoria.keys()) if (clave.startsWith(prefijoCopias(rol))) memoria.delete(clave);
  for (const notificar of suscriptores) notificar();
}

/** Serializa los cambios de ámbito con las escrituras de respaldo, incluso entre pestañas. */
async function cambiarAlcance(rol: Rol, alcance: AlcanceLectura | null, previa: ContextoLectura | null | undefined) {
  const nuevo = alcance && { ...alcance, vigencia: crypto.getRandomValues(new Uint32Array(4)).join('-') };
  const invalidados = [rol];
  const sigueVigente = () => {
    const local = alcances.get(rol);
    return local && previa ? local.vigencia === previa.vigencia : local === previa;
  };
  try {
    const db = await abrirBaseLocal();
    const tx = db.transaction('offline', 'readwrite');
    const selector = claveUltimoAlcance(rol);
    const actual = await tx.store.get(selector) as ContextoLectura | undefined;
    if (alcance && actual && identidad(actual) === identidad(alcance)) {
      await tx.done;
      publicarAlcance(rol, actual);
      return actual;
    }
    // Una respuesta en vuelo de un contexto anterior no debe sustituir a una confirmación más reciente.
    if ((previa !== undefined && actual?.vigencia !== previa?.vigencia) || !sigueVigente()) {
      await tx.done;
      if (sigueVigente()) publicarAlcance(rol, actual ?? null);
      throw new SesionRechazada(MENSAJE_RECHAZO);
    }
    if (alcance) {
      // El servidor y la revisión del registro son comunes a todos los actores de la instalación.
      for (const otro of roles) {
        if (otro === rol) continue;
        const previo = await tx.store.get(claveUltimoAlcance(otro)) as ContextoLectura | undefined;
        if (previo && (previo.servidorId !== alcance.servidorId || previo.revisionPermisos !== alcance.revisionPermisos)) invalidados.push(otro);
      }
    }
    await Promise.all(invalidados.map(async (afectado) => {
      const prefijo = prefijoCopias(afectado);
      const claves = await tx.store.getAllKeys(IDBKeyRange.bound(prefijo, prefijo + '\uffff'));
      await Promise.all([
        tx.store.delete(claveUltimoAlcance(afectado)),
        ...claves.map((clave) => tx.store.delete(clave)),
      ]);
    }));
    if (nuevo) await tx.store.put(nuevo, selector);
    await tx.done;
    for (const afectado of invalidados) canalAlcance?.postMessage(afectado);
  } catch (error) {
    if (error instanceof SesionRechazada) throw error;
    // Con IndexedDB indisponible, la lectura en línea conserva el mismo control en memoria.
    if (alcance && previa && identidad(previa) === identidad(alcance)) return previa;
    if (!sigueVigente()) throw new SesionRechazada(MENSAJE_RECHAZO);
  }
  for (const afectado of invalidados) publicarAlcance(afectado, afectado === rol ? nuevo : null);
  return nuevo;
}

export async function alcanceSinRed(rol: Rol) {
  if (alcances.get(rol) === null) return undefined;
  try {
    const guardado = await (await abrirBaseLocal()).get('offline', claveUltimoAlcance(rol)) as ContextoLectura | undefined;
    if (alcances.get(rol) === null || !guardado?.vigencia) return undefined;
    publicarAlcance(rol, guardado);
    return guardado;
  } catch {
    return alcances.get(rol) ?? undefined;
  }
}

async function guardarOffline<T>(alcance: ContextoLectura, clave: string, valor: T, origen: Origen) {
  const registro = { valor, guardadaEn: new Date().toISOString(), origen } satisfies Guardado<T>;
  try {
    const db = await abrirBaseLocal();
    const tx = db.transaction('offline', 'readwrite');
    const actual = await tx.store.get(claveUltimoAlcance(alcance.rol)) as ContextoLectura | undefined;
    if (actual?.vigencia !== alcance.vigencia) {
      await tx.done;
      if (vigenciaDe(alcance.rol) === alcance.vigencia) publicarAlcance(alcance.rol, actual ?? null);
      throw new SesionRechazada(MENSAJE_RECHAZO);
    }
    await tx.store.put(registro, clave);
    await tx.done;
  } catch (error) {
    if (error instanceof SesionRechazada) throw error;
  }
  exigirVigencia(alcance);
  memoria.set(clave, registro);
  if (memoria.size > 16) memoria.delete(memoria.keys().next().value!);
}

async function leerOffline<T>(alcance: ContextoLectura, clave: string, valido: (valor: unknown) => valor is T): Promise<Guardado<T> | undefined> {
  let registro: Partial<Guardado<unknown>> | undefined;
  try {
    const db = await abrirBaseLocal();
    const tx = db.transaction('offline');
    const actual = await tx.store.get(claveUltimoAlcance(alcance.rol)) as ContextoLectura | undefined;
    if (actual?.vigencia === alcance.vigencia) registro = await tx.store.get(clave) as Partial<Guardado<unknown>> | undefined;
    await tx.done;
  } catch {
    registro = memoria.get(clave);
  }
  return vigenciaDe(alcance.rol) === alcance.vigencia && registro && valido(registro.valor) && registro.guardadaEn && registro.origen
    ? { valor: registro.valor, guardadaEn: registro.guardadaEn, origen: registro.origen }
    : undefined;
}

async function leerUltimaNocheOffline(alcance: ContextoLectura): Promise<Guardado<Tablero> | undefined> {
  const prefijo = claveCopia(alcance, 'tablero').slice(0, -1) + ',';
  let ultima: Guardado<Tablero> | undefined;
  try {
    const db = await abrirBaseLocal();
    const tx = db.transaction('offline');
    const actual = await tx.store.get(claveUltimoAlcance(alcance.rol)) as ContextoLectura | undefined;
    if (actual?.vigencia !== alcance.vigencia) return undefined;
    const rango = IDBKeyRange.bound(prefijo, prefijo + '\uffff');
    for (let cursor = await tx.store.openCursor(rango); cursor; cursor = await cursor.continue()) {
      const copia = cursor.value as Partial<Guardado<unknown>> | undefined;
      if (!copia?.guardadaEn || !copia.origen || !esTablero(copia.valor)) continue;
      const { desde, hasta } = copia.valor;
      if (!esFecha(desde) || hasta !== sumarDias(desde, 1)) continue;
      if (!ultima || copia.guardadaEn > ultima.guardadaEn) {
        ultima = { guardadaEn: copia.guardadaEn, origen: copia.origen, valor: copia.valor };
      }
    }
    await tx.done;
  } catch {
    return undefined;
  }
  return vigenciaDe(alcance.rol) === alcance.vigencia ? ultima : undefined;
}

export interface SesionLectura { cabeceras: Record<string, string>; alcance: ContextoLectura }
export class SesionRechazada extends Error {}
export class SinConexion extends Error {}

export const MENSAJE_RECHAZO = 'El servidor rechazó la sesión o cambió los permisos. Vuelve a elegir el rol o recarga la página; las copias guardadas de este rol se descartaron.';
const MENSAJE_SIN_EMPRESA = 'Como mantenedor ves solo los trabajos de tu empresa, y el servidor aún no la confirma. Reintenta cuando el servidor de la laptop responda.';
const esRechazo = (status: number) => status === 401 || status === 403 || status === 409;

function exigirVigencia(alcance: ContextoLectura) {
  if (vigenciaDe(alcance.rol) !== alcance.vigencia) throw new SesionRechazada(MENSAJE_RECHAZO);
}

export async function leerSesion(rol: Rol, signal: AbortSignal): Promise<SesionLectura> {
  const previa = alcances.get(rol);
  const respuesta = await pedir('/api/v2/sesion', { headers: { 'X-Actor-Id': rol }, signal });
  if (!respuesta.ok) {
    await descartar(respuesta);
    if (esRechazo(respuesta.status)) {
      await cambiarAlcance(rol, null, previa);
      throw new SesionRechazada(MENSAJE_RECHAZO);
    }
    throw new Error(`La sesión respondió ${respuesta.status}.`);
  }
  const cuerpo = await respuesta.json() as { servidorId?: string; revisionPermisos?: string; actor?: { id?: string; rol?: string; empresa?: string } } | null;
  const empresa = typeof cuerpo?.actor?.empresa === 'string' ? claveEmpresa(cuerpo.actor.empresa) : null;
  if (cuerpo?.actor?.id !== rol || cuerpo.actor.rol !== rol
    || typeof cuerpo.servidorId !== 'string' || !cuerpo.servidorId
    || typeof cuerpo.revisionPermisos !== 'string' || !cuerpo.revisionPermisos || (rol === 'mantenedor' && !empresa)) {
    signal.throwIfAborted();
    await cambiarAlcance(rol, null, previa);
    throw new SesionRechazada(rol === 'mantenedor' && !empresa ? MENSAJE_SIN_EMPRESA : MENSAJE_RECHAZO);
  }
  const { servidorId, revisionPermisos, actor: { id: actorId } } = cuerpo;
  const dispositivoId = await obtenerDispositivoId().catch(() => '');
  signal.throwIfAborted();
  const alcance = (await cambiarAlcance(rol, { rol, empresa, servidorId, revisionPermisos, actorId, dispositivoId }, previa))!;
  return { cabeceras: { 'X-Actor-Id': actorId, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos }, alcance };
}

export async function pedirConSesion(url: string, { cabeceras, alcance }: SesionLectura, signal: AbortSignal) {
  const respuesta = await pedir(url, { headers: cabeceras, signal });
  if (esRechazo(respuesta.status)) {
    await descartar(respuesta);
    await cambiarAlcance(alcance.rol, null, alcance);
    throw new SesionRechazada(MENSAJE_RECHAZO);
  }
  return respuesta;
}

export function pedirNoche(consulta: string, sesion: SesionLectura, signal: AbortSignal) {
  return pedirConSesion(consulta ? `/api/noche?${consulta}` : '/api/noche', sesion, signal);
}

async function pedir(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, cache: 'no-store' });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new SinConexion('No se alcanza el servidor de la laptop.', { cause: error });
  }
}

/** `entrega`: la última vista de Entrega de vía de un trabajo, para reabrirla sin red (FICHA-ADJ r3, P2-1). */
export type TipoCopia = 'noche' | 'actividad' | 'entrega';

export async function leerCopia<T>(alcance: ContextoLectura, tipo: TipoCopia, consulta: string, valido: (valor: unknown) => valor is T) {
  return leerOffline(alcance, claveCopia(alcance, tipo, consulta), valido);
}

export async function guardarCopia<T>(alcance: ContextoLectura, tipo: TipoCopia, consulta: string, valor: T, origen: Origen) {
  await guardarOffline(alcance, claveCopia(alcance, tipo, consulta), valor, origen);
}

/* ---------- Registro v2: feed completo, plegado por intervención ---------- */

interface Plegado {
  estado: Estado;
  version: number;
  actualizadoEn: string | null;
  cerradoEn?: string;
  hallazgosAbiertos: number;
  criticosAbiertos: number;
  checklistPendiente: number | null;
  comentarios: number;
  eventos: EventoConfirmadoV2[];
}

async function leerFeed(sesion: SesionLectura, signal: AbortSignal): Promise<Map<string, Plegado>> {
  const salida = new Map<string, Plegado>();
  const proyecciones = new Map<string, ReturnType<typeof reducirEventoV2>>();
  let despues = '0';
  for (let pagina = 0; pagina < 50; pagina++) {
    const respuesta = await pedirConSesion(`/api/v2/eventos?despues=${despues}`, sesion, signal);
    if (!respuesta.ok) {
      await descartar(respuesta);
      throw new Error(`El registro respondió ${respuesta.status}.`);
    }
    const cuerpo = await respuesta.json() as { eventos: EventoConfirmadoV2[]; siguiente: string; hayMas: boolean };
    for (const evento of cuerpo.eventos) {
      const actual = salida.get(evento.intervencionId) ?? {
        estado: 'planificada', version: 0, actualizadoEn: null, hallazgosAbiertos: 0, criticosAbiertos: 0,
        checklistPendiente: null, comentarios: 0, eventos: [],
      } satisfies Plegado;
      actual.eventos.push(evento);
      actual.actualizadoEn = evento.sincronizadoEnServidor;
      // `version` es la versión OPERATIVA (la de la proyección): un comentario no la mueve, y es la base que pide el registro.
      if (evento.tipo === 'comentario-agregado') actual.comentarios += 1;
      else {
        try {
          const proyeccion = reducirEventoV2(proyecciones.get(evento.intervencionId), evento as unknown as ConfirmadoDominio);
          proyecciones.set(evento.intervencionId, proyeccion);
          actual.version = proyeccion.version;
          if (actual.estado !== proyeccion.estado) {
            actual.cerradoEn = proyeccion.estado === 'aprobada' || proyeccion.estado === 'cancelada'
              ? evento.sincronizadoEnServidor : undefined;
          }
          actual.estado = proyeccion.estado;
          const abiertos = proyeccion.hallazgos.filter(({ abierto }) => abierto);
          actual.hallazgosAbiertos = abiertos.length;
          actual.criticosAbiertos = abiertos.filter(({ severidad }) => severidad === ('crítica' satisfies typeof severidad)).length;
          actual.checklistPendiente = proyeccion.checklist.length
            ? Math.max(0, proyeccion.checklist.length - new Set(proyeccion.respuestas.map(({ orden }) => orden)).size)
            : null;
          // El registro aún no tiene «inicio»: la primera respuesta o hallazgo de una planificada la pone en curso.
          if (actual.estado === 'planificada' && (proyeccion.respuestas.length || proyeccion.hallazgos.length)) actual.estado = 'en_curso';
        } catch {
          // Un evento que esta versión del dominio no sabe plegar no rompe el tablero.
        }
      }
      salida.set(evento.intervencionId, actual);
    }
    if (!cuerpo.hayMas) break;
    despues = cuerpo.siguiente;
  }
  return salida;
}

/* ---------- Adaptador desde /api/noche ---------- */

const DESFASE = '-05:00';
const aIso = (civil: string) => new Date(`${civil}:00${DESFASE}`).toISOString();

function prioridadDe(trabajo: TrabajoNoche): Prioridad | null {
  // Sin puntaje de riesgo en /noche: la categoría de riesgo del plan es lo único que consta. Nunca se inventa «crítica».
  return trabajo.categoriaRiesgo ?? null;
}

function conflictosDe(trabajo: TrabajoNoche, conflictos: readonly ConflictoNoche[]): ConflictoTablero[] {
  return conflictos.filter(({ trabajos }) => trabajos.includes(trabajo.id)).map((conflicto) => ({
    codigo: conflicto.codigo,
    regla: conflicto.frase,
    severidad: conflicto.decision === 'indeterminado' ? 'por-confirmar' : conflicto.severidad,
    con: conflicto.trabajos.find((id) => id !== trabajo.id) ?? trabajo.id,
  }));
}

export function adaptarNoche(noche: Noche, feed: Map<string, Plegado>, rol: Rol, generadoEn = new Date().toISOString()): Tablero {
  const zonas = new Map(noche.zonas.map((zona) => [zona.codigo, zona]));
  const trabajos = noche.trabajos.map((trabajo): TrabajoTablero => {
    const plegado = feed.get(trabajo.id);
    const conflictos = conflictosDe(trabajo, noche.conflictos);
    const estado = plegado?.estado ?? 'planificada';
    const horaConsta = trabajo.inicioConsta && trabajo.finConsta;
    const zona = zonas.get(trabajo.zona);
    const etiquetas = [
      ...(trabajo.sistema ? [trabajo.sistema.toLowerCase()] : []),
      ...(trabajo.categoriaRiesgo ? [`riesgo-${trabajo.categoriaRiesgo}`] : []),
      ...(conflictos.length ? ['conflicto'] : []),
      ...(plegado?.criticosAbiertos ? ['hallazgo-critico'] : []),
      ...(horaConsta ? [] : ['dato-pendiente']),
    ];
    const inicio = trabajo.inicioConsta ? aIso(trabajo.inicio) : null;
    const fin = trabajo.finConsta ? aIso(trabajo.fin) : null;
    return {
      id: trabajo.id,
      version: plegado?.version ?? 0,
      referencia: trabajo.numeroIot ?? trabajo.numeroOrden ?? trabajo.orden,
      titulo: trabajo.descripcion.length > 120 ? `${trabajo.descripcion.slice(0, 119)}…` : trabajo.descripcion,
      descripcion: trabajo.descripcion.length > 120 ? trabajo.descripcion : null,
      estado,
      prioridad: prioridadDe(trabajo),
      puntajeRiesgo: null,
      empresa: trabajo.empresa,
      cuadrilla: null,
      sistema: trabajo.sistema ?? null,
      zona: zona?.nombre ?? trabajo.zona,
      zonaOrden: zona?.ordenLineal ?? null,
      via: trabajo.via,
      fecha: noche.fecha,
      inicio,
      fin,
      horaConsta,
      estimadoMin: inicio && fin ? Math.round((Date.parse(fin) - Date.parse(inicio)) / 60_000) : null,
      venceA: aIso(noche.apertura),
      etiquetas,
      conflictos,
      checklistPendiente: plegado?.checklistPendiente ?? null,
      hallazgosAbiertos: plegado?.hallazgosAbiertos ?? 0,
      criticosAbiertos: plegado?.criticosAbiertos ?? 0,
      comentarios: plegado?.comentarios ?? 0,
      actualizadoEn: plegado?.actualizadoEn ?? generadoEn,
      cerradoEn: plegado?.cerradoEn,
      fuente: { plan: trabajo.orden, pagina: null },
      necesitaMiAccion: necesitaAccion(estado, rol),
    };
  });
  return { desde: noche.fecha, hasta: noche.noches.find((fecha) => fecha > noche.fecha) ?? noche.fecha, rol, generadoEn, trabajos };
}

/** El adaptador conserva el alcance incluso frente a una respuesta legada sin filtrar. */
export function aplicarAlcance(tablero: Tablero, { rol, empresa }: Pick<AlcanceLectura, 'rol' | 'empresa'>): Tablero {
  if (rol !== 'mantenedor') return tablero;
  const propios = tablero.trabajos.filter((trabajo) => empresa === claveEmpresa(trabajo.empresa));
  const ids = new Set(propios.map(({ id }) => id));
  return {
    ...tablero,
    trabajos: propios.map((trabajo) => ({
      ...trabajo, conflictos: trabajo.conflictos.filter(({ con }) => ids.has(con)),
    })),
  };
}

async function adaptador(sesionLeida: SesionLectura, signal: AbortSignal, desde: string | null, hasta: string | null): Promise<{ tablero: Tablero; aviso: string } | undefined> {
  const { rol } = sesionLeida.alcance;
  // /noche lee una sola noche: con rango, la primera; el filtro del cliente recorta el resto.
  const primeraNoche = primeraNocheDelRango(desde, hasta);
  const consulta = new URLSearchParams({ confianza: 'baja', ...(primeraNoche ? { fecha: primeraNoche } : {}) });
  const respuesta = await pedirNoche(consulta.toString(), sesionLeida, signal);
  if (!respuesta.ok) {
    await descartar(respuesta);
    return undefined;
  }
  const noche = await respuesta.json() as Noche;
  if (!Array.isArray(noche?.trabajos)) return undefined;
  let feed = new Map<string, Plegado>();
  const avisos = ['Armado en este dispositivo con los datos de Línea.'];
  if (noche.trabajos.length) {
    try {
      feed = await leerFeed(sesionLeida, signal);
    } catch (error) {
      if (signal.aborted || error instanceof SesionRechazada) throw error;
      avisos.push('No se pudo leer el registro: el estado, los hallazgos y los comentarios pueden no estar al día.');
    }
  }
  const tablero = aplicarAlcance(adaptarNoche(noche, feed, rol), sesionLeida.alcance);
  tablero.hasta = hasta ?? sumarDias(tablero.desde, 1);
  if (tablero.hasta > sumarDias(tablero.desde, 1)) avisos.push('El rango muestra solo su primera noche.');
  return { tablero, aviso: avisos.join(' ') };
}

/* ---------- Lectura con respaldo en el dispositivo ---------- */

export async function leerTablero(
  rol: Rol, signal: AbortSignal,
  { desde = null, hasta = null, alConsultar }: { desde?: string | null; hasta?: string | null; alConsultar?: () => void } = {},
): Promise<LecturaTablero> {
  let alcance: ContextoLectura | undefined;
  const consulta = new URLSearchParams({ rol, ...(desde ? { desde } : {}), ...(hasta ? { hasta } : {}) });
  try {
    const sesion = await leerSesion(rol, signal);
    alcance = sesion.alcance;
    const clave = claveTablero(alcance, desde, hasta);
    signal.throwIfAborted();
    alConsultar?.();
    const respuesta = await pedirConSesion(`/api/v2/tablero?${consulta}`, sesion, signal);
    let servidor: Tablero | undefined;
    if (respuesta.ok) {
      const cuerpo: unknown = await respuesta.json();
      if (esTablero(cuerpo)) servidor = cuerpo;
    } else await descartar(respuesta);
    if (!servidor?.trabajos.length && (respuesta.ok || respuesta.status === 404 || respuesta.status === 501)) {
      const adaptado = await adaptador(sesion, signal, desde, hasta).catch((error: unknown) => {
        // Un tablero v2 vacío sigue siendo válido si la consulta complementaria no responde.
        if (!servidor || signal.aborted || error instanceof SesionRechazada) throw error;
      });
      if (adaptado && (!servidor || adaptado.tablero.trabajos.length > 0)) {
        signal.throwIfAborted();
        await guardarOffline(alcance, clave, adaptado.tablero, 'adaptador');
        return { estado: 'lista', ...adaptado, origen: 'adaptador', admiteComentarios: false, alcance };
      }
    }
    if (servidor) {
      signal.throwIfAborted();
      await guardarOffline(alcance, clave, servidor, 'servidor');
      return { estado: 'lista', tablero: servidor, origen: 'servidor', admiteComentarios: true, alcance };
    }
  } catch (error) {
    if (signal.aborted) throw error;
    if (error instanceof SesionRechazada) return { estado: 'error', mensaje: error.message };
    if (error instanceof SinConexion) {
      alcance ??= await alcanceSinRed(rol);
      let guardado = alcance && await leerOffline(alcance, claveTablero(alcance, desde, hasta), esTablero);
      // El acceso de la app instalada abre /trabajos sin filtros aunque la visita de preparación tuviera fecha.
      if (!guardado && alcance && !desde && !hasta) guardado = await leerUltimaNocheOffline(alcance);
      if (!guardado && alcance && desde && hasta) {
        const deInicio = await leerOffline(alcance, claveTablero(alcance, null, null), esTablero);
        if (deInicio?.valor.desde === desde && deInicio.valor.hasta === hasta) guardado = deInicio;
      }
      if (guardado && alcance) {
        return {
          estado: 'lista', tablero: guardado.valor, origen: 'dispositivo', guardadaEn: guardado.guardadaEn,
          admiteComentarios: guardado.origen === 'servidor', alcance,
        };
      }
      return { estado: 'error', mensaje: 'Sin conexión con el servidor de la laptop y este dispositivo aún no guarda este tablero.' };
    }
  }
  return { estado: 'error', mensaje: 'El servidor de la laptop no entregó el tablero. Reintenta en unos segundos.' };
}

/* ---------- Actividad ---------- */

// Mismas frases que el resumen del servidor (TABLERO-API), para que adaptador y API se lean igual.
const RESUMEN: Record<string, string> = {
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
};

function itemDeEvento(evento: EventoConfirmadoV2): ActividadItem {
  const rol = evento.actor.rol;
  const datos = evento.datos as Record<string, unknown>;
  const texto = evento.tipo === 'comentario-agregado' && typeof datos.texto === 'string'
    ? datos.texto
    : typeof datos.observacion === 'string' ? datos.observacion
      : typeof datos.motivo === 'string' ? datos.motivo : null;
  return {
    id: evento.id,
    tipo: evento.tipo,
    momento: evento.capturadoEnDispositivo ?? evento.sincronizadoEnServidor,
    actor: { rol, nombre: NOMBRE_ROL[rol], empresa: null },
    resumen: RESUMEN[evento.tipo] ?? 'Registró actividad en la intervención.',
    texto,
    adjuntos: evento.tipo === 'comentario-agregado' && Array.isArray(datos.evidencias)
      ? datos.evidencias.flatMap((id) => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id) ? [{ tipo: 'foto', id }] : [])
      : [],
  };
}

export function esActividad(valor: unknown): valor is { id: string; eventos: ActividadItem[] } {
  if (!valor || typeof valor !== 'object') return false;
  const eventos = (valor as { eventos?: unknown }).eventos;
  return Array.isArray(eventos) && eventos.every((item) => item && typeof item === 'object'
    && typeof (item as ActividadItem).id === 'string' && typeof (item as ActividadItem).resumen === 'string');
}

export type LecturaActividad =
  | { estado: 'lista'; eventos: ActividadItem[]; origen: Origen; guardadaEn?: string; alcance: ContextoLectura }
  | { estado: 'error'; mensaje: string };

const esListaActividad = (valor: unknown): valor is ActividadItem[] => esActividad({ eventos: valor });

async function actividadConPendientes(id: string, alcance: ContextoLectura, eventos: ActividadItem[], origen: Origen, guardadaEn?: string): Promise<LecturaActividad> {
  const vistos = new Set(eventos.map((evento) => evento.id));
  const pendientes = await comentariosPendientes(alcance, id);
  exigirVigencia(alcance);
  return { estado: 'lista', eventos: [...eventos, ...pendientes.filter((pendiente) => !vistos.has(pendiente.id))], origen, guardadaEn, alcance };
}

/** Los pendientes se consultan después de confirmar una lectura de esta intervención en el mismo ámbito. */
export async function leerActividad(id: string, rol: Rol, signal: AbortSignal): Promise<LecturaActividad> {
  const noSeLee: LecturaActividad = { estado: 'error', mensaje: 'No se pudo leer la actividad de este trabajo. Reintenta en unos segundos.' };
  let alcance: ContextoLectura | undefined;
  try {
    const sesion = await leerSesion(rol, signal);
    alcance = sesion.alcance;
    const respuesta = await pedirConSesion(`/api/v2/intervenciones/${encodeURIComponent(id)}/actividad`, sesion, signal);
    if (respuesta.ok) {
      const cuerpo: unknown = await respuesta.json();
      if (esActividad(cuerpo) && cuerpo.id === id) {
        signal.throwIfAborted();
        await guardarCopia(alcance, 'actividad', id, cuerpo.eventos, 'servidor');
        return await actividadConPendientes(id, alcance, cuerpo.eventos, 'servidor');
      }
    } else await descartar(respuesta);
    if (respuesta.status === 404 || respuesta.status === 501 || respuesta.ok) {
      const trabajo = (await leerFeed(sesion, signal)).get(id);
      if (!trabajo) return noSeLee;
      const eventos = trabajo.eventos.map(itemDeEvento);
      signal.throwIfAborted();
      await guardarCopia(alcance, 'actividad', id, eventos, 'adaptador');
      return await actividadConPendientes(id, alcance, eventos, 'adaptador');
    }
  } catch (error) {
    if (signal.aborted) throw error;
    if (error instanceof SesionRechazada) return { estado: 'error', mensaje: error.message };
    if (error instanceof SinConexion) {
      alcance ??= await alcanceSinRed(rol);
      const copia = alcance && await leerCopia(alcance, 'actividad', id, esListaActividad);
      if (copia && alcance) {
        return actividadConPendientes(id, alcance, copia.valor, 'dispositivo', copia.guardadaEn).catch(() => noSeLee);
      }
      return { estado: 'error', mensaje: 'Sin conexión: este dispositivo aún no guarda la actividad de este trabajo.' };
    }
  }
  return noSeLee;
}

/* ---------- Comentarios por la cola sin red ---------- */

/** Quién adjunta imágenes a un comentario: supervisor y mantenedor. El operador las lee (guardas del registro v2). */
export const puedeAdjuntarImagen = (rol: Rol) => rol !== 'operador';

/**
 * Techo de memoria a la entrada, no el límite del almacén (FICHA-ADJ r3, P1-1 de REV-OF-ADJUNTOS-r2): una foto de
 * cámara de 12 MP pesa de 2,5 a 6 MB. `prepararFoto` la reduce a 1600 px y comprueba los 2 MiB a la salida.
 */
const IMAGEN_ENTRADA_MAXIMA = 25 * 1024 * 1024;

export async function prepararImagenComentario(archivo: File): Promise<FotoPreparada> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(archivo.type)) {
    throw new Error('Elige una imagen JPEG, PNG o WebP.');
  }
  if (archivo.size > IMAGEN_ENTRADA_MAXIMA) throw new Error('La imagen pesa más de 25 MiB. Elige otra.');
  try {
    return await prepararFoto(archivo);
  } catch (error) {
    // Los textos de `prepararFoto` hablan de la cámara de la inspección («Tómala otra vez»); aquí se elige un archivo.
    if (error instanceof FotoError && error.codigo === 'ILEGIBLE') throw new Error('No se pudo leer la imagen. Elige otra.', { cause: error });
    if (error instanceof FotoError && error.codigo === 'PESADA') {
      throw new Error('La imagen sigue pesando más de 2 MiB tras reducirla. Elige otra con menos detalle.', { cause: error });
    }
    throw error;
  }
}

export async function leerImagenComentario(
  intervencionId: string, adjunto: string, alcance: ContextoLectura, pendiente: boolean, signal: AbortSignal,
): Promise<Blob> {
  exigirVigencia(alcance);
  if (pendiente) {
    const db = await abrirBaseLocal();
    const foto = await db.get('blobs', [claveDeAlcance(alcance), adjunto]);
    signal.throwIfAborted();
    exigirVigencia(alcance);
    if (foto) return foto.bytes;
    // La cola pudo confirmar la foto mientras se abría: el PUT precede al POST, que habilita el GET.
  }
  const sesion = await leerSesion(alcance.rol, signal);
  exigirVigencia(alcance);
  const respuesta = await pedirConSesion(
    `/api/v2/intervenciones/${encodeURIComponent(intervencionId)}/evidencias/${encodeURIComponent(adjunto)}`, sesion, signal,
  );
  if (!respuesta.ok || respuesta.headers.get('Content-Type') !== 'image/jpeg') {
    await descartar(respuesta);
    throw new Error('Imagen no disponible.');
  }
  const imagen = await respuesta.blob();
  exigirVigencia(alcance);
  return imagen;
}

async function comentariosPendientes(alcance: ContextoLectura, intervencionId: string): Promise<ActividadItem[]> {
  try {
    const db = await abrirBaseLocal();
    const clave = claveDeAlcance(alcance);
    const cola = await db.getAllFromIndex('outbox', 'porIntervencion',
      IDBKeyRange.bound([clave, intervencionId, 0], [clave, intervencionId, Number.MAX_SAFE_INTEGER]));
    const confirmacion = await db.get('offline', claveUltimoAlcance(alcance.rol)) as ContextoLectura | undefined;
    if (confirmacion?.vigencia !== alcance.vigencia) return [];
    const { rol } = alcance;
    const comentarios = cola
      .filter(({ contexto, propuesta }) => 'empresa' in contexto && contexto.empresa === alcance.empresa
        && 'vigencia' in contexto && contexto.vigencia === alcance.vigencia && propuesta.tipo === 'comentario-agregado')
      .sort((a, b) => a.ordenLocal - b.ordenLocal)
      .map(async ({ propuesta, fotos }): Promise<ActividadItem> => ({
        id: propuesta.id,
        tipo: propuesta.tipo,
        momento: propuesta.capturadoEnDispositivo,
        actor: { rol, nombre: NOMBRE_ROL[rol], empresa: alcance.empresa },
        resumen: 'Agregó un comentario.',
        texto: typeof propuesta.datos.texto === 'string' ? propuesta.datos.texto : null,
        adjuntos: await Promise.all(fotos.map(async (id) => {
          const foto = await db.get('blobs', [clave, id]);
          return { tipo: 'foto', id, bytes: foto?.bytes.size };
        })),
        pendiente: true,
      }));
    return await Promise.all(comentarios);
  } catch {
    return [];
  }
}

/**
 * Base de un comentario: la versión OPERATIVA del trabajo más los cambios operativos que esperan antes en la cola
 * (se publican primero por `predecesores`). Los comentarios en cola no cuentan: el servidor no mueve la versión
 * operativa al comentar y rechaza una base futura. Dos comentarios sin red sobre la versión 3 llevan base 3 y 3.
 */
export function versionBaseComentario(versionOperativa: number, anteriores: ReadonlyArray<{ propuesta: { tipo: string } }>): number {
  return versionOperativa + anteriores.filter(({ propuesta }) => propuesta.tipo !== 'comentario-agregado').length;
}

export async function comentar(
  trabajo: Pick<TrabajoTablero, 'id' | 'version'>, texto: string, rol: Rol,
  { permitido, lectura, imagen }: { permitido: boolean; lectura?: LecturaActividad; imagen?: FotoCaptura },
): Promise<{ enviado: boolean; aviso?: string }> {
  // Guarda también en el manejador: sin el tablero del servidor el registro rechazaría el comentario y frenaría la cola.
  if (!permitido) throw new Error('Los comentarios se activan cuando el servidor publique el tablero.');
  if (imagen && !puedeAdjuntarImagen(rol)) throw new Error('El operador no puede adjuntar imágenes; puede verlas.');
  const limpio = texto.trim();
  if (!limpio) throw new Error('Escribe el comentario antes de enviarlo.');
  if (limpio.length > 2000) throw new Error('Acorta el comentario a 2000 caracteres o menos.');
  if (lectura?.estado !== 'lista' || lectura.alcance.rol !== rol) throw new Error('Primero vuelve a leer la actividad de este trabajo.');
  const signal = AbortSignal.timeout(10_000);
  const alcance = await leerSesion(rol, signal).then((sesion) => sesion.alcance).catch((error: unknown) => {
    if (error instanceof SinConexion) return alcanceSinRed(rol);
    throw error;
  });
  if (!alcance || alcance.vigencia !== lectura.alcance.vigencia) throw new SesionRechazada(MENSAJE_RECHAZO);
  const anteriores = (await abrirBaseLocal().then((db) => db.getAll('outbox')) as CapturaPendiente[])
    .filter((captura) => captura.alcance === claveDeAlcance(alcance) && captura.propuesta.intervencionId === trabajo.id);
  const propuesta = {
    id: crypto.randomUUID(),
    dispositivoId: alcance.dispositivoId,
    intervencionId: trabajo.id,
    versionBase: versionBaseComentario(trabajo.version, anteriores),
    capturadoEnDispositivo: new Date().toISOString(),
    tipo: 'comentario-agregado',
    datos: { intervencionId: trabajo.id, texto: limpio, ...(imagen && { evidencias: [imagen.sha256] }) },
    predecesores: anteriores.map(({ propuesta: anterior }) => anterior.id),
  };
  exigirVigencia(alcance);
  await guardarCaptura(alcance, propuesta, imagen ? [imagen] : []);
  await sincronizarV2(alcance, true).catch(() => undefined);
  const [ack, incidencia, cola] = await Promise.all([
    leerAck(alcance, propuesta.id), leerIncidencia(alcance, propuesta.id), leerEstadoCola(alcance),
  ]);
  if (cola.estadoServidor === 'contexto-cambio') {
    await cambiarAlcance(rol, null, alcance);
    throw new SesionRechazada(MENSAJE_RECHAZO);
  }
  if (imagen && incidencia?.codigo === 'LIMITE_EXCEDIDO') {
    return { enviado: false, aviso: 'El servidor rechazó el tamaño de la imagen. El comentario quedó en revisión en la cola.' };
  }
  if (imagen && incidencia?.codigo === 'CUOTA_EVIDENCIAS') {
    return { enviado: false, aviso: 'El almacén de evidencias alcanzó su límite. El comentario y la imagen siguen en la cola de este dispositivo.' };
  }
  if (incidencia?.revision) {
    await cambiarAlcance(rol, null, alcance);
    throw new SesionRechazada(MENSAJE_RECHAZO);
  }
  return { enviado: Boolean(ack) };
}

export async function sincronizarComentarios(rol: Rol): Promise<number> {
  try {
    const { alcance } = await leerSesion(rol, AbortSignal.timeout(10_000));
    const { enviados } = await sincronizarV2(alcance, true);
    if ((await leerEstadoCola(alcance)).estadoServidor === 'contexto-cambio') await cambiarAlcance(rol, null, alcance);
    return enviados;
  } catch {
    return 0;
  }
}
