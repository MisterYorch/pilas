-- Reducir solo las identidades cuyo último plan al corte pertenece al rango.
CREATE INDEX eventos_plan_inicio_seq_v2 ON eventos_v2 (
  json_extract(datos_json, '$.planResuelto.inicioUtc'), seq, intervencion_id
) WHERE tipo IN ('intervencion-planificada', 'intervencion-replanificada');

CREATE INDEX eventos_plan_intervencion_seq_v2 ON eventos_v2 (intervencion_id, seq)
WHERE tipo IN ('intervencion-planificada', 'intervencion-replanificada');

CREATE INDEX eventos_cumplimiento_detalle_v2 ON eventos_v2 (intervencion_id, seq)
WHERE tipo IN ('intervencion-cancelada', 'hallazgo-corregido');
