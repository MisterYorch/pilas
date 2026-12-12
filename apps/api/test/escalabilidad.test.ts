import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { openDatabase } from '../src/database.js';
import { migrar } from '../src/migraciones/index.js';

afterEach(() => vi.unstubAllEnvs());

it('abre SQLite con WAL, caché acotada y FULL de forma predeterminada', () => {
  vi.stubEnv('SQLITE_SYNCHRONOUS', undefined);
  const directorio = mkdtempSync(join(tmpdir(), 'pilas-escala-'));
  const ruta = join(directorio, 'sintetico.db');
  try {
    const db = openDatabase(ruta);
    try {
      expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
      expect(db.pragma('cache_size', { simple: true })).toBe(-16_384);
      expect(db.pragma('synchronous', { simple: true })).toBe(2);
    } finally {
      db.close();
    }
    vi.stubEnv('SQLITE_SYNCHRONOUS', 'NORMAL');
    const relajada = openDatabase(ruta);
    try {
      expect(relajada.pragma('synchronous', { simple: true })).toBe(1);
    } finally {
      relajada.close();
    }
  } finally {
    rmSync(directorio, { recursive: true });
  }
});

it('busca planes sin hora por fecha declarada en el índice de Mi turno', () => {
  const db = openDatabase(':memory:');
  try {
    migrar(db);
    const plan = db.prepare<[string, string, string], { detail: string }>(`
      EXPLAIN QUERY PLAN
      SELECT estado_json FROM proyecciones_v2
      WHERE (inicio_utc >= ? AND inicio_utc < ?)
        OR (inicio_utc IS NULL AND json_extract(estado_json, '$.planResuelto.entrada.inicio.fecha') = ?)
      ORDER BY inicio_utc IS NULL, inicio_utc, intervencion_id
    `).all('2026-12-09T17:00:00.000Z', '2026-12-10T17:00:00.000Z', '2026-12-09');
    expect(plan.some(({ detail }) => detail.includes('proy_noche_sin_hora_v2') && detail.includes('<expr>=?'))).toBe(true);
  } finally {
    db.close();
  }
});
