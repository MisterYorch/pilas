CREATE TABLE proyecciones_trabajos_v2 (
  intervencion_id TEXT PRIMARY KEY NOT NULL REFERENCES identidades_v2(id),
  version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
  ultimo_seq INTEGER NOT NULL UNIQUE REFERENCES eventos_v2(seq),
  catalogo_version INTEGER NOT NULL,
  inicio_utc TEXT,
  fin_utc TEXT,
  zona TEXT NOT NULL,
  sistema_clave TEXT,
  estado TEXT NOT NULL CHECK (estado IN
    ('planificada','en_curso','entregada','recibida','verificada','aprobada','cancelada')),
  estado_json TEXT NOT NULL CHECK (json_valid(estado_json))
);

INSERT INTO proyecciones_trabajos_v2 (
  intervencion_id, version, ultimo_seq, catalogo_version, inicio_utc, fin_utc, zona, sistema_clave, estado, estado_json
)
SELECT intervencion_id, version, ultimo_seq, catalogo_version, inicio_utc, fin_utc, zona, sistema_clave, estado, estado_json
FROM proyecciones_v2;

DROP TABLE proyecciones_v2;
ALTER TABLE proyecciones_trabajos_v2 RENAME TO proyecciones_v2;
CREATE INDEX proy_inicio_v2 ON proyecciones_v2(inicio_utc, intervencion_id);
CREATE INDEX proy_zona_inicio_v2 ON proyecciones_v2(zona, inicio_utc);
