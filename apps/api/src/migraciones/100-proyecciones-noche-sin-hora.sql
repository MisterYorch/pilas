-- Mi turno: el índice UTC cubre los horarios conocidos. Cuando la hora
-- no consta, se consulta únicamente la fecha civil declarada de la noche.
-- Sustituye al índice homónimo de 096 (TIEMPO-REAL); ambas piezas lo crearon en paralelo.
DROP INDEX IF EXISTS proy_noche_sin_hora_v2;
CREATE INDEX proy_noche_sin_hora_v2 ON proyecciones_v2 (
  inicio_utc,
  json_extract(estado_json, '$.planResuelto.entrada.inicio.fecha'),
  intervencion_id
) WHERE inicio_utc IS NULL;
