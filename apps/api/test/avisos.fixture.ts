import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import type { EventoPropuestoV2 } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { createApp } from '../src/app.js';
import { registrar, resolverSesion } from '../src/rutas/registro-v2.js';
import { sembrarCatalogoDePrueba, zonaSintetica } from './catalogo-sincronizacion.js';

export function prepararAvisos() {
  const db = new Database(':memory:');
  const app = createApp(db);
  sembrarCatalogoDePrueba(db);

  const sesion = (actor: string) => resolverSesion(db, new Headers({ 'X-Actor-Id': actor }), false);
  const cabeceras = (actor: string) => ({
    'X-Actor-Id': actor, 'X-Servidor-Id': sesion(actor).servidorId, 'X-Revision-Permisos': sesion(actor).revisionPermisos,
  });

  function planificar(referencia: string, empresa = 'Empresa Ficticia', hora = '23:00', fin: string | null = '23:40') {
    const intervencionId = randomUUID();
    const evento = registrar(db, sesion('supervisor'), {
      id: randomUUID(), intervencionId, dispositivoId: randomUUID(), versionBase: 0,
      capturadoEnDispositivo: new Date().toISOString(), tipo: 'intervencion-planificada',
      datos: { plan: {
        numeroOrden: referencia, empresa, zona: zonaSintetica, tipo: 'inspeccion', descripcion: 'Datos inventados para TMP-69',
        via: '1', inicio: { fecha: '2026-12-09', hora },
        ...(fin === null ? {} : { fin: { fecha: '2026-12-09', hora: fin } }),
        requiereCorteTraccion: false, requiereEnergia: false,
      } },
    }).evento;
    return evento;
  }

  function registrarHallazgo(intervencionId: string, severidad: 'crítica' | 'mayor' = 'mayor') {
    const { version } = db.prepare('SELECT version FROM proyecciones_v2 WHERE intervencion_id=?').get(intervencionId) as { version: number };
    const propuesta: EventoPropuestoV2 = {
      id: randomUUID(), intervencionId, dispositivoId: randomUUID(), versionBase: version,
      capturadoEnDispositivo: new Date().toISOString(), tipo: 'hallazgo-registrado',
      datos: { hallazgoId: randomUUID(), clase: 'no_conformidad', severidad, descripcion: 'Hallazgo inventado.' },
    };
    return registrar(db, sesion('supervisor'), propuesta).evento;
  }

  function iniciarTrabajo(intervencionId: string, versionBase = 1) {
    return registrar(db, sesion('mantenedor'), {
      id: randomUUID(), intervencionId, dispositivoId: randomUUID(), versionBase,
      capturadoEnDispositivo: new Date().toISOString(), tipo: 'intervencion-iniciada', datos: {},
    }).evento;
  }

  const leer = (rol: string, desde?: string, actor = rol) => {
    const query = new URLSearchParams({ rol });
    if (desde !== undefined) query.set('desde', desde);
    return app.request('/v2/avisos?' + query, { headers: cabeceras(actor) });
  };
  return { app, db, planificar, registrarHallazgo, iniciarTrabajo, leer, cabeceras };
}
