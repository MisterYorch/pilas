CREATE TABLE alias_aviso_v2 (
  empresa_clave TEXT NOT NULL,
  valor TEXT NOT NULL,
  intervencion_id TEXT NOT NULL,
  PRIMARY KEY (empresa_clave, valor),
  FOREIGN KEY (empresa_clave, intervencion_id) REFERENCES identidades_v2(empresa_clave, id)
);

ALTER TABLE importaciones_v2 ADD COLUMN pdf_json TEXT CHECK (pdf_json IS NULL OR json_valid(pdf_json));
ALTER TABLE filas_importacion_v2 ADD COLUMN detalle_json TEXT CHECK (detalle_json IS NULL OR json_valid(detalle_json));
