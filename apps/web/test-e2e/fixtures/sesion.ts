import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { test as base, type Page } from '@playwright/test';
import { createApp } from '../../../api/src/app.js';
import { openDatabase } from '../../../api/src/database.js';
import { leerConfiguracionSesion } from '../../../api/src/rutas/sesion.js';
import { generarCuentasDemo, type actoresDemo } from '../../../api/src/rutas/cuentas-demo.js';

type Credenciales = { usuario: string; contrasena: string };
type Actor = typeof actoresDemo[number];

export const test = base.extend<{ acceso: { origen: string; cuenta: (actor: Actor) => Credenciales } }>({
  acceso: async ({ page }, usar) => {
    const { credenciales, entorno } = generarCuentasDemo();
    const db = openDatabase(':memory:');
    let api;
    try {
      api = createApp(db, { configuracionSesion: leerConfiguracionSesion(entorno), exigirCuentas: true });
    } catch (error) {
      db.close();
      throw error;
    }

    const dist = new URL('../../dist/', import.meta.url);
    const web = new Hono()
      .all('/api/*', (c) => api.fetch(new Request(c.req.url.replace('/api/', '/'), c.req.raw)))
      .use('*', serveStatic({ root: fileURLToPath(dist) }))
      .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
    const servidor = serve({ fetch: web.fetch, hostname: '127.0.0.1', port: 0 });

    try {
      if (!servidor.listening) await once(servidor, 'listening');
      await usar({
        origen: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
        cuenta: (actor) => credenciales.find(({ actorId }) => actorId === actor)!,
      });
    } finally {
      await page.goto('about:blank').catch(() => undefined);
      if ('closeAllConnections' in servidor) servidor.closeAllConnections();
      await new Promise<void>((resolver) => servidor.close(() => resolver()));
      db.close();
    }
  },
});

export async function ingresar(page: Page, { usuario, contrasena }: Credenciales) {
  await page.getByLabel('Usuario', { exact: true }).fill(usuario);
  await page.getByLabel('Contraseña', { exact: true }).fill(contrasena);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
}
