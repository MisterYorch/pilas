import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createApp } from '../../api/src/app.js';
import { openDatabase } from '../../api/src/database.js';

// Sirve la PWA con una API real y un catálogo propio para cada recorrido.
export async function abrirEntornoImportacion() {
  const db = openDatabase(':memory:');
  const app = createApp(db);
  const dist = new URL('../dist/', import.meta.url);
  const ensayo = new Hono()
    .route('/api', app)
    .use('*', serveStatic({ root: fileURLToPath(dist) }))
    .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
  const servidor = serve({ fetch: ensayo.fetch, hostname: '127.0.0.1', port: 0 });
  async function cerrar() {
    const cerrado = new Promise<void>((listo) => servidor.close(() => listo()));
    // Un retorno a Trabajos puede dejar el flujo SSE abierto hasta que se cierre la conexión.
    if ('closeAllConnections' in servidor) servidor.closeAllConnections();
    await cerrado;
    db.close();
  }
  try {
    await once(servidor, 'listening');
    const direccion = servidor.address();
    if (!direccion || typeof direccion === 'string') throw new Error('El servidor de ensayo no tiene un puerto local.');
    return { app, origen: `http://127.0.0.1:${direccion.port}`, cerrar };
  } catch (error) {
    await cerrar();
    throw error;
  }
}
