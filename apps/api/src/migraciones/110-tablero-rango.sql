CREATE INDEX proy_tablero_fin_v2
ON proyecciones_v2 (fin_utc, inicio_utc)
WHERE fin_utc IS NOT NULL;

-- Importar puede imputar inicio_utc aunque la hora del plan no conste.
CREATE INDEX proy_tablero_fecha_sin_hora_v2
ON proyecciones_v2 (json_extract(estado_json, '$.planResuelto.entrada.inicio.fecha'))
WHERE inicio_utc IS NULL OR json_type(estado_json, '$.planResuelto.entrada.inicio.hora') IS NOT 'text';
