CREATE TABLE riesgo (
  zona TEXT NOT NULL,
  sistema TEXT NOT NULL,
  factor TEXT NOT NULL CHECK (factor IN ('fallas', 'atraso', 'vueltas')),
  periodo_hasta TEXT NOT NULL,
  valor REAL NOT NULL CHECK (valor >= 0),
  fuente_json TEXT NOT NULL CHECK (json_valid(fuente_json)),
  PRIMARY KEY (zona, sistema, factor, periodo_hasta)
) STRICT;

CREATE TABLE riesgo_emergencia (
  intervencion_id TEXT NOT NULL,
  periodo_hasta TEXT NOT NULL,
  valor INTEGER NOT NULL CHECK (valor IN (0, 1)),
  fuente_json TEXT NOT NULL CHECK (json_valid(fuente_json)),
  PRIMARY KEY (intervencion_id, periodo_hasta)
) STRICT;
