CREATE INDEX proy_noche_sin_hora_v2
ON proyecciones_v2 (json_extract(estado_json, '$.planResuelto.entrada.inicio.fecha'), intervencion_id)
WHERE inicio_utc IS NULL;
