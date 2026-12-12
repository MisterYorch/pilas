import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statfsSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import type Database from 'better-sqlite3';
import { EVIDENCIA_BYTES_MAXIMOS, EVIDENCIA_LADO_MAXIMO } from '../../../../packages/dominio/src/inspeccion/index.js';
import { enteroDeEntorno } from '../limites-escritura.js';

const CUOTA_PREDETERMINADA = 256 * 1024 ** 2;
const RESERVA_PREDETERMINADA = 2 * 1024 ** 3;
const VIGENCIA_SUBIDA_PENDIENTE_MS = 24 * 60 * 60 * 1000;
const PREFIJO = /^[a-f0-9]{2}$/;
const HASH = /^[a-f0-9]{64}$/;
const FOTO = /^[a-f0-9]{64}\.jpg$/;
const TEMPORAL = /^[a-f0-9]{64}\.[a-f0-9-]{36}\.part$/;

export interface Actor {
  id: string;
}

export type FallaJpeg = 'ESTRUCTURA' | 'DIMENSIONES';

export interface Auditoria {
  actor: { id: string; rol: string };
  peticionId: string;
  accion: 'leer-evidencia' | 'subir-evidencia';
  objetivo: string | null;
  resultado: 'aceptado' | 'denegado' | 'fallido';
  codigo?: string;
}

// Mismo registro append-only que el registro común; una denegación 404 no guarda el objetivo.
export function auditar(db: Database.Database, { actor, peticionId, accion, objetivo, resultado, codigo }: Auditoria) {
  db.prepare(`INSERT INTO auditoria_v2 (fecha_utc, actor_id, rol, peticion_id, accion, objetivo, resultado, codigo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(new Date().toISOString(), actor.id, actor.rol, peticionId, accion, objetivo, resultado, codigo ?? null);
}

// JPEG completo (TMP-52 P2-5): marcos válidos hasta el barrido, cuantización, Huffman, SOF con lados dentro
// del límite, datos de imagen tras el barrido y fin de imagen. Un archivo de solo encabezados no pasa.
// No decodifica los píxeles: eso lo hace el teléfono al comprimir con canvas.
export function revisarJpeg(bytes: Uint8Array): FallaJpeg | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return 'ESTRUCTURA';
  let posicion = 2;
  let marco = false;
  let cuantizacion = false;
  let huffman = false;
  while (posicion + 4 <= bytes.length) {
    if (bytes[posicion] !== 0xff) return 'ESTRUCTURA';
    const marca = bytes[posicion + 1]!;
    if (marca === 0xff) { posicion++; continue; }
    if (marca === 0xd9) return 'ESTRUCTURA';
    if (marca === 0x01 || (marca >= 0xd0 && marca <= 0xd7)) { posicion += 2; continue; }
    const largo = (bytes[posicion + 2]! << 8) | bytes[posicion + 3]!;
    if (largo < 2 || posicion + 2 + largo > bytes.length) return 'ESTRUCTURA';
    const esSof = marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc;
    if (esSof) {
      if (largo < 8 || marco) return 'ESTRUCTURA';
      const alto = (bytes[posicion + 5]! << 8) | bytes[posicion + 6]!;
      const ancho = (bytes[posicion + 7]! << 8) | bytes[posicion + 8]!;
      if (alto === 0 || ancho === 0) return 'ESTRUCTURA';
      if (alto > EVIDENCIA_LADO_MAXIMO || ancho > EVIDENCIA_LADO_MAXIMO) return 'DIMENSIONES';
      marco = true;
    }
    if (marca === 0xdb) cuantizacion = true;
    if (marca === 0xc4) huffman = true;
    if (marca === 0xda) {
      if (!marco || !cuantizacion || !huffman) return 'ESTRUCTURA';
      // Tras la cabecera del barrido tiene que haber datos de imagen antes del fin.
      return posicion + 2 + largo < bytes.length - 2 ? null : 'ESTRUCTURA';
    }
    posicion += 2 + largo;
  }
  return 'ESTRUCTURA';
}

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

// Una sola raíz privada para el almacén y el verificador del registro (`registro-v2.ts`): EVIDENCIAS_DIR, sin
// valor por defecto distinto (TMP-52 P2-7). Sin ella, la subida falla de forma explícita y la foto sigue en la cola.
export function directorioEvidencias(): string | null {
  return process.env.EVIDENCIAS_DIR || null;
}

const rutaEvidencia = (raiz: string, hash: string) => join(raiz, hash.slice(0, 2), `${hash}.jpg`);

function esDirectorio(ruta: string) {
  return lstatSync(ruta, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

function prepararDirectorio(ruta: string) {
  mkdirSync(ruta, { recursive: true, mode: 0o700 });
  if (!esDirectorio(ruta)) throw new Error('La ruta del almacén debe ser un directorio real.');
}

function sincronizarDirectorio(directorio: string) {
  const fd = openSync(directorio, 'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function leerArchivoIntegro(raiz: string, hash: string, longitud: number): Buffer | null {
  if (!HASH.test(hash) || !Number.isInteger(longitud) || longitud < 1 || longitud > EVIDENCIA_BYTES_MAXIMOS) return null;
  const ruta = rutaEvidencia(raiz, hash);
  try {
    if (!esDirectorio(raiz) || !esDirectorio(dirname(ruta))) return null;
    // NONBLOCK permite comprobar el tipo por descriptor incluso si alguien dejó una FIFO.
    const fd = openSync(ruta, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.size !== longitud) return null;
      const bytes = Buffer.alloc(longitud);
      return readSync(fd, bytes) === longitud && sha256(bytes) === hash ? bytes : null;
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

export function evidenciaIntegra(hash: string, bytes: number): boolean {
  const raiz = directorioEvidencias();
  return raiz !== null && leerArchivoIntegro(raiz, hash, bytes) !== null;
}

function limpiarAlArrancar(db: Database.Database, raiz: string) {
  prepararDirectorio(raiz);
  const temporales = join(raiz, '.tmp');
  if (lstatSync(temporales, { throwIfNoEntry: false })) {
    if (!esDirectorio(temporales)) throw new Error('La carpeta temporal de evidencias debe ser un directorio real.');
    for (const entrada of readdirSync(temporales, { withFileTypes: true })) {
      if (TEMPORAL.test(entrada.name) && !entrada.isDirectory()) rmSync(join(temporales, entrada.name), { force: true });
    }
  }

  const antesDe = new Date(Date.now() - VIGENCIA_SUBIDA_PENDIENTE_MS).toISOString();
  db.transaction(() => {
    db.prepare(`DELETE FROM subidas_v2 WHERE recibida_en < ? AND NOT EXISTS (
      SELECT 1 FROM evidencias_evento_v2 WHERE sha256 = subidas_v2.sha256
    )`).run(antesDe);
    db.exec(`DELETE FROM blobs_v2
      WHERE NOT EXISTS (SELECT 1 FROM evidencias_evento_v2 WHERE sha256 = blobs_v2.sha256)
        AND NOT EXISTS (SELECT 1 FROM subidas_v2 WHERE sha256 = blobs_v2.sha256)`);
  }).immediate();

  const porPrefijo = db.prepare<[string, string], string>('SELECT sha256 FROM blobs_v2 WHERE sha256 >= ? AND sha256 < ?').pluck();
  let usados = 0;
  for (const prefijo of readdirSync(raiz, { withFileTypes: true })) {
    if (!prefijo.isDirectory() || !PREFIJO.test(prefijo.name)) continue;
    const carpeta = join(raiz, prefijo.name);
    // Las claves solo tienen dígitos hexadecimales, por lo que el rango usa el índice de sha256.
    const vinculadas = new Set(porPrefijo.all(prefijo.name, `${prefijo.name}g`));
    for (const entrada of readdirSync(carpeta, { withFileTypes: true })) {
      if (!FOTO.test(entrada.name) || !entrada.name.startsWith(prefijo.name) || entrada.isDirectory()) continue;
      const ruta = join(carpeta, entrada.name);
      if (!vinculadas.has(entrada.name.slice(0, -4))) rmSync(ruta, { force: true });
      else if (entrada.isFile()) usados += lstatSync(ruta).size;
    }
  }
  return usados;
}

export class CuotaEvidencias extends Error {}

export function abrirAlmacenEvidencias(db: Database.Database) {
  const raiz = directorioEvidencias();
  if (!raiz) return null;
  const cuota = enteroDeEntorno('API_EVIDENCIAS_CUOTA_BYTES', CUOTA_PREDETERMINADA);
  const reserva = enteroDeEntorno('API_EVIDENCIAS_RESERVA_BYTES', RESERVA_PREDETERMINADA);
  let usados = limpiarAlArrancar(db, raiz);
  const guardarBlob = db.prepare('INSERT OR IGNORE INTO blobs_v2 (sha256, bytes, recibido_en) VALUES (?, ?, ?)');
  const guardarSubida = db.prepare('INSERT OR IGNORE INTO subidas_v2 (intervencion_id, sha256, actor_id, recibida_en) VALUES (?, ?, ?, ?)');

  return (intervencionId: string, actor: Actor, hash: string, bytes: Uint8Array): boolean => {
    if (!esDirectorio(raiz)) throw new Error('La raíz del almacén debe ser un directorio real.');
    const destino = rutaEvidencia(raiz, hash);
    if (!leerArchivoIntegro(raiz, hash, bytes.byteLength)) {
      if (usados + bytes.byteLength > cuota) throw new CuotaEvidencias();
      const { bsize, bavail } = statfsSync(raiz);
      if ((bavail - Math.ceil(bytes.byteLength / bsize)) * bsize < reserva) throw new CuotaEvidencias();
      const carpeta = dirname(destino);
      const temporales = join(raiz, '.tmp');
      const temporal = join(temporales, `${hash}.${randomUUID()}.part`);
      let temporalCreado = false;
      try {
        const carpetaNueva = !esDirectorio(carpeta);
        prepararDirectorio(carpeta);
        prepararDirectorio(temporales);
        const anterior = lstatSync(destino, { throwIfNoEntry: false });
        const fd = openSync(temporal, 'wx', 0o600);
        temporalCreado = true;
        try {
          writeFileSync(fd, bytes);
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        renameSync(temporal, destino);
        temporalCreado = false;
        usados += bytes.byteLength - (anterior?.isFile() ? anterior.size : 0);
        sincronizarDirectorio(carpeta);
        if (carpetaNueva) sincronizarDirectorio(raiz);
      } catch (error) {
        const codigo = (error as NodeJS.ErrnoException).code;
        if (codigo === 'ENOSPC' || codigo === 'EDQUOT') throw new CuotaEvidencias();
        throw error;
      } finally {
        if (temporalCreado) rmSync(temporal, { force: true });
      }
    }
    const ahora = new Date().toISOString();
    return db.transaction(() => {
      guardarBlob.run(hash, bytes.byteLength, ahora);
      return guardarSubida.run(intervencionId, hash, actor.id, ahora).changes === 1;
    }).immediate();
  };
}

export function evidenciaVinculada(db: Database.Database, intervencionId: string, hash: string): boolean {
  return db.prepare(`SELECT 1 FROM evidencias_evento_v2 e JOIN eventos_v2 v ON v.seq = e.evento_seq
    WHERE v.intervencion_id = ? AND e.sha256 = ? LIMIT 1`).get(intervencionId, hash) !== undefined;
}

export function leerEvidencia(db: Database.Database, hash: string): Uint8Array | 'DANADA' {
  const fila = db.prepare('SELECT bytes FROM blobs_v2 WHERE sha256 = ?').get(hash) as { bytes: number } | undefined;
  const raiz = directorioEvidencias();
  const archivo = raiz && fila ? leerArchivoIntegro(raiz, hash, fila.bytes) : null;
  return archivo ? new Uint8Array(archivo) : 'DANADA';
}
