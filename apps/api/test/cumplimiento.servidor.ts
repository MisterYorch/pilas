import { serve } from '@hono/node-server';
import Database from 'better-sqlite3';
import { createApp } from '../src/app.js';
import { eventoSintetico, planSintetico, prepararRegistroSintetico, sesionSintetica } from './cumplimiento.fixture.js';

const db = new Database(':memory:');
const app = createApp(db);
prepararRegistroSintetico(db);
eventoSintetico(db, '0002', 'hallazgo-registrado', {
  hallazgoId: '009', clase: 'no_conformidad', severidad: 'mayor', descripcion: 'No conformidad sintética abierta',
});
eventoSintetico(db, '0006', 'hallazgo-registrado', {
  hallazgoId: '010', clase: 'no_conformidad', severidad: 'menor', descripcion: 'No conformidad de otra empresa',
});
eventoSintetico(db, '0002', 'hallazgo-registrado', {
  hallazgoId: '011', clase: 'observacion', severidad: 'menor', descripcion: 'Observación sintética',
});
if (process.env.ESCENARIO_CUMPLIMIENTO === 'tres-de-cuatro') {
  db.prepare('INSERT INTO identidades_v2 (id, empresa_clave) VALUES (?, ?)').run('0007', 'empresa ficticia');
  eventoSintetico(db, '0007', 'intervencion-planificada', planSintetico('0007', '2026-12-10T04:30:00.000Z', 'Sistema A'));
  eventoSintetico(db, '0006', 'aprobacion-registrada');
  eventoSintetico(db, '0007', 'aprobacion-registrada');
}
const servidor = serve({
  port: Number(process.env.PORT_CUMPLIMIENTO_SINTETICO ?? 0),
  hostname: '127.0.0.1',
  fetch: (peticion) => {
    if (new URL(peticion.url).pathname === '/v2/sesion') return Response.json(sesionSintetica);
    return app.fetch(peticion);
  },
}, ({ port }) => process.send ? process.send(port) : console.log(`API sintética en http://127.0.0.1:${port}`));

process.on('message', (mensaje) => {
  if (mensaje !== 'reabrir') return;
  eventoSintetico(db, '0001', 'hallazgo-registrado', {
    hallazgoId: '008', clase: 'observacion', severidad: 'crítica', descripcion: 'Reapertura posterior sintética',
  });
  process.send?.('reabierta');
});
process.on('disconnect', () => servidor.close(() => db.close()));
