import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function defaultDatabasePath(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '../../../datos/app.db');
}

export function openDatabase(databasePath: string): Database.Database {
  if (databasePath !== ':memory:') mkdirSync(dirname(databasePath), { recursive: true });
  const database = new Database(databasePath);
  database.pragma('journal_mode = WAL');
  // Una captura confirmada puede salir de la cola del teléfono tras el ACK.
  // NORMAL se habilita solo cuando perder el último tramo confirmado es aceptable.
  database.pragma(process.env.SQLITE_SYNCHRONOUS === 'NORMAL' ? 'synchronous = NORMAL' : 'synchronous = FULL');
  database.pragma('cache_size = -16384');
  return database;
}
