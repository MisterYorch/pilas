import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { migrar } from '../src/migraciones/index.js';
import { leerCorpusBusqueda } from '../src/rutas/busqueda/documentos.js';

const codigoDe = (version: number) => `FIC-ACT-V${version}`;
const cabeceras = new Headers({ 'X-Actor-Id': 'supervisor' });

function sembrarPlanes(db: Database.Database, versiones: number, cantidadPlanes: number) {
  const empresa = 'Taller ficticio';
  const guardarCatalogo = db.prepare('INSERT INTO catalogos_v2 (version, contenido) VALUES (?, ?)');
  const guardarIdentidad = db.prepare('INSERT INTO identidades_v2 (id, empresa_clave) VALUES (?, ?)');
  const guardarEvento = db.prepare(`
    INSERT INTO eventos_v2 (id, intervencion_id, version, esquema, tipo, actor_id, rol,
      revision_permisos, sincronizado_en, huella_solicitud, datos_json, avisos_json)
    VALUES (?, ?, 1, 2, 'intervencion-planificada', 'supervisor', 'supervisor',
      '1', '2030-01-01T00:00:00Z', 'prueba', '{}', '[]')
  `);
  const guardarProyeccion = db.prepare(`
    INSERT INTO proyecciones_v2 (intervencion_id, version, ultimo_seq, catalogo_version, zona, estado, estado_json)
    VALUES (?, 1, ?, ?, 'FIC-ZONA', 'planificada', ?)
  `);
  const checklist = Array.from({ length: 800 }, (_, i) => ({
    empresa, codigoActividad: `FIC-${i % 200}`, orden: Math.floor(i / 200) + 1,
    item: `Comprobar el componente ficticio número ${i}`, tipoRespuesta: 'si_no', critico: false,
  }));
  db.transaction(() => {
    for (let version = 1; version <= versiones + 1; version++) {
      const actividades = Array.from({ length: 200 }, (_, i) => ({
        codigo: `FIC-${i}`, empresa, sistema: 'Banco ficticio', descripcion: `Ensayo ficticio ${i}`,
      }));
      actividades.push({ codigo: codigoDe(version), empresa, sistema: 'Banco ficticio', descripcion: 'Ensayo versionado' });
      guardarCatalogo.run(version, JSON.stringify({ actividades, checklist }));
    }
    for (let i = 0; i < cantidadPlanes; i++) {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      const version = i % versiones + 1;
      const entrada = { empresa, descripcion: `Plan ficticio ${i}`, codigoActividad: codigoDe(version) };
      guardarIdentidad.run(id, empresa.toLowerCase());
      const { lastInsertRowid } = guardarEvento.run(`evento-${i}`, id);
      guardarProyeccion.run(id, lastInsertRowid, version, JSON.stringify({ planResuelto: { entrada } }));
    }
  })();
}

it.each([
  { versiones: 3, cantidadPlanes: 12_000 },
  { versiones: 12, cantidadPlanes: 1_200 },
])('TMP-91 · lee $cantidadPlanes planes con $versiones versiones históricas alternas', ({ versiones, cantidadPlanes }) => {
  const lecturasHistoricas: number[] = [];
  const db = new Database(':memory:', { verbose: (sql) => {
    if (typeof sql !== 'string') return;
    const consulta = /\bFROM catalogos_v2\s+WHERE version = (\d+)\b/u.exec(sql);
    if (consulta) lecturasHistoricas.push(Number(consulta[1]));
  } });
  try {
    migrar(db);
    const versionesHistoricas = Array.from({ length: versiones }, (_, i) => i + 1);
    sembrarPlanes(db, versiones, cantidadPlanes);

    const inicio = performance.now();
    const corpus = leerCorpusBusqueda(db, cabeceras);
    const duracion = performance.now() - inicio;

    const planes = corpus.documentos.filter(({ tipo }) => tipo === 'intervencion');
    expect(corpus.registroParcial).toBe(false);
    expect(planes).toHaveLength(cantidadPlanes);
    expect(planes.every(({ referencia }, i) => referencia === codigoDe(i % versiones + 1))).toBe(true);
    expect(lecturasHistoricas).toHaveLength(versiones);
    expect(lecturasHistoricas.sort((a, b) => a - b)).toEqual(versionesHistoricas);
    expect(duracion).toBeLessThan(3_000);
  } finally {
    db.close();
  }
}, 30_000);

it('TMP-91 · marca la ventana parcial cuando se agota el presupuesto de catálogos históricos', () => {
  const db = new Database(':memory:');
  try {
    migrar(db);
    sembrarPlanes(db, 2, 4);
    // Cada edición cabe por sí sola. Juntas superan el presupuesto de 64 MiB.
    db.prepare(`UPDATE catalogos_v2 SET contenido = contenido || printf('%.*c', ?, ' ') WHERE version IN (1, 2)`)
      .run(33 * 1024 * 1024);

    const corpus = leerCorpusBusqueda(db, cabeceras);
    const planes = corpus.documentos.filter(({ tipo }) => tipo === 'intervencion');
    expect(corpus.registroParcial).toBe(true);
    expect(corpus.parcial).toBe(true);
    expect(planes.map(({ referencia }) => referencia)).toEqual(['', codigoDe(2), '', codigoDe(2)]);
  } finally {
    db.close();
  }
});
