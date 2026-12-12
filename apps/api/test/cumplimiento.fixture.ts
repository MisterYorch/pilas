import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

export const cabecerasIndicadores = {
  'X-Actor-Id': 'supervisor',
  'X-Servidor-Id': 'cffff183-40d0-4b20-82b6-0438d18ba615',
  'X-Revision-Permisos': '1',
};
export const periodoSintetico = 'desde=2026-12-09&hasta=2026-12-11';
export const sesionSintetica = {
  servidorId: cabecerasIndicadores['X-Servidor-Id'],
  revisionPermisos: cabecerasIndicadores['X-Revision-Permisos'],
  modo: 'simulado',
  actor: { id: 'supervisor', rol: 'supervisor' },
  actores: [{ id: 'supervisor', rol: 'supervisor' }],
};

export function planSintetico(id: string, inicioUtc: string | null, sistema?: string, empresa = 'Empresa Ficticia') {
  const zona = { codigo: 'Z-SINTETICA', nombre: 'Zona sintética', tipo: 'estacion', ordenLineal: 1 };
  return {
    planResuelto: {
      entrada: {
        numeroOrden: id, empresa, sistema, tipo: 'mantenimiento', descripcion: 'Trabajo sintético',
        zona: zona.codigo, inicio: { fecha: inicioUtc?.slice(0, 10) ?? '2026-12-10' },
      },
      zona, inicioUtc, finUtc: null, supuestos: [],
    },
    checklist: [], versionCatalogo: 0,
  };
}

// Doble SQLite de la costura de lectura de TMP-39, con sucesos exclusivamente sintéticos.
export function prepararRegistroSintetico(db: Database.Database, ultimoSeq?: bigint): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta_v2 (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS actores_v2 (id TEXT PRIMARY KEY, rol TEXT NOT NULL, empresa_clave TEXT);
    CREATE TABLE IF NOT EXISTS identidades_v2 (id TEXT PRIMARY KEY, empresa_clave TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS eventos_v2 (
      seq INTEGER PRIMARY KEY, id TEXT NOT NULL, intervencion_id TEXT NOT NULL, tipo TEXT NOT NULL,
      version INTEGER NOT NULL, esquema INTEGER NOT NULL, actor_id TEXT NOT NULL, rol TEXT NOT NULL,
      revision_permisos TEXT NOT NULL, huella_solicitud TEXT NOT NULL, avisos_json TEXT NOT NULL,
      sincronizado_en TEXT NOT NULL, datos_json TEXT NOT NULL,
      dispositivo_id TEXT, capturado_en TEXT, importacion_id TEXT
    );
    CREATE TABLE IF NOT EXISTS auditoria_v2 (
      id INTEGER PRIMARY KEY, fecha_utc TEXT NOT NULL, actor_id TEXT, rol TEXT,
      peticion_id TEXT NOT NULL, accion TEXT NOT NULL, objetivo TEXT,
      resultado TEXT NOT NULL, codigo TEXT
    );
    INSERT OR IGNORE INTO actores_v2 VALUES ('supervisor', 'supervisor', NULL), ('operador', 'operador', NULL);
    INSERT OR REPLACE INTO meta_v2 VALUES ('servidorId', 'cffff183-40d0-4b20-82b6-0438d18ba615'), ('revisionPermisos', '1');
  `);
  const crearPlan = (id: string, inicioUtc: string | null, sistema?: string, empresa = 'Empresa Ficticia') => {
    db.prepare('INSERT INTO identidades_v2 (id, empresa_clave) VALUES (?, ?)').run(id, empresa.toLowerCase());
    eventoSintetico(db, id, 'intervencion-planificada', planSintetico(id, inicioUtc, sistema, empresa));
  };
  crearPlan('0001', '2026-12-09T05:00:00.000Z', 'Sistema A');
  crearPlan('0002', '2026-12-10T03:00:00.000Z', 'Sistema A');
  crearPlan('0003', '2026-12-10T04:00:00.000Z', 'Sistema A');
  crearPlan('0004', null, 'Sistema A');
  crearPlan('0005', '2026-12-11T05:00:00.000Z', 'Sistema A');
  crearPlan('0006', '2026-12-10T03:00:00.000Z', undefined, 'Compañía Ejemplo');
  eventoSintetico(db, '0001', 'aprobacion-registrada');
  eventoSintetico(db, '0003', 'intervencion-cancelada', { motivo: 'Suspensión sintética' });
  eventoSintetico(db, '0002', 'hallazgo-registrado', {
    hallazgoId: '007', clase: 'no_conformidad', severidad: 'mayor', descripcion: '=1+1', evidencias: ['a'],
  });
  eventoSintetico(db, '0002', 'hallazgo-corregido', { hallazgoId: '007', evidencias: ['a', 'b'] });
  eventoSintetico(db, '0002', 'hallazgo-cerrado', { hallazgoId: '007' }, ultimoSeq);
}

export function eventoSintetico(db: Database.Database, id: string, tipo: string, datos: object = {}, seq?: bigint): void {
  db.prepare(`INSERT INTO eventos_v2 (
      seq, id, intervencion_id, tipo, sincronizado_en, datos_json, version, esquema, actor_id,
      rol, revision_permisos, huella_solicitud, avisos_json
    ) VALUES (?, ?, ?, ?, '2026-12-10T03:00:00.000Z', ?,
      (SELECT COALESCE(MAX(version), 0) + 1 FROM eventos_v2 WHERE intervencion_id = ?),
      2, 'supervisor', 'supervisor', '1', 'sintetico', '[]')`)
    .run(seq ?? null, randomUUID(), id, tipo, JSON.stringify(datos), id);
}
