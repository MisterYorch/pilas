import { ItemChecklistSchema, type ItemChecklist } from '@compufest/dominio';
import { z } from 'zod';
import { abrirBaseLocal } from '../../datos/base-local.js';
import { claveCopiaInspeccion, CopiaInspeccionSchema } from '../../datos/copia-inspeccion.js';
import type { CapturaPendiente } from '../../datos/contrato-v2.js';
import { guardarCaptura, leerAck, obtenerAlcance, obtenerDispositivoId, type AlcanceLocal, type FotoCaptura } from '../../datos/outbox.js';
import { esNoAplica, PREFIJO_NO_APLICA, type BaseInspeccion, type CapturaDeInspeccion } from './dominio.js';

export const SIN_SESION = 'sin-sesion';

// Misma forma que la clave de alcance de `datos/outbox.ts`, que no la exporta.
export const claveDeAlcance = (alcance: AlcanceLocal) =>
  JSON.stringify([alcance.servidorId, alcance.actorId, alcance.revisionPermisos, alcance.dispositivoId]);

export function cabeceras(alcance: AlcanceLocal): Record<string, string> {
  if (alcance.servidorId === SIN_SESION) return { 'X-Actor-Id': alcance.actorId };
  return { 'X-Actor-Id': alcance.actorId, 'X-Servidor-Id': alcance.servidorId, 'X-Revision-Permisos': alcance.revisionPermisos };
}

// Sesión del registro común (obtenerAlcance guarda la última confirmada); sin ninguna previa, un alcance provisional.
export async function abrirSesion(rol: string): Promise<AlcanceLocal> {
  try {
    return await obtenerAlcance(rol);
  } catch {
    return { servidorId: SIN_SESION, actorId: rol, revisionPermisos: SIN_SESION, dispositivoId: await obtenerDispositivoId() };
  }
}

const HallazgoProyectadoSchema = z.object({
  hallazgoId: z.string(),
  severidad: z.enum(['menor', 'mayor', 'crítica']),
  clase: z.enum(['observacion', 'no_conformidad']).optional(),
  descripcion: z.string().optional(),
  ordenChecklist: z.number().int().positive().optional(),
  abierto: z.boolean(),
}).passthrough();

export const ProyeccionSchema = z.object({
  id: z.string(),
  version: z.number().int().nonnegative(),
  ultimoSeq: z.string(),
  estado: z.string(),
  planResuelto: z.object({
    entrada: z.object({
      numeroIot: z.string().optional(),
      numeroOrden: z.string().optional(),
      empresa: z.string(),
      sistema: z.string().optional(),
      descripcion: z.string(),
    }).passthrough(),
    zona: z.object({ codigo: z.string(), nombre: z.string() }).passthrough(),
    supuestos: z.array(z.string()).default([]),
  }).passthrough(),
  checklist: z.array(ItemChecklistSchema),
  respuestas: z.array(z.object({
    orden: z.number().int().positive(), valor: z.unknown(), actorId: z.string().optional(), eventoId: z.string().optional(),
  }).passthrough()),
  hallazgos: z.array(HallazgoProyectadoSchema),
}).passthrough();

export type Proyeccion = z.infer<typeof ProyeccionSchema>;

export type Carga =
  | { tipo: 'lista'; proyeccion: Proyeccion; origen: 'servidor' | 'telefono'; copiadaEn: string }
  | { tipo: 'no_encontrada' }
  | { tipo: 'sin_copia' };

export async function cargarProyeccion(alcance: AlcanceLocal, intervencionId: string): Promise<Carga> {
  const db = await abrirBaseLocal();
  const ambito = claveDeAlcance(alcance);
  const clave = claveCopiaInspeccion(ambito, intervencionId);
  try {
    const respuesta = await fetch(`/api/v2/intervenciones/${encodeURIComponent(intervencionId)}`, {
      headers: cabeceras(alcance), signal: AbortSignal.timeout(6000),
    });
    if (respuesta.status === 404) return { tipo: 'no_encontrada' };
    const leida = respuesta.ok ? ProyeccionSchema.safeParse(await respuesta.json()) : null;
    if (leida?.success) {
      const copiadaEn = new Date().toISOString();
      await db.put('offline', { proyeccion: leida.data, copiadaEn }, clave);
      return { tipo: 'lista', proyeccion: leida.data, origen: 'servidor', copiadaEn };
    }
  } catch {
    // Sin red o servidor caído: se usa la copia del teléfono.
  }
  // Una instalación actualizada puede tener todavía la copia en su ubicación anterior.
  const lectura = db.transaction(['offline', 'proyecciones']);
  const guardada = await lectura.objectStore('offline').get(clave)
    ?? (await lectura.objectStore('proyecciones').get([ambito, intervencionId]))?.estado;
  const copia = CopiaInspeccionSchema.safeParse(guardada);
  const proyeccion = copia.success ? ProyeccionSchema.safeParse(copia.data.proyeccion) : null;
  if (copia.success && proyeccion?.success) return { tipo: 'lista', proyeccion: proyeccion.data, origen: 'telefono', copiadaEn: copia.data.copiadaEn };
  return { tipo: 'sin_copia' };
}

export interface Asiento extends CapturaDeInspeccion {
  versionBase: number;
  capturadoEnDispositivo: string;
  fotos: string[];
  // Solo el acuse del servidor guardado en el teléfono marca «Recibido»; salir de la cola no basta.
  // `version` es la versión que el registro asignó al evento: la base de la captura siguiente (TMP-52 P1-1).
  acuse: { sincronizadoEnServidor: string; version?: number } | null;
}

const AsientoSchema = z.object({
  id: z.string(),
  tipo: z.string(),
  datos: z.record(z.string(), z.unknown()),
  versionBase: z.number(),
  capturadoEnDispositivo: z.string(),
  fotos: z.array(z.string()),
  acuse: z.object({ sincronizadoEnServidor: z.string(), version: z.number().int().positive().optional() }).nullable(),
});

export const claveDeDiario = (alcance: AlcanceLocal, intervencionId: string) => `diario:inspeccion:${claveDeAlcance(alcance)}:${intervencionId}`;

export function leerDiario(valor: unknown): Asiento[] {
  if (typeof valor !== 'string') return [];
  try {
    const asientos = z.array(AsientoSchema).safeParse(JSON.parse(valor));
    return asientos.success ? asientos.data : [];
  } catch {
    return [];
  }
}

export interface EstadoDeCampo {
  diario: Asiento[];
  pendientes: CapturaPendiente[];
}

export async function leerEstadoDeCampo(alcance: AlcanceLocal, intervencionId: string): Promise<EstadoDeCampo> {
  const db = await abrirBaseLocal();
  const clave = claveDeAlcance(alcance);
  const lectura = db.transaction(['meta', 'outbox']);
  const [diario, pendientes] = await Promise.all([
    lectura.objectStore('meta').get(claveDeDiario(alcance, intervencionId)),
    lectura.objectStore('outbox').index('porIntervencion')
      .getAll(IDBKeyRange.bound([clave, intervencionId, 0], [clave, intervencionId, Number.MAX_SAFE_INTEGER])),
  ]);
  await lectura.done;
  const asientos = leerDiario(diario);
  const conocidos = new Set(asientos.map(({ id }) => id));
  // Si el diario no llegó a escribirse, la cola es la fuente de verdad de lo guardado.
  for (const { propuesta, fotos } of pendientes) {
    if (!conocidos.has(propuesta.id)) {
      asientos.push({ id: propuesta.id, tipo: propuesta.tipo, datos: propuesta.datos, versionBase: propuesta.versionBase, capturadoEnDispositivo: propuesta.capturadoEnDispositivo, fotos: [...fotos], acuse: null });
    }
  }
  await Promise.all(asientos.filter(({ acuse }) => !acuse).map(async (asiento) => {
    const ack = await leerAck(alcance, asiento.id);
    if (ack) asiento.acuse = { sincronizadoEnServidor: ack.sincronizadoEnServidor, version: ack.version };
  }));
  return { diario: asientos, pendientes };
}

// Versión sobre la que va la captura siguiente: la mayor entre la proyección leída, los acuses de este teléfono
// y la cadena de capturas aún en cola. Si otra persona escribió y la proyección no lo refleja, el registro
// contesta 409 y el conflicto se conserva (TMP-52 P1-1).
export function versionSiguiente(versionProyeccion: number, campo: EstadoDeCampo): number {
  let version = versionProyeccion;
  for (const { acuse } of campo.diario) if (acuse?.version !== undefined) version = Math.max(version, acuse.version);
  for (const { propuesta } of campo.pendientes) version = Math.max(version, propuesta.versionBase + 1);
  return version;
}

// Hallazgos que este actor guardó desde este teléfono. El diario y la cola son por alcance (servidor, actor,
// permisos y dispositivo): son la procedencia comprobada, porque la proyección no guarda el autor de cada hallazgo.
export function propiosDe(campo: EstadoDeCampo): Set<string> {
  const propios = new Set<string>();
  for (const { tipo, datos } of campo.diario) {
    if (tipo === 'hallazgo-registrado' && typeof datos.hallazgoId === 'string') propios.add(datos.hallazgoId);
  }
  return propios;
}

// Cada actor responde con su propia serie: el registro exige una respuesta propia para entregar y verificar (TMP-52 P1-2).
// Una nota de «No aplica» sin procedencia propia no se ve elegida ni hace saltar el punto: es un antecedente.
// `null` toma todas las series: lo usa quien solo consulta.
export function baseDesde(proyeccion: Proyeccion, actorId: string | null, propios: ReadonlySet<string>): BaseInspeccion {
  if (actorId === null) return { respuestas: proyeccion.respuestas, hallazgos: proyeccion.hallazgos };
  return {
    respuestas: proyeccion.respuestas.filter((respuesta) => respuesta.actorId === actorId),
    hallazgos: proyeccion.hallazgos.filter((hallazgo) => !esNoAplica(hallazgo) || propios.has(hallazgo.hallazgoId)),
  };
}

export type Antecedente =
  | { tipo: 'respuesta'; actorId: string; valor: unknown }
  // La proyección no guarda el autor del hallazgo: la observación se muestra sin atribuirla a un rol.
  | { tipo: 'observacion'; actorId: null; nota: string };

// Lo que otras personas dejaron en el mismo punto, para quien verifica: sus respuestas con autor y las notas de
// «No aplica» que no salieron de este alcance.
export function antecedentesDe(proyeccion: Proyeccion, actorId: string, orden: number, propios: ReadonlySet<string>): Antecedente[] {
  const respuestas: Antecedente[] = proyeccion.respuestas
    .filter((respuesta) => respuesta.orden === orden && respuesta.actorId !== undefined && respuesta.actorId !== actorId)
    .map((respuesta) => ({ tipo: 'respuesta', actorId: respuesta.actorId!, valor: respuesta.valor }));
  const observaciones: Antecedente[] = proyeccion.hallazgos
    .filter((hallazgo) => hallazgo.ordenChecklist === orden && esNoAplica(hallazgo) && !propios.has(hallazgo.hallazgoId))
    .map((hallazgo) => ({ tipo: 'observacion', actorId: null, nota: hallazgo.descripcion!.slice(PREFIJO_NO_APLICA.length) }));
  return [...respuestas, ...observaciones];
}

export interface NuevaCaptura {
  // ID fijado por el intento de guardado: al repetirlo tras un fallo no se crea otra captura (TMP-52 P2-4).
  id?: string;
  tipo: 'respuesta-checklist' | 'hallazgo-registrado';
  datos: Record<string, string | number | boolean | string[]>;
  // Sin `predecesores`, la captura depende de la anterior del mismo guardado.
  fotos?: FotoCaptura[];
  predecesores?: string[];
}

export async function guardarEnTelefono(
  alcance: AlcanceLocal,
  intervencionId: string,
  versionBase: number,
  nueva: NuevaCaptura,
): Promise<Asiento> {
  const id = nueva.id ?? crypto.randomUUID();
  if (nueva.id) {
    // Un intento anterior ya la dejó en la cola: se reconstruye el diario desde ella y no se duplica.
    const previo = (await leerEstadoDeCampo(alcance, intervencionId)).diario.find((asiento) => asiento.id === id);
    if (previo) {
      await anotarEnDiario(alcance, intervencionId, previo);
      return previo;
    }
    // Ya confirmada y sin asiento ni cola (escritura del diario incompleta): se reconstruye desde el acuse de este
    // alcance con la versión del evento original, y no se vuelve a encolar (TMP-52 P2-4).
    const ack = await leerAck(alcance, id);
    if (ack && ack.intervencionId === intervencionId) {
      const evidencias = (ack.datos as { evidencias?: unknown }).evidencias;
      const confirmado: Asiento = {
        id, tipo: ack.tipo, datos: ack.datos as Record<string, unknown>, versionBase: ack.version - 1,
        capturadoEnDispositivo: ack.capturadoEnDispositivo ?? ack.sincronizadoEnServidor, // las capturas de campo siempre la traen
        fotos: Array.isArray(evidencias) ? evidencias.filter((sha256): sha256 is string => typeof sha256 === 'string') : [],
        acuse: { sincronizadoEnServidor: ack.sincronizadoEnServidor, version: ack.version },
      };
      await anotarEnDiario(alcance, intervencionId, confirmado);
      return confirmado;
    }
  }
  const capturadoEnDispositivo = new Date().toISOString();
  const fotos = nueva.fotos ?? [];
  await guardarCaptura(alcance, {
    id,
    dispositivoId: alcance.dispositivoId,
    intervencionId,
    versionBase,
    capturadoEnDispositivo,
    tipo: nueva.tipo,
    datos: nueva.datos,
    predecesores: nueva.predecesores,
  }, fotos);
  const asiento: Asiento = { id, tipo: nueva.tipo, datos: nueva.datos, versionBase, capturadoEnDispositivo, fotos: fotos.map(({ sha256 }) => sha256), acuse: null };
  await anotarEnDiario(alcance, intervencionId, asiento);
  return asiento;
}

async function anotarEnDiario(alcance: AlcanceLocal, intervencionId: string, asiento: Asiento): Promise<void> {
  const db = await abrirBaseLocal();
  const escritura = db.transaction('meta', 'readwrite');
  const clave = claveDeDiario(alcance, intervencionId);
  const diario = leerDiario(await escritura.store.get(clave));
  if (!diario.some(({ id }) => id === asiento.id)) await escritura.store.put(JSON.stringify([...diario, { ...asiento, acuse: null }]), clave);
  await escritura.done;
}

export async function leerFoto(alcance: AlcanceLocal, sha256: string): Promise<Blob | null> {
  const db = await abrirBaseLocal();
  return (await db.get('blobs', [claveDeAlcance(alcance), sha256]))?.bytes ?? null;
}

export type { ItemChecklist };

// Borrador local del hallazgo o de la nota de «No aplica» (TMP-52 P2-3): una recarga o un cierre del navegador no
// borran lo escrito ni la foto. Vive solo en este teléfono, por alcance e intervención, hasta guardarlo o descartarlo.
// Usa el almacén genérico `offline` de la base local: la limpieza de `blobs` del transporte no lo toca.
const BorradorSchema = z.object({
  orden: z.number().int().positive(),
  vista: z.enum(['hallazgo', 'justificar']),
  guardadoEn: z.string(),
  nota: z.string(),
  severidad: z.enum(['menor', 'mayor', 'crítica']).optional(),
  severidadFija: z.boolean().optional(),
  respuesta: z.union([z.boolean(), z.number(), z.string(), z.null()]).optional(),
  ids: z.object({ hallazgo: z.string(), capturaHallazgo: z.string(), capturaRespuesta: z.string() }),
  foto: z.object({ sha256: z.string(), bytes: z.instanceof(Blob), ancho: z.number(), alto: z.number() }).nullable().optional(),
});

export type BorradorLocal = z.infer<typeof BorradorSchema>;

const claveDeBorrador = (alcance: AlcanceLocal, intervencionId: string) => `borrador:inspeccion:${claveDeAlcance(alcance)}:${intervencionId}`;

export async function guardarBorrador(alcance: AlcanceLocal, intervencionId: string, borrador: BorradorLocal | null): Promise<void> {
  const db = await abrirBaseLocal();
  if (borrador) await db.put('offline', borrador, claveDeBorrador(alcance, intervencionId));
  else await db.delete('offline', claveDeBorrador(alcance, intervencionId));
}

export async function leerBorrador(alcance: AlcanceLocal, intervencionId: string): Promise<BorradorLocal | null> {
  const db = await abrirBaseLocal();
  const leido = BorradorSchema.safeParse(await db.get('offline', claveDeBorrador(alcance, intervencionId)));
  return leido.success ? leido.data : null;
}
