import type Database from 'better-sqlite3';
import { readdirSync, readFileSync } from 'node:fs';

const directorio = new URL('./', import.meta.url);

export function migrar(db: Database.Database): void {
  const archivos = readdirSync(directorio).filter((archivo) => /^\d{3}-[\w-]+\.sql$/.test(archivo)).sort();

  db.transaction(() => {
    db.exec('CREATE TABLE IF NOT EXISTS migraciones (archivo TEXT PRIMARY KEY NOT NULL)');
    const aplicada = db.prepare('SELECT 1 FROM migraciones WHERE archivo = ?');
    const registrar = db.prepare('INSERT INTO migraciones (archivo) VALUES (?)');
    for (const archivo of archivos) {
      if (aplicada.get(archivo)) continue;
      db.exec(readFileSync(new URL(archivo, directorio), 'utf8'));
      registrar.run(archivo);
    }
  }).immediate();
}
