CREATE TABLE importaciones_v2 (
  id TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actores_v2(id),
  archivo_sha256 TEXT NOT NULL,
  plantilla_version INTEGER NOT NULL,
  validador_version TEXT NOT NULL,
  revision TEXT NOT NULL,
  contexto_json TEXT NOT NULL CHECK (json_valid(contexto_json)),
  resumen_json TEXT NOT NULL CHECK (json_valid(resumen_json)),
  preparado_en TEXT NOT NULL,
  aplicado_en TEXT,
  recibo_json TEXT CHECK (recibo_json IS NULL OR json_valid(recibo_json)),
  CHECK ((aplicado_en IS NULL) = (recibo_json IS NULL))
);

CREATE TABLE filas_importacion_v2 (
  importacion_id TEXT NOT NULL REFERENCES importaciones_v2(id),
  posicion INTEGER NOT NULL,
  hoja TEXT NOT NULL,
  fila INTEGER NOT NULL CHECK (fila >= 1),
  decision TEXT NOT NULL CHECK (decision IN ('cabecera','valida','invalida','sin_cambio')),
  normalizada_json TEXT CHECK (normalizada_json IS NULL OR json_valid(normalizada_json)),
  avisos_json TEXT NOT NULL CHECK (json_valid(avisos_json)),
  PRIMARY KEY (importacion_id, posicion),
  UNIQUE (importacion_id, hoja, fila)
);

CREATE TABLE catalogos_v2 (
  version INTEGER PRIMARY KEY,
  importacion_id TEXT UNIQUE REFERENCES importaciones_v2(id),
  contenido TEXT NOT NULL CHECK (json_valid(contenido))
);
