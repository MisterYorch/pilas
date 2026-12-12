CREATE TABLE dispositivos_relevo (
  dispositivo_id TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actores_v2(id),
  rol TEXT NOT NULL,
  empresa_clave TEXT,
  firma_publica TEXT NOT NULL UNIQUE,
  cifrado_publico TEXT NOT NULL UNIQUE,
  PRIMARY KEY (actor_id, dispositivo_id)
);

CREATE TABLE recibos_relevo (
  huella TEXT PRIMARY KEY NOT NULL,
  respuesta_json TEXT NOT NULL
);
