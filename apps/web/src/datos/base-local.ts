import type { Evento } from '@compufest/dominio';
import { openDB, unwrap, type DBSchema, type IDBPDatabase } from 'idb';
import type { CapturaPendiente, FotoCaptura, ProyeccionLocal } from './contrato-v2.js';

type ClaveDeAlcance = [alcance: string, id: string];

interface BaseLocal extends DBSchema {
  offline: { key: string; value: unknown };
  outboxLegado: {
    key: number;
    value: Evento & { creadoEn: string };
    indexes: { porId: string };
  };
  meta: { key: string; value: string | number };
  proyecciones: { key: ClaveDeAlcance; value: ProyeccionLocal };
  outbox: {
    key: ClaveDeAlcance;
    value: CapturaPendiente;
    indexes: {
      porIntervencion: [alcance: string, intervencionId: string, ordenLocal: number];
      porProximoIntento: [alcance: string, proximoIntento: number];
    };
  };
  blobs: { key: ClaveDeAlcance; value: FotoCaptura };
}

let conexion: Promise<IDBPDatabase<BaseLocal>> | undefined;

export function abrirBaseLocal() {
  conexion ??= openDB<BaseLocal>('ventana-segura', 3, {
    upgrade(db, anterior, _nueva, transaccion) {
      if (anterior < 1) db.createObjectStore('offline');
      if (anterior < 2) {
        const cola = db.createObjectStore('outboxLegado', { autoIncrement: true });
        cola.createIndex('porId', 'id', { unique: true });
      } else if (anterior === 2) {
        // La candidata anterior ya publicó IndexedDB v2 con su cola del API legado.
        unwrap(transaccion.objectStore('outbox')).name = 'outboxLegado';
      }
      if (anterior < 3) {
        db.createObjectStore('meta');
        db.createObjectStore('proyecciones');
        db.createObjectStore('blobs');
        const cola = db.createObjectStore('outbox', { keyPath: ['alcance', 'propuesta.id'] });
        cola.createIndex('porIntervencion', ['alcance', 'propuesta.intervencionId', 'ordenLocal']);
        cola.createIndex('porProximoIntento', ['alcance', 'proximoIntento']);
      }
    },
    blocking(_anterior, _nueva, evento) {
      // Cerrar esta conexión permite que otra pestaña aplique una versión superior.
      (evento.target as IDBDatabase).close();
      conexion = undefined;
    },
    terminated() { conexion = undefined; },
  }).catch((error: unknown) => {
    conexion = undefined;
    throw error;
  });
  return conexion;
}
