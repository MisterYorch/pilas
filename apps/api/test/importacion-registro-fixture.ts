import { createRequire } from 'node:module';
import type Database from 'better-sqlite3';
import type { Workbook } from 'exceljs';

export const avisosSinteticos = ['AV-01', 'AV-02', 'AV-03'];

export async function libroSoloAvisos() {
  const LibroExcel = createRequire(import.meta.url)('exceljs/lib/doc/workbook.js') as typeof Workbook;
  const workbook = new LibroExcel();
  workbook.addWorksheet('zonas').addRows([
    ['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z-AVISO', 'Tramo de prueba', 'interestacion', 1],
  ]);
  workbook.addWorksheet('intervenciones').addRows([
    ['numero_aviso', 'empresa', 'tipo', 'fecha_inicio', 'hora_inicio', 'hora_fin', 'zona', 'via', 'descripcion', 'confianza'],
    ...avisosSinteticos.map((aviso, i) => [
      aviso, i < 2 ? 'CAF' : 'Siemens', 'prueba', '2026-12-09', '23:10', '23:50', 'Z-AVISO', '1', `Trabajo ${aviso}`, 'alta',
    ]),
  ]);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

// Adaptador de prueba para la rama aislada. La integración usa la serie 070 de C-SYNC.
export function registroParaPruebas(db: Database.Database) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'meta_v2'").get()) {
    db.exec(`
      CREATE TABLE meta_v2 (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
      INSERT INTO meta_v2 VALUES ('servidorId', 'prueba'), ('revisionPermisos', '1');
      CREATE TABLE actores_v2 (id TEXT PRIMARY KEY, rol TEXT NOT NULL);
      INSERT INTO actores_v2 VALUES ('supervisor', 'supervisor'), ('operador', 'operador');
      CREATE TABLE identidades_v2 (id TEXT PRIMARY KEY, empresa_clave TEXT NOT NULL);
      CREATE TABLE alias_v2 (
        empresa_clave TEXT NOT NULL, tipo TEXT NOT NULL, valor TEXT NOT NULL, intervencion_id TEXT NOT NULL,
        PRIMARY KEY (empresa_clave, tipo, valor)
      );
      CREATE TABLE eventos_v2 (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, intervencion_id TEXT NOT NULL, version INTEGER NOT NULL,
        esquema INTEGER NOT NULL, tipo TEXT NOT NULL, actor_id TEXT NOT NULL, rol TEXT NOT NULL, revision_permisos TEXT NOT NULL,
        sincronizado_en TEXT NOT NULL, huella_solicitud TEXT NOT NULL, datos_json TEXT NOT NULL, avisos_json TEXT NOT NULL, importacion_id TEXT
      );
      CREATE TABLE proyecciones_v2 (
        intervencion_id TEXT PRIMARY KEY, version INTEGER NOT NULL, ultimo_seq INTEGER NOT NULL, catalogo_version INTEGER NOT NULL,
        inicio_utc TEXT, fin_utc TEXT, zona TEXT NOT NULL, sistema_clave TEXT, estado TEXT NOT NULL, estado_json TEXT NOT NULL
      );
      CREATE TABLE auditoria_v2 (
        fecha_utc TEXT NOT NULL, actor_id TEXT, rol TEXT, peticion_id TEXT NOT NULL,
        accion TEXT NOT NULL, objetivo TEXT, resultado TEXT NOT NULL, codigo TEXT
      );
    `);
  }
  const meta = db.prepare('SELECT clave, valor FROM meta_v2').all() as Array<{ clave: string; valor: string }>;
  const claves = Object.fromEntries(meta.map(({ clave, valor }) => [clave, valor]));
  return { 'X-Actor-Id': 'supervisor', 'X-Servidor-Id': claves.servidorId!, 'X-Revision-Permisos': claves.revisionPermisos! };
}
