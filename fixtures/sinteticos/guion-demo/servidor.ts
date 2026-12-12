// Proceso local de Playwright. Ejecuta la API y el exportador con el mismo cargador que el servidor de producto.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { prepararEscenario } from './escenario.js';

const escenario = await prepararEscenario();
const dist = new URL('../../../apps/web/dist/', import.meta.url);
const pwa = new Hono()
  .all('/api/*', (c) => escenario.entorno.fetch(new Request(c.req.url.replace('/api/', '/'), c.req.raw)))
  .use('*', serveStatic({ root: fileURLToPath(dist) }))
  .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
const servidor = serve({ fetch: pwa.fetch, hostname: '127.0.0.1', port: 0 });
process.once('disconnect', () => servidor.close(() => escenario.entorno.cerrar()));
await once(servidor, 'listening');

const acciones = {
  eventos: escenario.eventos,
  separarTrabajos: escenario.separarTrabajos,
  prepararHallazgo: escenario.prepararHallazgo,
  responderSupervisor: async () => {
    const ultima = (await escenario.eventos()).at(-1)!;
    return escenario.responder('supervisor', ultima.version, 40);
  },
};
process.on('message', async (accion: keyof typeof acciones) => {
  try {
    process.send?.({ resultado: await acciones[accion]() });
  } catch (error) {
    process.send?.({ error: String(error) });
  }
});
process.send?.({
  origen: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
  id: escenario.id,
  hallazgoId: escenario.hallazgoId,
});
