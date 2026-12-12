CREATE TABLE entrega_eventos_sinteticos (
  secuencia INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  evento TEXT NOT NULL CHECK (json_valid(evento)),
  huella TEXT
);

CREATE TRIGGER entrega_eventos_sinteticos_solo_anexos_actualizar
BEFORE UPDATE ON entrega_eventos_sinteticos
BEGIN SELECT RAISE(ABORT, 'registro de entrega solo admite anexos'); END;

CREATE TRIGGER entrega_eventos_sinteticos_solo_anexos_borrar
BEFORE DELETE ON entrega_eventos_sinteticos
BEGIN SELECT RAISE(ABORT, 'registro de entrega solo admite anexos'); END;
