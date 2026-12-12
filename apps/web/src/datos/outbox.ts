import { EventoConfirmadoSchema, EventoSchema, type Evento } from '@compufest/dominio';
import { avisarColaRevisada, programarEnvioEnSegundoPlano } from '../sincronizacion/sync-nativo.js';
import { abrirBaseLocal } from './base-local.js';
import { prepararDispositivo } from './dispositivo-relevo.js';
import { claveDeAlcance, consultarAlcance, sincronizarV2, type ResultadoSincronizacion } from '../sincronizacion/transporte.js';

export { leerAck, leerEstadoCola, leerIncidencia, leerProyeccionLocal } from '../sincronizacion/transporte.js';
export { resolverCapturaEnRevision } from '../sincronizacion/transporte.js';
export type { EstadoCola, ResultadoSincronizacion } from '../sincronizacion/transporte.js';
import type { AlcanceLocal, CapturaPendiente, FotoCaptura, PropuestaCaptura } from './contrato-v2.js';

export type { AlcanceLocal, EventoPropuestoV2, EventoConfirmadoV2, FotoCaptura, PropuestaCaptura } from './contrato-v2.js';

let sincronizacionEnCurso: Promise<ResultadoSincronizacion> | undefined;
const pausaLegada = 'outboxLegadoReintentarEn';

export async function encolar(entrada: Evento): Promise<void> {
  const evento = EventoSchema.parse(entrada);
  const db = await abrirBaseLocal();
  const escritura = db.transaction('outboxLegado', 'readwrite');
  const existente = await escritura.store.index('porId').getKey(evento.id);
  if (existente === undefined) {
    await escritura.store.add({ ...evento, creadoEn: evento.creadoEn ?? new Date().toISOString() });
  }
  await escritura.done;
  programarEnvioEnSegundoPlano();
}

async function confirmar(evento: Evento, db: Awaited<ReturnType<typeof abrirBaseLocal>>): Promise<boolean> {
  try {
    const respuesta = await fetch('/api/eventos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(evento),
      signal: AbortSignal.timeout(10_000),
    });
    const espera = respuesta.headers.get('Retry-After');
    if (respuesta.status === 429 && espera !== null) {
      const noAntes = /^\d+$/.test(espera) ? Date.now() + Number(espera) * 1000 : Date.parse(espera);
      if (Number.isFinite(noAntes)) await db.put('meta', noAntes, pausaLegada);
    }
    if (respuesta.status !== 200 && respuesta.status !== 201) return false;
    const confirmacion = EventoConfirmadoSchema.safeParse(await respuesta.json());
    return confirmacion.success && confirmacion.data.id === evento.id
      && confirmacion.data.duplicado === (respuesta.status === 200);
  } catch {
    return false;
  }
}

async function vaciarCola(): Promise<ResultadoSincronizacion> {
  const db = await abrirBaseLocal();
  const noAntes = await db.get('meta', pausaLegada);
  if (typeof noAntes === 'number' && noAntes > Date.now()) return { enviados: 0, pendientes: await db.count('outboxLegado') };
  let enviados = 0;

  for (;;) {
    const lectura = db.transaction('outboxLegado');
    const primero = await lectura.store.openCursor();
    await lectura.done;
    if (!primero) return { enviados, pendientes: 0 };
    if (!await confirmar(primero.value, db)) return { enviados, pendientes: await db.count('outboxLegado') };
    await db.delete('outboxLegado', primero.primaryKey);
    enviados++;
  }
}

function inscribirParaRelevo(alcance: AlcanceLocal) {
  if (globalThis.isSecureContext && navigator.onLine) {
    void Promise.resolve().then(() => prepararDispositivo(alcance)).catch(() => undefined);
  }
}

const enviosObservados = new WeakSet<Promise<ResultadoSincronizacion>>();

function enviarCola(alcance: AlcanceLocal, ahora = false) {
  const envio = sincronizarV2(alcance, ahora);
  // La carcasa y las pantallas pueden compartir una misma promesa de envío.
  if (typeof window !== 'undefined' && !enviosObservados.has(envio)) {
    enviosObservados.add(envio);
    void envio.then(({ enviados }) => {
      if (enviados > 0) avisarColaRevisada();
    }).catch(() => undefined);
  }
  return envio;
}

export function sincronizar(alcance?: AlcanceLocal): Promise<ResultadoSincronizacion> {
  if (alcance) {
    inscribirParaRelevo(alcance);
    return enviarCola(alcance);
  }
  sincronizacionEnCurso ??= vaciarCola().finally(() => { sincronizacionEnCurso = undefined; });
  return sincronizacionEnCurso;
}

export async function obtenerAlcance(actorId: string): Promise<AlcanceLocal> {
  return consultarAlcance(actorId, await obtenerDispositivoId());
}

export function reintentarSincronizacion(alcance: AlcanceLocal): Promise<ResultadoSincronizacion> {
  inscribirParaRelevo(alcance);
  return enviarCola(alcance, true);
}

export async function obtenerDispositivoId(): Promise<string> {
  const db = await abrirBaseLocal();
  const escritura = db.transaction('meta', 'readwrite');
  const guardado = await escritura.store.get('dispositivoId');
  const id = typeof guardado === 'string' ? guardado : crypto.randomUUID();
  if (guardado !== id) await escritura.store.put(id, 'dispositivoId');
  await escritura.done;
  return id;
}

export async function guardarCaptura(
  alcanceLocal: AlcanceLocal,
  entrada: PropuestaCaptura,
  adjuntos: readonly FotoCaptura[],
): Promise<CapturaPendiente> {
  const { contexto, fotos, propuesta: { predecesores = [], ...propuesta } } = structuredClone({
    contexto: alcanceLocal, fotos: adjuntos, propuesta: entrada,
  });
  if (propuesta.dispositivoId !== contexto.dispositivoId) {
    throw new Error('La propuesta corresponde a otra instalación.');
  }
  if (!/(?:Z|[+-]\d\d:\d\d)$/i.test(propuesta.capturadoEnDispositivo)) {
    throw new Error('La fecha de captura debe incluir una zona horaria.');
  }
  const capturadoEnDispositivo = new Date(propuesta.capturadoEnDispositivo).toISOString();
  const alcance = claveDeAlcance(contexto);
  const db = await abrirBaseLocal();
  const escritura = db.transaction(['meta', 'outbox', 'blobs'], 'readwrite');
  const cola = escritura.objectStore('outbox');
  const existente = await cola.get([alcance, propuesta.id]);
  if (existente) {
    await escritura.done;
    return existente;
  }

  const meta = escritura.objectStore('meta');
  const ordenAnterior = await meta.get('ordenLocal');
  const ordenLocal = typeof ordenAnterior === 'number' ? ordenAnterior + 1 : 1;
  const captura: CapturaPendiente = {
    alcance,
    contexto,
    propuesta: { ...propuesta, capturadoEnDispositivo },
    predecesores,
    fotos: fotos.map(({ sha256 }) => sha256),
    sincronizadoEnServidor: null,
    ordenLocal,
    proximoIntento: 0,
  };

  const blobs = escritura.objectStore('blobs');
  await Promise.all([
    ...fotos.map((foto) => blobs.put(foto, [alcance, foto.sha256])),
    cola.add(captura),
    meta.put(ordenLocal, 'ordenLocal'),
    escritura.done,
  ]);
  programarEnvioEnSegundoPlano();
  return captura;
}
