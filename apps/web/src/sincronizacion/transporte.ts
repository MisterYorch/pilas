import {
  AckV2Schema, ErrorV2Schema, EventoConfirmadoV2Schema, EventoPropuestoV2Schema, PaginaV2Schema, SesionV2Schema,
  type EventoConfirmadoV2,
} from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import type { z } from 'zod';
import { reducirEventoV2 } from '../../../../packages/dominio/src/sincronizacion/proyeccion.js';
import { programarEnvioEnSegundoPlano } from './sync-nativo.js';
import { abrirBaseLocal } from '../datos/base-local.js';
import { claveCopiaInspeccion, CopiaInspeccionSchema } from '../datos/copia-inspeccion.js';
import type { AlcanceLocal, CapturaPendiente, PropuestaCaptura, ProyeccionLocal } from '../datos/contrato-v2.js';

type DB = Awaited<ReturnType<typeof abrirBaseLocal>>;
type MetaLectura = { get(clave: string): Promise<string | number | undefined> };

export interface ResultadoSincronizacion {
  enviados: number;
  pendientes: number;
}

export interface IncidenciaSincronizacion {
  codigo: string;
  revision: boolean;
  detalles?: z.infer<ReturnType<typeof z.json>>;
}

interface Fallo extends IncidenciaSincronizacion {
  intentos: number;
  noAntes: number;
  reintentarEn: number;
}

export interface EstadoCola {
  pendientes: number;
  enRevision: number;
  deContextoAnterior: number;
  estadoServidor: 'pendiente' | 'disponible' | 'sin-contacto' | 'respuesta-no-valida' | 'contexto-cambio';
}

const claveMeta = (tipo: string, alcance: string, id?: string) => `sync:${tipo}:${alcance}${id ? `:${id}` : ''}`;
// El cursor y su proyección se reconstruyen juntos. La clave anterior también era la copia de Inspección.
const alcanceFeed = (alcance: string) => `feed:${alcance}`;
const rango = (alcance: string) => IDBKeyRange.bound([alcance, 0], [alcance, Number.MAX_SAFE_INTEGER]);
const leerPendientes = (db: DB, alcance: string) => db.getAllFromIndex('outbox', 'porProximoIntento', rango(alcance));

export function claveDeAlcance(alcance: AlcanceLocal): string {
  return JSON.stringify([alcance.servidorId, alcance.actorId, alcance.revisionPermisos, alcance.dispositivoId]);
}

async function leerMeta<T>(meta: MetaLectura, clave: string): Promise<T | undefined> {
  const valor = await meta.get(clave);
  return typeof valor === 'string' ? JSON.parse(valor) as T : undefined;
}

function headersDe(alcance: AlcanceLocal) {
  return {
    'X-Actor-Id': alcance.actorId,
    'X-Servidor-Id': alcance.servidorId,
    'X-Revision-Permisos': alcance.revisionPermisos,
  };
}

function api(url: string, init: RequestInit) {
  const limite = AbortSignal.timeout(10_000);
  return fetch('/api/v2' + url, {
    ...init, cache: 'no-store', signal: init.signal ? AbortSignal.any([init.signal, limite]) : limite,
  });
}

export async function consultarAlcance(actorId: string, dispositivoId: string): Promise<AlcanceLocal> {
  const db = await abrirBaseLocal();
  const clave = claveMeta('sesion', actorId);
  let respuesta: Response | undefined;
  try {
    respuesta = await api('/sesion', { headers: { 'X-Actor-Id': actorId } });
  } catch {
    // Una sesión ya confirmada permite guardar sin conexión para el mismo actor e instalación.
  }
  if (!respuesta || respuesta.status >= 500 || respuesta.status === 429) {
    const anterior = await leerMeta<AlcanceLocal>(db.transaction('meta').store, clave);
    if (anterior?.dispositivoId === dispositivoId) return anterior;
  }
  if (!respuesta?.ok) throw new Error('No se pudo abrir la sesión de sincronización.');
  const sesion = SesionV2Schema.parse(await respuesta.json());
  if (sesion.actor.id !== actorId) throw new Error('La sesión recibida corresponde a otro actor.');
  // La noche de la sala se guarda con la sesión: al recargar sin red, el alta sigue en la misma noche que el tablero.
  // No entra en `claveDeAlcance`, así que las capturas y copias guardadas antes siguen en su mismo alcance.
  const alcance: AlcanceLocal = {
    servidorId: sesion.servidorId, revisionPermisos: sesion.revisionPermisos, actorId, dispositivoId,
    ...(sesion.nocheDemo ? { nocheDemo: sesion.nocheDemo } : {}),
  };
  const tx = db.transaction('meta', 'readwrite');
  await tx.store.put(JSON.stringify(alcance), clave);
  await tx.done;
  return alcance;
}

export async function leerAck(alcance: AlcanceLocal, id: string): Promise<EventoConfirmadoV2 | undefined> {
  const db = await abrirBaseLocal();
  const valor = await leerMeta<unknown>(db.transaction('meta').store, claveMeta('ack', claveDeAlcance(alcance), id));
  return valor === undefined ? undefined : EventoConfirmadoV2Schema.parse(valor);
}

export async function leerIncidencia(alcance: AlcanceLocal, id: string): Promise<IncidenciaSincronizacion | undefined> {
  const db = await abrirBaseLocal();
  const fallo = await leerMeta<Fallo>(db.transaction('meta').store, claveMeta('captura', claveDeAlcance(alcance), id));
  return fallo && { codigo: fallo.codigo, revision: fallo.revision, detalles: fallo.detalles };
}

export async function leerProyeccionLocal(alcance: AlcanceLocal, intervencionId: string): Promise<ProyeccionLocal | undefined> {
  const db = await abrirBaseLocal();
  return db.get('proyecciones', [alcanceFeed(claveDeAlcance(alcance)), intervencionId]);
}

function esDeContextoAnterior(captura: CapturaPendiente, alcance: AlcanceLocal, clave: string) {
  return captura.alcance !== clave && captura.contexto.actorId === alcance.actorId
    && captura.contexto.dispositivoId === alcance.dispositivoId;
}

export async function listarCapturasDeContextoAnterior(alcance: AlcanceLocal): Promise<CapturaPendiente[]> {
  const contexto = { ...alcance };
  const clave = claveDeAlcance(contexto);
  const db = await abrirBaseLocal();
  return (await db.getAll('outbox')).filter((captura) => esDeContextoAnterior(captura, contexto, clave))
    .sort((a, b) => a.ordenLocal - b.ordenLocal);
}

export async function leerEstadoCola(alcance: AlcanceLocal): Promise<EstadoCola> {
  const db = await abrirBaseLocal();
  const clave = claveDeAlcance(alcance);
  const lectura = db.transaction(['meta', 'outbox']);
  const meta = lectura.objectStore('meta');
  const [capturas, estadoServidor] = await Promise.all([
    lectura.objectStore('outbox').getAll(),
    leerMeta<EstadoCola['estadoServidor']>(meta, claveMeta('servidor', alcanceFeed(clave))),
  ]);
  const actuales = capturas.filter((captura) => captura.alcance === clave);
  const fallos = await Promise.all(actuales.map(({ propuesta }) => leerMeta<Fallo>(meta, claveMeta('captura', clave, propuesta.id))));
  await lectura.done;
  return {
    pendientes: actuales.length,
    enRevision: fallos.filter((fallo) => fallo?.revision).length,
    deContextoAnterior: capturas.filter((captura) => esDeContextoAnterior(captura, alcance, clave)).length,
    estadoServidor: estadoServidor ?? 'pendiente',
  };
}

interface Concesion { token: string; vence: number }
const VIGENCIA_CONCESION = 20_000;

/** Con `cerrojoPropio` (Web Locks) nadie vivo envía este alcance: una concesión vigente es de una página que ya no existe. */
async function adquirir(db: DB, clave: string, cerrojoPropio = false) {
  const llave = claveMeta('concesion', clave);
  const token = crypto.randomUUID();
  const tx = db.transaction('meta', 'readwrite');
  const previa = await leerMeta<Concesion>(tx.store, llave);
  if (previa && previa.vence > Date.now() && !cerrojoPropio) {
    await tx.done;
    return undefined;
  }
  const renovar = () => JSON.stringify({ token, vence: Date.now() + VIGENCIA_CONCESION });
  await tx.store.put(renovar(), llave);
  await tx.done;

  async function vigente(meta: MetaLectura) {
    const actual = await leerMeta<Concesion>(meta, llave);
    return actual?.token === token && actual.vence > Date.now();
  }

  return {
    vigente,
    async reclamar() {
      const tx = db.transaction('meta', 'readwrite');
      const valida = await vigente(tx.store);
      if (valida) await tx.store.put(renovar(), llave);
      await tx.done;
      return valida;
    },
    async liberar() {
      const tx = db.transaction('meta', 'readwrite');
      const actual = await leerMeta<Concesion>(tx.store, llave);
      if (actual?.token === token) await tx.store.delete(llave);
      await tx.done;
    },
  };
}

type ConcesionActiva = NonNullable<Awaited<ReturnType<typeof adquirir>>>;

class Rechazo extends Error {
  constructor(
    readonly codigo: string, readonly status: number, readonly esperaMs = 0,
    readonly detalles?: IncidenciaSincronizacion['detalles'],
  ) { super(codigo); }
}

class ConcesionVencida extends Error {}
class SinContacto extends Error {
  constructor(readonly esperaMs: number, opciones?: ErrorOptions) {
    super('El servidor no respondió.', opciones);
  }
}
class RespuestaNoValida extends Error {}

async function leerRespuesta<T>(respuesta: Response, esquema: z.ZodType<T>): Promise<T> {
  try {
    return esquema.parse(await respuesta.json());
  } catch (cause) {
    throw new RespuestaNoValida('El servidor devolvió una respuesta de formato inesperado.', { cause });
  }
}

async function peticion(concesion: ConcesionActiva, url: string, init: RequestInit) {
  if (!await concesion.reclamar()) throw new ConcesionVencida();
  const respuesta = await api(url, init).catch((cause: unknown) => {
    throw new SinContacto(0, { cause });
  });
  if (respuesta.ok) return respuesta;

  const espera = respuesta.headers.get('Retry-After');
  const demora = espera === null ? 0 : /^\d+$/.test(espera)
    ? Number(espera) * 1000
    : Math.max(0, Date.parse(espera) - Date.now());
  const esperaMs = Number.isFinite(demora) ? demora : 0;
  if ([502, 503, 504].includes(respuesta.status)) throw new SinContacto(esperaMs);

  const error = ErrorV2Schema.safeParse(await respuesta.json().catch(() => undefined));
  const codigo = error.success ? error.data.error.codigo : `HTTP_${respuesta.status}`;
  throw new Rechazo(codigo, respuesta.status, esperaMs,
    error.success ? error.data.error.detalles : undefined);
}

function cambioContexto(error: unknown) {
  return error instanceof Rechazo && (error.status === 401 || error.codigo === 'CONTEXTO_CAMBIO');
}

function programarFallo(error: unknown, anterior?: Fallo, requiereRevision = true): Fallo {
  const codigo = error instanceof Rechazo ? error.codigo
    : error instanceof RespuestaNoValida ? 'RESPUESTA_NO_VALIDA' : 'SIN_CONTACTO';
  const intentos = (anterior?.intentos ?? 0) + 1;
  const revision = requiereRevision && error instanceof Rechazo && (error.codigo === 'EVIDENCIA_DANADA'
    || (error.status >= 400 && error.status < 500 && error.status !== 429 && codigo !== 'EVIDENCIA_PENDIENTE'));
  const limite = Math.min(60_000, 1000 * 2 ** Math.min(intentos, 6));
  const ahora = Date.now();
  const noAntes = ahora + (error instanceof Rechazo || error instanceof SinContacto ? error.esperaMs : 0);
  return {
    codigo, intentos, revision, noAntes, detalles: error instanceof Rechazo ? error.detalles : undefined,
    reintentarEn: revision ? Number.MAX_SAFE_INTEGER : Math.max(noAntes, ahora + 1000 + Math.random() * (limite - 1000)),
  };
}

interface Cursor { despues: string; hasta?: string }

function paginaOrdenada(pagina: ReturnType<typeof PaginaV2Schema.parse>, cursor: Cursor) {
  const { eventos, hasta, hayMas, siguiente } = pagina;
  if ((cursor.hasta !== undefined && hasta !== cursor.hasta) || BigInt(hasta) < BigInt(cursor.despues)) return false;
  let anterior = BigInt(cursor.despues);
  for (const { seq } of eventos) {
    const secuencia = BigInt(seq);
    if (secuencia <= anterior || secuencia > BigInt(hasta)) return false;
    anterior = secuencia;
  }
  return hayMas
    ? eventos.length > 0 && BigInt(siguiente) === anterior && BigInt(siguiente) < BigInt(hasta)
    : siguiente === hasta;
}

/** `interrumpir`: un envío pedido corta la descarga (sin contarlo como fallo); la vuelta la reanuda desde el cursor. */
async function descargar(
  db: DB, clave: string, alcance: AlcanceLocal, concesion: ConcesionActiva, ahora: boolean, interrumpir: AbortSignal,
) {
  const feed = alcanceFeed(clave);
  const claveCursor = claveMeta('cursor', feed);
  const claveFallo = claveMeta('feed-fallo', feed);
  const claveEstado = claveMeta('servidor', feed);
  const anterior = await leerMeta<Fallo>(db.transaction('meta').store, claveFallo);
  if (anterior && Date.now() < (ahora ? anterior.noAntes : anterior.reintentarEn)) return;

  try {
    // Un ciclo puede reanudarse con el mismo corte en la próxima activación.
    for (let paginaNumero = 0; paginaNumero < 10; paginaNumero++) {
      if (interrumpir.aborted) return;
      const cursor = await leerMeta<Cursor>(db.transaction('meta').store, claveCursor) ?? { despues: '0' };
      const consulta = new URLSearchParams({ despues: cursor.despues });
      if (cursor.hasta !== undefined) consulta.set('hasta', cursor.hasta);
      const respuesta = await peticion(concesion, `/eventos?${consulta}`, { headers: headersDe(alcance), signal: interrumpir });
      const pagina = await leerRespuesta(respuesta, PaginaV2Schema);
      if (!paginaOrdenada(pagina, cursor)) throw new RespuestaNoValida('La página del feed incumple el cursor.');

      const tx = db.transaction(['meta', 'proyecciones', 'offline'], 'readwrite');
      const meta = tx.objectStore('meta');
      const proyecciones = tx.objectStore('proyecciones');
      const copias = tx.objectStore('offline');
      if (!await concesion.vigente(meta)) {
        await tx.done;
        throw new ConcesionVencida();
      }
      try {
        for (const evento of pagina.eventos) {
          const id: [string, string] = [feed, evento.intervencionId];
          const anterior = await proyecciones.get(id);
          if (!anterior) {
            // La copia anterior de Inspección vive bajo la clave sin el prefijo del feed.
            const claveCopia = claveCopiaInspeccion(clave, evento.intervencionId);
            if (await copias.getKey(claveCopia) === undefined) {
              const legado = await proyecciones.get([clave, evento.intervencionId]);
              const copia = CopiaInspeccionSchema.safeParse(legado?.estado);
              if (copia.success) await copias.put(copia.data, claveCopia);
            }
          }
          let proyectada: ReturnType<typeof reducirEventoV2>;
          try {
            proyectada = reducirEventoV2(anterior?.estado as unknown as Parameters<typeof reducirEventoV2>[0], evento);
          } catch (cause) {
            throw new RespuestaNoValida('No se pudo aplicar un cambio del servidor.', { cause });
          }
          await proyecciones.put({
            ultimoSeq: evento.seq, version: proyectada.version, estado: proyectada as unknown as ProyeccionLocal['estado'],
          }, id);
        }
        await meta.put(JSON.stringify({ despues: pagina.siguiente, hasta: pagina.hayMas ? pagina.hasta : undefined }), claveCursor);
        await meta.put(JSON.stringify('disponible'), claveEstado);
        await meta.delete(claveFallo);
        await tx.done;
      } catch (error) {
        try { tx.abort(); } catch { /* IndexedDB pudo abortar primero. */ }
        await tx.done.catch(() => undefined);
        throw error;
      }
      if (!pagina.hayMas) return;
    }
  } catch (error) {
    if (error instanceof ConcesionVencida || interrumpir.aborted) return;
    if (!(error instanceof SinContacto || error instanceof RespuestaNoValida || error instanceof Rechazo)) throw error;
    await registrarEstadoServidor(db, clave, concesion, error, anterior);
  }
}

async function registrarEstadoServidor(
  db: DB, clave: string, concesion: ConcesionActiva, error: unknown, previo?: Fallo,
) {
  const tx = db.transaction('meta', 'readwrite');
  if (await concesion.vigente(tx.store)) {
    const estado: EstadoCola['estadoServidor'] = cambioContexto(error) ? 'contexto-cambio'
      : error instanceof SinContacto ? 'sin-contacto' : 'respuesta-no-valida';
    const feed = alcanceFeed(clave);
    await tx.store.put(JSON.stringify(estado), claveMeta('servidor', feed));
    await tx.store.put(JSON.stringify(programarFallo(error, previo, false)), claveMeta('feed-fallo', feed));
  }
  await tx.done;
}

/** Cuerpo de `POST /v2/eventos` para una captura de la cola. El relevo QR envía el mismo para que el servidor lo reconozca. */
export function cuerpoDeRegistro(propuesta: CapturaPendiente['propuesta']) {
  if (propuesta.tipo !== 'comentario-agregado') return propuesta;
  const { intervencionId, datos, ...metadatos } = propuesta;
  // La imagen del comentario viaja como `evidencias` (OF-ADJUNTOS, TMP-122); sin imagen, JSON la omite.
  return { ...metadatos, payload: { intervencionId, texto: datos.texto, evidencias: datos.evidencias } };
}

async function publicar(
  db: DB, alcance: AlcanceLocal, captura: CapturaPendiente, concesion: ConcesionActiva,
) {
  const { propuesta, fotos } = captura;
  const headers = headersDe(alcance);
  for (const hash of fotos) {
    const adjunto = await db.get('blobs', [captura.alcance, hash]);
    if (!adjunto) throw new Rechazo('FOTO_LOCAL_AUSENTE', 422);
    const ruta = `/intervenciones/${encodeURIComponent(propuesta.intervencionId)}/evidencias/${encodeURIComponent(hash)}`;
    const subida = await peticion(concesion, ruta, {
      method: 'PUT', headers: { ...headers, 'Content-Type': 'image/jpeg' }, body: adjunto.bytes,
    });
    let recibo;
    try {
      recibo = await subida.json();
    } catch (cause) {
      throw new RespuestaNoValida('No se pudo leer el recibo de la foto.', { cause });
    }
    if (recibo?.sha256 !== hash || recibo?.bytes !== adjunto.bytes.size) {
      throw new RespuestaNoValida('El servidor devolvió un recibo de foto distinto.');
    }
  }
  const { datos } = propuesta;
  const cuerpo = cuerpoDeRegistro(propuesta);
  const respuesta = await peticion(concesion, '/eventos', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
  });
  const { duplicado, evento } = await leerRespuesta(respuesta, AckV2Schema);
  const operativa = evento.datos.versionOperativa ?? evento.version;
  const comentario = evento.tipo === 'comentario-agregado' && evento.datos.versionOperativa !== undefined;
  const versionValida = comentario
    ? typeof operativa === 'number' && Number.isSafeInteger(operativa)
      && operativa >= propuesta.versionBase && operativa < evento.version && evento.datos.texto === datos.texto
      && JSON.stringify(evento.datos.evidencias) === JSON.stringify(datos.evidencias)
    : operativa === propuesta.versionBase + 1 && evento.version >= operativa;
  if (respuesta.status !== (duplicado ? 200 : 201)
    || evento.id !== propuesta.id || evento.intervencionId !== propuesta.intervencionId
    || evento.actor.id !== alcance.actorId || evento.dispositivoId !== alcance.dispositivoId
    || evento.tipo !== propuesta.tipo || evento.capturadoEnDispositivo !== propuesta.capturadoEnDispositivo
    || !versionValida || evento.importacionId !== null
    || (!duplicado && evento.revisionPermisos !== alcance.revisionPermisos)) {
    throw new RespuestaNoValida('El ACK no corresponde a la captura.');
  }
  return evento;
}

async function resolverCaptura(
  db: DB, captura: CapturaPendiente, concesion: ConcesionActiva,
  resultado: { ack: EventoConfirmadoV2 } | { fallo: Fallo },
) {
  const { alcance, propuesta } = captura;
  const tx = db.transaction(['meta', 'outbox', 'blobs'], 'readwrite');
  const meta = tx.objectStore('meta');
  const cola = tx.objectStore('outbox');
  if (!await concesion.vigente(meta)) {
    await tx.done;
    return false;
  }
  const claveFallo = claveMeta('captura', alcance, propuesta.id);
  if ('ack' in resultado) {
    await meta.put(JSON.stringify(resultado.ack), claveMeta('ack', alcance, propuesta.id));
    await meta.delete(claveFallo);
    await cola.delete([alcance, propuesta.id]);
    if (captura.fotos.length) {
      const restantes = await cola.index('porProximoIntento').getAll(rango(alcance));
      const fotosEnUso = new Set(restantes.flatMap(({ fotos }) => fotos));
      for (const hash of captura.fotos) {
        if (!fotosEnUso.has(hash)) await tx.objectStore('blobs').delete([alcance, hash]);
      }
    }
  } else {
    await meta.put(JSON.stringify(resultado.fallo), claveFallo);
    await cola.put({ ...captura, proximoIntento: resultado.fallo.reintentarEn });
  }
  await tx.done;
  return true;
}

function capturasPorRecrear(origen: CapturaPendiente, capturas: CapturaPendiente[]) {
  // La versión esperada liga también a las capturas posteriores de la misma intervención.
  const porPredecesor = new Map<string, CapturaPendiente[]>();
  const ultimaPorIntervencion = new Map<string, string>();
  for (const captura of capturas.sort((a, b) => a.ordenLocal - b.ordenLocal)) {
    const { id, intervencionId } = captura.propuesta;
    const previa = ultimaPorIntervencion.get(intervencionId);
    const predecesores = previa ? [...captura.predecesores, previa] : captura.predecesores;
    for (const predecesor of new Set(predecesores)) {
      const dependientes = porPredecesor.get(predecesor) ?? [];
      dependientes.push(captura);
      porPredecesor.set(predecesor, dependientes);
    }
    ultimaPorIntervencion.set(intervencionId, id);
  }

  const afectadas = new Map([[origen.propuesta.id, origen]]);
  for (const id of afectadas.keys()) {
    for (const captura of porPredecesor.get(id) ?? []) afectadas.set(captura.propuesta.id, captura);
  }
  afectadas.delete(origen.propuesta.id);
  return afectadas;
}

export async function resolverCapturaEnRevision(
  alcance: AlcanceLocal,
  id: string,
  decision: { conservarRemoto: true } | { reemplazo: PropuestaCaptura },
): Promise<CapturaPendiente | undefined> {
  const contexto = { ...alcance };
  const destino = claveDeAlcance(contexto);
  const reemplazar = 'reemplazo' in decision;
  if (reemplazar ? !decision.reemplazo : decision.conservarRemoto !== true) {
    throw new Error('Elige conservar el estado remoto o indica un reemplazo.');
  }
  const entrada = reemplazar ? structuredClone(decision.reemplazo) : undefined;
  const db = await abrirBaseLocal();
  const tx = db.transaction(['meta', 'outbox', 'blobs', 'proyecciones'], 'readwrite');
  const meta = tx.objectStore('meta');
  const cola = tx.objectStore('outbox');
  const blobs = tx.objectStore('blobs');

  try {
    const enCola = await cola.getAll();
    let original = enCola.find((captura) => captura.alcance === destino && captura.propuesta.id === id);
    if (!original) {
      const anteriores = enCola.filter((captura) => captura.propuesta.id === id
        && esDeContextoAnterior(captura, contexto, destino));
      if (anteriores.length > 1) throw new Error('Hay varias capturas anteriores con ese identificador.');
      original = anteriores[0];
    }
    if (!original) {
      await tx.done;
      return undefined;
    }

    const origen = original.alcance;
    const llaveFallo = claveMeta('captura', origen, id);
    const fallo = await leerMeta<Fallo>(meta, llaveFallo);
    if (origen === destino && !fallo?.revision) throw new Error('La captura no está en revisión.');
    const sesion = await leerMeta<AlcanceLocal>(meta, claveMeta('sesion', contexto.actorId));
    if (sesion && claveDeAlcance(sesion) !== destino) throw new Error('Recarga la sesión antes de conciliar la captura.');
    const concesion = await leerMeta<Concesion>(meta, claveMeta('concesion', origen));
    if (concesion && concesion.vence > Date.now()) throw new Error('Espera a que termine la sincronización y vuelve a intentar.');

    const restantes = enCola.filter((captura) => captura.alcance === origen && captura.propuesta.id !== id);
    const porRecrear = capturasPorRecrear(original, [original, ...restantes]);
    let reemplazo: CapturaPendiente | undefined;
    if (entrada) {
      const { predecesores = [], ...datosEntrada } = entrada;
      const propuesta = EventoPropuestoV2Schema.parse(datosEntrada);
      const { intervencionId, dispositivoId, id: nuevoId, versionBase } = propuesta;
      if (intervencionId !== original.propuesta.intervencionId || dispositivoId !== contexto.dispositivoId) {
        throw new Error('El reemplazo debe corresponder a la misma intervención y dispositivo.');
      }
      if (nuevoId === id || enCola.some((captura) => captura.propuesta.id === nuevoId)
        || await meta.get(claveMeta('ack', destino, nuevoId)) !== undefined) {
        throw new Error('El reemplazo requiere un identificador nuevo.');
      }
      if (predecesores.some((previo) => previo === id || previo === nuevoId || porRecrear.has(previo))) {
        throw new Error('El reemplazo depende de una captura que debe recrearse.');
      }

      const proyecciones = tx.objectStore('proyecciones');
      const [proyeccion, copiaAnterior] = await Promise.all([
        proyecciones.get([alcanceFeed(destino), intervencionId]),
        proyecciones.get([destino, intervencionId]),
      ]);
      const detalles = fallo?.detalles;
      const versionEnConflicto = original.contexto.servidorId === contexto.servidorId
        && detalles && typeof detalles === 'object' && 'versionActual' in detalles ? detalles.versionActual : undefined;
      if (versionBase < Math.max(proyeccion?.version ?? 0, copiaAnterior?.version ?? 0,
        typeof versionEnConflicto === 'number' ? versionEnConflicto : 0)) {
        throw new Error('Revisa la versión vigente de la intervención antes de reemplazar la captura.');
      }

      const fotos = 'evidencias' in propuesta.datos ? propuesta.datos.evidencias ?? [] : [];
      for (const hash of fotos) {
        if (await blobs.getKey([destino, hash])) continue;
        const foto = await blobs.get([origen, hash]);
        if (!foto) throw new Error('Falta una foto local del reemplazo.');
        await blobs.put(foto, [destino, hash]);
      }
      const ordenAnterior = await meta.get('ordenLocal');
      const ordenLocal = origen === destino ? original.ordenLocal : (typeof ordenAnterior === 'number' ? ordenAnterior : 0) + 1;
      reemplazo = {
        alcance: destino, contexto, propuesta, predecesores, fotos, ordenLocal,
        proximoIntento: 0, sincronizadoEnServidor: null,
      };
      await cola.add(reemplazo);
      if (origen !== destino) await meta.put(ordenLocal, 'ordenLocal');
    }

    await cola.delete([origen, id]);
    await meta.delete(llaveFallo);
    for (const captura of porRecrear.values()) {
      const predecesores = captura.predecesores.filter((previo) => previo !== id && !porRecrear.has(previo));
      const reintentarEn = Number.MAX_SAFE_INTEGER;
      const incidencia: Fallo = {
        codigo: 'DEPENDENCIA_POR_RECREAR', revision: true, detalles: { capturaId: id },
        intentos: 0, noAntes: 0, reintentarEn,
      };
      await cola.put({ ...captura, predecesores, proximoIntento: reintentarEn });
      await meta.put(JSON.stringify(incidencia), claveMeta('captura', origen, captura.propuesta.id));
    }

    const fotosEnUso = new Set(restantes.flatMap(({ fotos }) => fotos));
    if (reemplazo?.alcance === origen) {
      for (const hash of reemplazo.fotos) fotosEnUso.add(hash);
    }
    for (const hash of original.fotos) {
      if (!fotosEnUso.has(hash)) await blobs.delete([origen, hash]);
    }
    await tx.done;
    if (reemplazo) programarEnvioEnSegundoPlano();
    return reemplazo;
  } catch (error) {
    try { tx.abort(); } catch { /* IndexedDB pudo abortar primero. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
}

/** Una vuelta por alcance en esta página. `pedidos`: quienes esperan a que se publique lo que ya está en la cola. */
interface Vuelta {
  resultado: Promise<ResultadoSincronizacion>;
  ahora: boolean;
  pedidos: Array<(vuelta: Vuelta) => void>;
  descarga?: AbortController;
}
type Cerrojo = 'propio' | 'ocupado' | 'sin-cerrojos';
const vueltas = new Map<string, Vuelta>();
/** Lo que espera un envío pedido «ahora» al cerrojo que tiene otra pestaña o el service worker. */
const ESPERA_CERROJO_MS = 5000;

/**
 * Pide publicar ya lo que hay en la cola (ENTREGA-CARRERA, TMP-161). Si corre una vuelta (el sondeo del indicador),
 * esta vuelve a leer la cola y, si estaba descargando el feed, corta la descarga, publica y la reanuda desde el cursor:
 * una corrección recién guardada no espera al feed ni a la vuelta siguiente. Se resuelve al terminar de publicar.
 */
function pedirEnvio(alcance: AlcanceLocal): Promise<Vuelta> {
  const clave = claveDeAlcance(alcance);
  return new Promise((resolver) => {
    const vuelta = vueltas.get(clave);
    if (!vuelta) {
      iniciar({ ...alcance }, clave, true, [resolver]);
      return;
    }
    vuelta.ahora = true;
    vuelta.pedidos.push(resolver);
    vuelta.descarga?.abort();
  });
}

/** Publica lo que ya está en la cola sin esperar a la descarga del feed; después se leen el acuse o la incidencia. */
export async function enviarV2(alcance: AlcanceLocal): Promise<void> {
  await pedirEnvio(alcance);
}

export function sincronizarV2(alcance: AlcanceLocal, ahora = false): Promise<ResultadoSincronizacion> {
  if (ahora) return pedirEnvio(alcance).then(({ resultado }) => resultado);
  const clave = claveDeAlcance(alcance);
  return (vueltas.get(clave) ?? iniciar({ ...alcance }, clave, false, [])).resultado;
}

function iniciar(alcance: AlcanceLocal, clave: string, ahora: boolean, pedidos: Vuelta['pedidos']): Vuelta {
  const vuelta: Vuelta = { ahora, pedidos, resultado: Promise.resolve({ enviados: 0, pendientes: 0 }) };
  vueltas.set(clave, vuelta);
  const cerrar = (bien: boolean) => {
    vueltas.delete(clave);
    const quedan = vuelta.pedidos.splice(0);
    if (!quedan.length) return;
    // Lo pedido mientras se soltaba la concesión sale en otra vuelta; tras un error, se avisa para que lea su estado.
    if (bien) iniciar(alcance, clave, true, quedan);
    else for (const avisar of quedan) avisar(vuelta);
  };
  vuelta.resultado = conCerrojo(clave, ahora, (cerrojo) => ejecutar(alcance, clave, vuelta, cerrojo)).then(
    (resultado) => { cerrar(true); return resultado; },
    (error: unknown) => { cerrar(false); throw error; },
  );
  // `enviarV2` no espera el resultado: su fallo no queda como rechazo sin manejar (quien lo espera lo recibe igual).
  vuelta.resultado.catch(() => undefined);
  return vuelta;
}

/**
 * Cerrojo del navegador (Web Locks) mientras dura la vuelta: lo comparten pestañas y service worker, y se suelta solo
 * si la página navega o se cierra a mitad de envío. La concesión de IndexedDB no: quedaba hasta 20 s y bloqueaba el
 * envío de la página nueva («Guardar corrección» sin acuse). Con el cerrojo, la concesión solo se escribe bajo él;
 * sin Web Locks (http no seguro) se sigue solo con la concesión. Un envío pedido «ahora» espera al cerrojo un poco.
 */
function conCerrojo<T>(clave: string, esperar: boolean, trabajo: (cerrojo: Cerrojo) => Promise<T>): Promise<T> {
  const cerrojos = typeof navigator === 'undefined' ? undefined : navigator.locks as LockManager | undefined;
  if (!cerrojos) return trabajo('sin-cerrojos');
  const nombre = `pilas:sincronizacion:${clave}`;
  if (!esperar) return cerrojos.request(nombre, { ifAvailable: true }, (cerrojo) => trabajo(cerrojo ? 'propio' : 'ocupado'));
  let empezo = false;
  return cerrojos.request(nombre, { signal: AbortSignal.timeout(ESPERA_CERROJO_MS) }, () => {
    empezo = true;
    return trabajo('propio');
  }).catch((error: unknown) => {
    if (empezo) throw error;
    return trabajo('ocupado');
  });
}

async function ejecutar(alcance: AlcanceLocal, clave: string, vuelta: Vuelta, cerrojo: Cerrojo): Promise<ResultadoSincronizacion> {
  const atendidos: Vuelta['pedidos'] = [];
  const tomarPedidos = () => { atendidos.push(...vuelta.pedidos.splice(0)); };
  const avisar = () => { for (const avisado of atendidos.splice(0)) avisado(vuelta); };
  tomarPedidos();
  try {
    const db = await abrirBaseLocal();
    let enviados = 0;
    // Con el cerrojo en otra pestaña viva, envía ella: aquí no se escribe ni se toma la concesión.
    const concesion = cerrojo === 'ocupado' ? undefined : await adquirir(db, clave, cerrojo === 'propio');
    if (!concesion) return { enviados, pendientes: await db.countFromIndex('outbox', 'porProximoIntento', rango(clave)) };
    try {
      for (;;) {
        tomarPedidos();
        const publicacion = await publicarCola(db, alcance, clave, concesion, vuelta.ahora);
        enviados += publicacion.enviados;
        if (publicacion.fin) break;
        // Lo guardado mientras se publicaba entra en otra lectura de la cola antes de descargar.
        if (vuelta.pedidos.length) continue;
        avisar();
        const descarga = new AbortController();
        vuelta.descarga = descarga;
        await descargar(db, clave, alcance, concesion, vuelta.ahora || enviados > 0, descarga.signal);
        vuelta.descarga = undefined;
        if (!vuelta.pedidos.length) break;
      }
    } finally {
      vuelta.descarga = undefined;
      avisar();
      await concesion.liberar();
    }
    return { enviados, pendientes: await db.countFromIndex('outbox', 'porProximoIntento', rango(clave)) };
  } finally {
    avisar();
  }
}

/** Una lectura de la cola y su publicación en orden. `fin`: cambió el contexto o se perdió la concesión. */
async function publicarCola(
  db: DB, alcance: AlcanceLocal, clave: string, concesion: ConcesionActiva, ahora: boolean,
): Promise<{ enviados: number; fin: boolean }> {
  const cola = await leerPendientes(db, clave);
  const pausadas = new Set<string>();
  let enviados = 0;
  for (const captura of cola.sort((a, b) => a.ordenLocal - b.ordenLocal)) {
    const { id, intervencionId } = captura.propuesta;
    if (pausadas.has(intervencionId)) continue;

    const meta = db.transaction('meta').store;
    const [fallo, ...predecesores] = await Promise.all([
      leerMeta<Fallo>(meta, claveMeta('captura', clave, id)),
      ...captura.predecesores.map((id) => meta.get(claveMeta('ack', clave, id))),
    ]);
    if (fallo?.revision || predecesores.some((ack) => ack === undefined)
      || Date.now() < (ahora ? fallo?.noAntes ?? 0 : captura.proximoIntento)) {
      pausadas.add(intervencionId);
      continue;
    }
    let ack: EventoConfirmadoV2;
    try {
      ack = await publicar(db, alcance, captura, concesion);
    } catch (error) {
      if (error instanceof ConcesionVencida) return { enviados, fin: true };
      if (cambioContexto(error)) {
        await registrarEstadoServidor(db, clave, concesion, error, fallo);
        return { enviados, fin: true };
      }
      if (!await resolverCaptura(db, captura, concesion, { fallo: programarFallo(error, fallo) })) return { enviados, fin: true };
      pausadas.add(intervencionId);
      continue;
    }
    if (!await resolverCaptura(db, captura, concesion, { ack })) return { enviados, fin: true };
    enviados++;
  }
  return { enviados, fin: false };
}
