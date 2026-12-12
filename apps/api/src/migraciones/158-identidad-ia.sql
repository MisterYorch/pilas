-- Las claves emitidas en modo simulado conservan NULL. Las cuentas de la demo
-- ligan cada clave al usuario autenticado además del actor, rol y empresa.
ALTER TABLE credenciales_ia ADD COLUMN usuario TEXT;
