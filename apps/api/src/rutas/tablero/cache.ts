import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { SesionV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import type { RespuestaTablero } from '../../../../../packages/dominio/src/tablero/index.js';
import { consultarTrabajos } from './datos.js';

const maxEntradas = 8;
const maxBytesPorEntrada = 24 * 1024 * 1024;
const maxBytesTotales = 64 * 1024 * 1024;
type Lectura = { cuerpo: Buffer<ArrayBuffer>; etag: string };
type CacheTablero = { corte: string; entradas: Map<string, Lectura>; bytes: number };
const caches = new WeakMap<Database.Database, CacheTablero>();

// La sesión y estos dos contadores se leen en la misma transacción que los datos.
// data_version cubre commits ajenos, y total_changes cubre las escrituras locales.
export function leerTablero(
  db: Database.Database, sesion: SesionV2, desde: string, hasta: string, ahora: Date, usarCache: boolean,
): Lectura {
  const { servidorId, revisionPermisos, actor } = sesion;
  const clave = JSON.stringify([servidorId, revisionPermisos, actor.id, actor.rol, actor.empresa, desde, hasta]);
  const corte = usarCache
    ? `${db.pragma('data_version', { simple: true })}:${db.prepare('SELECT total_changes()').pluck().get()}`
    : null;
  let cache = corte === null ? undefined : caches.get(db);
  if (corte !== null && cache?.corte !== corte) {
    cache = { corte, entradas: new Map(), bytes: 0 };
    caches.set(db, cache);
  }
  if (cache) {
    const previa = cache.entradas.get(clave);
    if (previa) {
      cache.entradas.delete(clave);
      cache.entradas.set(clave, previa);
      return previa;
    }
  }
  const respuesta: RespuestaTablero = {
    desde, hasta, rol: actor.rol, generadoEn: ahora.toISOString(),
    trabajos: consultarTrabajos(db, actor, desde, hasta),
  };
  // Guarda los bytes UTF-8 listos para enviar y presupuestar sin volver a codificar.
  const cuerpo = Buffer.from(JSON.stringify(respuesta), 'utf8');
  const lectura = { cuerpo, etag: `"${createHash('sha256').update(cuerpo).digest('base64url')}"` };
  if (cache && cuerpo.byteLength <= maxBytesPorEntrada) {
    while (cache.entradas.size >= maxEntradas || cache.bytes + cuerpo.byteLength > maxBytesTotales) {
      const [antigua, entrada] = cache.entradas.entries().next().value!;
      cache.entradas.delete(antigua);
      cache.bytes -= entrada.cuerpo.byteLength;
    }
    cache.entradas.set(clave, lectura);
    cache.bytes += cuerpo.byteLength;
  }
  return lectura;
}
