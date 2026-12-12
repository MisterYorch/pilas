import { z } from 'zod';
import {
  ClavePublicaRelevoSchema, DestinoRelevoSchema, firmar, generarCifradoRelevo, generarFirmaRelevo,
  mensajeInscripcion, publicarClave,
} from '../../../../packages/dominio/src/relevo/crypto.js';
import { abrirBaseLocal } from './base-local.js';
import type { AlcanceLocal } from './contrato-v2.js';
import { claveDeAlcance } from '../sincronizacion/transporte.js';

const Directorio = z.object({ receptores: z.array(DestinoRelevoSchema.extend({ cifradoPublico: ClavePublicaRelevoSchema })) });
const InscripcionGuardada = Directorio.extend({ firmaPublica: ClavePublicaRelevoSchema, cifradoPublico: ClavePublicaRelevoSchema });
const InscripcionAnterior = Directorio.strict();
export type ReceptorInscrito = z.infer<typeof Directorio>['receptores'][number];

type Claves = { firma: CryptoKeyPair; cifrado: CryptoKeyPair };
type Preparacion = { claves: Claves; receptores: ReceptorInscrito[]; confirmada: boolean };
const inscripciones = new Map<string, { actualizar: boolean; pendiente: Promise<Preparacion | undefined> }>();

export function cabecerasRelevo(alcance: AlcanceLocal) {
  return { 'X-Actor-Id': alcance.actorId, 'X-Servidor-Id': alcance.servidorId, 'X-Revision-Permisos': alcance.revisionPermisos };
}

const llaveClaves = ({ servidorId, actorId, dispositivoId }: AlcanceLocal) =>
  `relevo:claves:${JSON.stringify([servidorId, actorId, dispositivoId])}`;
// La revisión del padrón cambia con la empresa y el rol. Conservamos las claves del dispositivo entre revisiones.
const llaveDirectorio = (alcance: AlcanceLocal) => `relevo:inscrito:${claveDeAlcance(alcance)}`;
const llavePausa = ({ servidorId, actorId }: AlcanceLocal) => `relevo:reintentar:${JSON.stringify([servidorId, actorId])}`;

async function clavesPublicas({ firma, cifrado }: Claves) {
  const [firmaPublica, cifradoPublico] = await Promise.all([publicarClave(firma.publicKey), publicarClave(cifrado.publicKey)]);
  return { firmaPublica, cifradoPublico };
}

async function obtenerClaves(alcance: AlcanceLocal): Promise<Claves> {
  const db = await abrirBaseLocal();
  const llave = llaveClaves(alcance);
  const guardadas = await db.get('offline', llave) as Claves | undefined;
  if (guardadas) return guardadas;
  const [firma, cifrado] = await Promise.all([generarFirmaRelevo(), generarCifradoRelevo()]);
  const tx = db.transaction('offline', 'readwrite');
  // Otra pestaña pudo escribir la clave mientras Web Crypto generaba la suya.
  const anterior = await tx.store.get(llave) as Claves | undefined;
  if (!anterior) await tx.store.add({ firma, cifrado } satisfies Claves, llave);
  await tx.done;
  return anterior ?? { firma, cifrado };
}

export async function leerPreparacion(alcance: AlcanceLocal): Promise<Preparacion | undefined> {
  const db = await abrirBaseLocal();
  const tx = db.transaction('offline');
  const [claves, directorio] = await Promise.all([
    tx.store.get(llaveClaves(alcance)) as Promise<Claves | undefined>, tx.store.get(llaveDirectorio(alcance)),
  ]);
  await tx.done;
  if (!claves) return;
  const inscrita = InscripcionGuardada.safeParse(directorio);
  if (inscrita.success) {
    const publicas = await clavesPublicas(claves);
    if (inscrita.data.firmaPublica === publicas.firmaPublica && inscrita.data.cifradoPublico === publicas.cifradoPublico) {
      return { claves, receptores: inscrita.data.receptores, confirmada: true };
    }
    return;
  }
  // Una instalación de r2 puede seguir usando su directorio sin red y confirmar sus claves al volver a conectar.
  const anterior = InscripcionAnterior.safeParse(directorio);
  if (anterior.success) return { claves, ...anterior.data, confirmada: false };
}

const rutaDispositivos = '/api/v2/relevo/dispositivos';

async function solicitarInscripcion(alcance: AlcanceLocal, claves: Claves, publicas: Awaited<ReturnType<typeof clavesPublicas>>) {
  const { servidorId, actorId, dispositivoId } = alcance;
  const mensaje = mensajeInscripcion(servidorId, actorId, dispositivoId, publicas.firmaPublica, publicas.cifradoPublico);
  const prueba = await firmar('inscripcion', mensaje, claves.firma.privateKey);
  return fetch(rutaDispositivos, {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(5000),
    headers: { ...cabecerasRelevo(alcance), 'Content-Type': 'application/json' },
    body: JSON.stringify({ dispositivoId, ...publicas, prueba }),
  });
}

async function inscribir(alcance: AlcanceLocal, actualizar: boolean): Promise<Preparacion | undefined> {
  let guardada = await leerPreparacion(alcance);
  if (!navigator.onLine || (guardada?.confirmada && !actualizar)) return guardada;
  const db = await abrirBaseLocal();
  const pausa = await db.get('offline', llavePausa(alcance));
  if (typeof pausa === 'number' && pausa > Date.now()) return guardada;

  try {
    const claves = guardada?.claves ?? await obtenerClaves(alcance);
    const publicas = await clavesPublicas(claves);
    let respuesta = guardada?.confirmada
      ? await fetch(`${rutaDispositivos}?dispositivoId=${encodeURIComponent(alcance.dispositivoId)}`, {
        method: 'GET', headers: cabecerasRelevo(alcance), cache: 'no-store', signal: AbortSignal.timeout(5000),
      })
      : await solicitarInscripcion(alcance, claves, publicas);
    if (guardada?.confirmada && respuesta.status === 404
      && (await respuesta.json().catch(() => undefined))?.error?.codigo === 'DISPOSITIVO_NO_INSCRITO') {
      await db.delete('offline', llaveDirectorio(alcance));
      guardada = undefined;
      respuesta = await solicitarInscripcion(alcance, claves, publicas);
    }
    if ([401, 403, 409].includes(respuesta.status)) {
      await db.delete('offline', llaveDirectorio(alcance));
      return;
    }
    if (respuesta.status === 429) {
      const espera = respuesta.headers.get('Retry-After') ?? '';
      const ahora = Date.now();
      const noAntes = /^\d+$/.test(espera) ? ahora + Number(espera) * 1000 : Date.parse(espera);
      await db.put('offline', Number.isFinite(noAntes) ? noAntes : ahora + 1000, llavePausa(alcance));
    }
    if (!respuesta.ok) return guardada;
    const directorio = Directorio.parse(await respuesta.json());
    await db.put('offline', { ...directorio, ...publicas }, llaveDirectorio(alcance));
    return { claves, ...directorio, confirmada: true };
  } catch {
    return guardada;
  }
}

/** Inscribe durante la sincronización normal. La cola común sigue trabajando si el relevo no está disponible. */
export function prepararDispositivo(alcance: AlcanceLocal, actualizar = false): Promise<Preparacion | undefined> {
  if (!globalThis.isSecureContext || !navigator.onLine) return leerPreparacion(alcance);
  const llave = claveDeAlcance(alcance);
  const anterior = inscripciones.get(llave);
  if (anterior) return actualizar && !anterior.actualizar
    ? anterior.pendiente.then(() => prepararDispositivo(alcance, true))
    : anterior.pendiente;
  const preparar = () => inscribir(alcance, actualizar);
  const pendiente = (navigator.locks ? navigator.locks.request(llavePausa(alcance), preparar) : preparar())
    .finally(() => inscripciones.delete(llave));
  inscripciones.set(llave, { actualizar, pendiente });
  return pendiente;
}
