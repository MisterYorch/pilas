import type Database from 'better-sqlite3';
import type { crearSesiones } from './rutas/sesion.js';
import type { ConfiguracionDemo } from './configuracion-demo.js';
import type { crearLimitesEscritura } from './limites-escritura.js';
import type { abrirAlmacenEvidencias } from './rutas/inspeccion-evidencias.js';

export type EntornoApi = {
  Variables: {
    db: Database.Database;
    sesiones?: ReturnType<typeof crearSesiones>;
    demo: ConfiguracionDemo;
    limitesEscritura: ReturnType<typeof crearLimitesEscritura>;
    guardarEvidencia: ReturnType<typeof abrirAlmacenEvidencias>;
  };
};
