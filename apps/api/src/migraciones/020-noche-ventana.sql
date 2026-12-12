-- Corte Noche (TMP-34): ventana nocturna configurable. La apertura comercial no se fija en el código.
CREATE TABLE IF NOT EXISTS noche_ventana (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cierre TEXT NOT NULL CHECK (cierre GLOB '[0-2][0-9]:[0-5][0-9]'),
  apertura TEXT NOT NULL CHECK (apertura GLOB '[0-2][0-9]:[0-5][0-9]'),
  nota TEXT NOT NULL
);

INSERT OR IGNORE INTO noche_ventana (id, cierre, apertura, nota)
VALUES (1, '23:00', '05:30', 'Configuración inicial de la demo. Validar con el Metro.');
