import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { esFecha, sumarDias } from '@compufest/dominio';
import { claveCatalogo } from '@compufest/dominio/importacion';

export function leerConfiguracionDemo(entorno: NodeJS.ProcessEnv) {
  const empresaConfigurada = entorno.PILAS_EMPRESA_MANTENEDOR?.trim().normalize('NFC');
  const nombre = empresaConfigurada || 'Empresa Ficticia';
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(nombre)) {
    throw new Error('PILAS_EMPRESA_MANTENEDOR debe contener un nombre en una sola línea.');
  }
  const nocheDemo = entorno.PILAS_NOCHE_DEMO?.trim() || undefined;
  if (nocheDemo !== undefined && (!esFecha(nocheDemo) || !esFecha(sumarDias(nocheDemo, 2)))) {
    throw new Error('PILAS_NOCHE_DEMO debe ser una fecha civil AAAA-MM-DD válida con dos días posteriores representables.');
  }
  return { empresaMantenedor: { nombre, clave: claveCatalogo(nombre), configurada: Boolean(empresaConfigurada) }, nocheDemo };
}

export type ConfiguracionDemo = ReturnType<typeof leerConfiguracionDemo>;

export function configurarMantenedor(db: Database.Database, empresa: string) {
  db.transaction(() => {
    const cambio = db.prepare(`
      UPDATE actores_v2 SET empresa_clave = ?
      WHERE id = 'mantenedor' AND rol = 'mantenedor' AND empresa_clave <> ?
    `).run(empresa, empresa);
    // Las colas y los cursores del alcance anterior deben quedar aislados incluso al volver a la empresa inicial.
    if (cambio.changes) db.prepare("UPDATE meta_v2 SET valor = ? WHERE clave = 'revisionPermisos'").run(randomUUID());
  }).immediate();
}
