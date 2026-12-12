CREATE TABLE antecedentes_busqueda (
  tipo TEXT NOT NULL CHECK (tipo IN ('falla', 'incidente')),
  id TEXT NOT NULL CHECK (length(trim(id)) BETWEEN 1 AND 200),
  titulo TEXT NOT NULL CHECK (length(trim(titulo)) BETWEEN 1 AND 500),
  descripcion TEXT,
  referencia TEXT,
  empresa_clave TEXT CHECK (empresa_clave IS NULL OR length(trim(empresa_clave)) > 0),
  PRIMARY KEY (tipo, id)
);
CREATE INDEX antecedentes_busqueda_empresa ON antecedentes_busqueda(empresa_clave);
