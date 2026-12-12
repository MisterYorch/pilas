CREATE TABLE credenciales_ia (
  id TEXT PRIMARY KEY NOT NULL,
  huella TEXT NOT NULL UNIQUE,
  actor_id TEXT NOT NULL REFERENCES actores_v2(id),
  rol TEXT NOT NULL,
  empresa TEXT,
  revision TEXT NOT NULL,
  nombre TEXT NOT NULL,
  propuestas INTEGER NOT NULL CHECK (propuestas IN (0,1)),
  creada_en TEXT NOT NULL,
  revocada_en TEXT,
  minuto INTEGER NOT NULL DEFAULT 0,
  llamadas INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE INDEX credenciales_ia_activas ON credenciales_ia(actor_id, revision) WHERE revocada_en IS NULL;

ALTER TABLE auditoria_v2 ADD COLUMN actor_mostrado TEXT;
ALTER TABLE auditoria_v2 ADD COLUMN parametros_resumen TEXT;
ALTER TABLE auditoria_v2 ADD COLUMN credencial_ia_id TEXT REFERENCES credenciales_ia(id);
CREATE INDEX auditoria_ia_reciente ON auditoria_v2(actor_id, id DESC) WHERE credencial_ia_id IS NOT NULL;

CREATE TABLE sugerencias_ia (
  id TEXT PRIMARY KEY NOT NULL,
  auditoria_id INTEGER NOT NULL UNIQUE REFERENCES auditoria_v2(id),
  credencial_id TEXT NOT NULL REFERENCES credenciales_ia(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('prioridad','nota')),
  trabajo_id TEXT NOT NULL REFERENCES identidades_v2(id),
  otros_ids TEXT NOT NULL CHECK (json_valid(otros_ids)),
  texto TEXT NOT NULL,
  choque_json TEXT CHECK (choque_json IS NULL OR json_valid(choque_json)),
  creada_en TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','aceptada','descartada')),
  revisada_por TEXT REFERENCES actores_v2(id),
  revisada_en TEXT
) STRICT;

CREATE INDEX sugerencias_ia_estado ON sugerencias_ia(estado, creada_en DESC);
