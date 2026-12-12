-- Evidencias de Inspección con las columnas de BACKEND.md. Los bytes viven en EVIDENCIAS_DIR/<2 hex>/<sha256>.jpg.
-- Sin claves ajenas hacia identidades_v2, actores_v2 ni eventos_v2: esas tablas llegan después con la serie 070
-- y better-sqlite3 activa foreign_keys; el registro común valida intervención y actor antes de vincular.
CREATE TABLE IF NOT EXISTS blobs_v2 (
  sha256 TEXT PRIMARY KEY NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND 2097152),
  recibido_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subidas_v2 (
  intervencion_id TEXT NOT NULL,
  sha256 TEXT NOT NULL REFERENCES blobs_v2(sha256),
  actor_id TEXT NOT NULL,
  recibida_en TEXT NOT NULL,
  PRIMARY KEY (intervencion_id, sha256, actor_id)
);
CREATE INDEX IF NOT EXISTS subidas_sha_v2 ON subidas_v2(sha256);

CREATE TABLE IF NOT EXISTS evidencias_evento_v2 (
  evento_seq INTEGER NOT NULL,
  sha256 TEXT NOT NULL REFERENCES blobs_v2(sha256),
  PRIMARY KEY (evento_seq, sha256)
);
CREATE INDEX IF NOT EXISTS evidencias_sha_v2 ON evidencias_evento_v2(sha256, evento_seq);
