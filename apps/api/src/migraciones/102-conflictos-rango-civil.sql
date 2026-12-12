-- La regla resuelve la hora con la ventana vigente. El día civil declarado acota la lectura.
CREATE INDEX proy_conflictos_inicio_civil_v2 ON proyecciones_v2 (
  json_extract(estado_json, '$.planResuelto.entrada.inicio.fecha'),
  json_extract(estado_json, '$.planResuelto.entrada.fin.fecha')
);
CREATE INDEX proy_conflictos_fin_civil_v2 ON proyecciones_v2 (
  json_extract(estado_json, '$.planResuelto.entrada.fin.fecha'),
  json_extract(estado_json, '$.planResuelto.entrada.inicio.fecha')
) WHERE json_extract(estado_json, '$.planResuelto.entrada.fin.fecha') IS NOT NULL;
