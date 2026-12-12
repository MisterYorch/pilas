import type Database from 'better-sqlite3';
import fixture from '../../../fixtures/sinteticos/intervenciones.json' with { type: 'json' };

export const zonaSintetica = fixture.eventos[0]!.payload.zona.codigo;

export function crearTablaCatalogosDePrueba(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS catalogos_v2 (
    version INTEGER PRIMARY KEY, importacion_id TEXT UNIQUE,
    contenido TEXT NOT NULL CHECK (json_valid(contenido))
  )`);
}

export function sembrarCatalogoDePrueba(db: Database.Database) {
  crearTablaCatalogosDePrueba(db);
  db.prepare('INSERT INTO catalogos_v2 (version, contenido) VALUES (?, ?)').run(1, JSON.stringify({
    zonas: [fixture.eventos[0]!.payload.zona], checklist: [],
  }));
}
