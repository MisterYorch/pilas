CREATE TABLE meta_v2 (clave TEXT PRIMARY KEY NOT NULL, valor TEXT NOT NULL);

-- ID v4 por instalación de SQLite, persistente hasta que se cree otra base.
INSERT INTO meta_v2 (clave, valor) VALUES
 ('servidorId', lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' ||
  substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (random() & 3), 1) ||
  substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
 ('revisionPermisos', '1');

CREATE TABLE actores_v2 (
  id TEXT PRIMARY KEY NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('mantenedor','operador','supervisor')),
  empresa_clave TEXT,
  CHECK ((rol = 'mantenedor' AND empresa_clave IS NOT NULL) OR
         (rol <> 'mantenedor' AND empresa_clave IS NULL))
);

INSERT INTO actores_v2 (id, rol, empresa_clave) VALUES
 ('supervisor', 'supervisor', NULL),
 ('supervisor-revisor', 'supervisor', NULL),
 ('operador', 'operador', NULL),
 ('mantenedor', 'mantenedor', 'empresa ficticia');

CREATE TABLE identidades_v2 (
  id TEXT PRIMARY KEY NOT NULL,
  empresa_clave TEXT NOT NULL,
  UNIQUE (empresa_clave, id)
);
CREATE TABLE alias_v2 (
  empresa_clave TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('orden','iot')),
  valor TEXT NOT NULL,
  intervencion_id TEXT NOT NULL,
  PRIMARY KEY (empresa_clave, tipo, valor),
  FOREIGN KEY (empresa_clave, intervencion_id) REFERENCES identidades_v2(empresa_clave, id)
);
CREATE INDEX alias_intervencion_v2 ON alias_v2(intervencion_id);
CREATE INDEX identidades_empresa_v2 ON identidades_v2(empresa_clave, id);

CREATE TABLE eventos_v2 (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  intervencion_id TEXT NOT NULL REFERENCES identidades_v2(id),
  version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
  esquema INTEGER NOT NULL CHECK (esquema >= 2),
  tipo TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actores_v2(id),
  rol TEXT NOT NULL CHECK (rol IN ('mantenedor','operador','supervisor')),
  revision_permisos TEXT NOT NULL,
  dispositivo_id TEXT,
  capturado_en TEXT,
  sincronizado_en TEXT NOT NULL,
  huella_solicitud TEXT NOT NULL,
  datos_json TEXT NOT NULL CHECK (json_valid(datos_json)),
  avisos_json TEXT NOT NULL CHECK (json_valid(avisos_json)),
  importacion_id TEXT,
  UNIQUE (intervencion_id, version)
);
CREATE TABLE proyecciones_v2 (
  intervencion_id TEXT PRIMARY KEY NOT NULL REFERENCES identidades_v2(id),
  version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
  ultimo_seq INTEGER NOT NULL UNIQUE REFERENCES eventos_v2(seq),
  catalogo_version INTEGER NOT NULL,
  inicio_utc TEXT,
  fin_utc TEXT,
  zona TEXT NOT NULL,
  sistema_clave TEXT,
  estado TEXT NOT NULL CHECK (estado IN
    ('planificada','entregada','recibida','verificada','aprobada','cancelada')),
  estado_json TEXT NOT NULL CHECK (json_valid(estado_json))
);
CREATE INDEX proy_inicio_v2 ON proyecciones_v2(inicio_utc, intervencion_id);
CREATE INDEX proy_zona_inicio_v2 ON proyecciones_v2(zona, inicio_utc);

CREATE TABLE auditoria_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha_utc TEXT NOT NULL,
  actor_id TEXT REFERENCES actores_v2(id),
  rol TEXT,
  peticion_id TEXT NOT NULL,
  accion TEXT NOT NULL,
  objetivo TEXT,
  resultado TEXT NOT NULL CHECK (resultado IN ('aceptado','denegado','fallido')),
  codigo TEXT,
  evento_seq INTEGER UNIQUE REFERENCES eventos_v2(seq)
);
CREATE INDEX auditoria_actor_fecha_v2 ON auditoria_v2(actor_id, fecha_utc, id);

CREATE TRIGGER eventos_v2_no_update BEFORE UPDATE ON eventos_v2
BEGIN SELECT RAISE(ABORT, 'eventos append-only'); END;
CREATE TRIGGER eventos_v2_no_delete BEFORE DELETE ON eventos_v2
BEGIN SELECT RAISE(ABORT, 'eventos append-only'); END;
CREATE TRIGGER auditoria_v2_no_update BEFORE UPDATE ON auditoria_v2
BEGIN SELECT RAISE(ABORT, 'auditoria append-only'); END;
CREATE TRIGGER auditoria_v2_no_delete BEFORE DELETE ON auditoria_v2
BEGIN SELECT RAISE(ABORT, 'auditoria append-only'); END;
