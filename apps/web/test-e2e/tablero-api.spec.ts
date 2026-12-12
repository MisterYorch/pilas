import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { expect, test } from '@playwright/test';
import { Hono } from 'hono';
import {
  AckV2Schema, SesionV2Schema,
} from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { RespuestaActividadSchema, RespuestaTableroSchema } from '../../../packages/dominio/src/tablero/index.js';
import type { EntornoApi } from '../../api/src/entorno.js';
import { tablero } from '../../api/src/rutas/tablero.js';
import { createApp } from '../../api/src/app.js';
import { elegirRol } from './fixtures/rol.js';
import { iniciarServidorVite } from './fixtures/servidor-vite.js';
import { entornoEntrega } from '../../api/test/entrega-fixture.js';

test('el tablero y la actividad reflejan un comentario sincronizado por HTTP', async ({ request }) => {
  const entorno = entornoEntrega();
  // El montaje del adaptador en la aplicación lo realiza la titular al integrar.
  const api = new Hono<EntornoApi>()
    .use('*', (c, next) => { c.set('db', entorno.db); return next(); })
    .route('/', tablero)
    .all('*', (c) => entorno.fetch(c.req.raw));
  const servidor = serve({ fetch: api.fetch, hostname: '127.0.0.1', port: 0 });
  try {
    if (!servidor.listening) await new Promise<void>((resolver) => servidor.once('listening', resolver));
    const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
    const sesion = async (actor: string) => {
      const respuesta = await request.get(`${base}/v2/sesion`, { headers: { 'X-Actor-Id': actor } });
      expect(respuesta.status()).toBe(200);
      const sesion = SesionV2Schema.parse(await respuesta.json());
      return { 'X-Actor-Id': actor, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos };
    };
    const id = entorno.id;
    const supervisor = await sesion('supervisor');
    const alta = await request.post(`${base}/v2/eventos`, {
      headers: supervisor,
      data: entorno.propuesta(0, { tipo: 'intervencion-planificada', datos: { plan: entorno.plan } }),
    });
    expect(alta.status()).toBe(201);
    const { evento } = AckV2Schema.parse(await alta.json());

    const mantenedor = await sesion('mantenedor');
    const idComentario = randomUUID();
    const texto = 'Comentario sintético de la cuadrilla.';
    const captura = {
      id: idComentario, dispositivoId: evento.dispositivoId, capturadoEnDispositivo: evento.capturadoEnDispositivo,
      versionBase: evento.version, tipo: 'comentario-agregado', payload: { intervencionId: id, texto },
    };
    expect((await request.post(`${base}/v2/eventos`, { headers: mantenedor, data: captura })).status()).toBe(201);
    const repetido = await request.post(`${base}/v2/eventos`, { headers: mantenedor, data: captura });
    expect(repetido.status()).toBe(200);
    expect(AckV2Schema.parse(await repetido.json()).duplicado).toBe(true);

    const respuesta = await request.get(`${base}/v2/tablero?desde=2026-12-09&hasta=2026-12-10`, { headers: supervisor });
    expect(respuesta.status()).toBe(200);
    expect(RespuestaTableroSchema.parse(await respuesta.json()).trabajos).toMatchObject([
      { id, estado: 'planificada', version: 1, comentarios: 1 },
    ]);
    const actividad = await request.get(`${base}/v2/intervenciones/${id}/actividad`, { headers: supervisor });
    expect(actividad.status()).toBe(200);
    expect(RespuestaActividadSchema.parse(await actividad.json()).eventos).toMatchObject([
      { tipo: 'intervencion-planificada' }, { id: idComentario, texto, actor: { rol: 'mantenedor' } },
    ]);
  } finally {
    await new Promise<void>((resolver) => servidor.close(() => resolver()));
    entorno.cerrar();
  }
});

test('dos sesiones actualizan Lista, Tablero y ficha por flujo y conservan la fila enfocada', async ({ browser }) => {
  const entorno = entornoEntrega();
  const app = createApp(entorno.db);
  const servidor = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
  const lectura = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const escritura = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  let web: Awaited<ReturnType<typeof iniciarServidorVite>> | undefined;
  try {
    const { id, confirmar, propuesta, plan } = entorno;
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan } }));
    if (!servidor.listening) await new Promise<void>((resolver) => servidor.once('listening', resolver));
    web = await iniciarServidorVite([{
      name: 'api-trabajos-en-vivo',
      config: () => ({ server: { proxy: {
        '/api': { target: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`, rewrite: (ruta) => ruta.slice(4) },
      } } }),
    }]);
    const rango = 'desde=2026-12-09&hasta=2026-12-10&seccion=todos&props=referencia,comentarios';
    const [lista, tablero, ficha, operador] = await Promise.all([
      lectura.newPage(), lectura.newPage(), lectura.newPage(), escritura.newPage(),
    ]);
    await Promise.all([
      lista.goto(`${web.origen}/trabajos?vista=lista&${rango}`),
      tablero.goto(`${web.origen}/trabajos?vista=tablero&${rango}`),
      ficha.goto(`${web.origen}/trabajo/${id}?${rango}`),
      operador.goto(`${web.origen}/trabajo/${id}?${rango}`),
    ]);
    const fila = lista.getByRole('link', { name: /IOT-DEMO-07/ });
    await expect(fila).toBeVisible();
    await expect(tablero.getByRole('link', { name: /IOT-DEMO-07/ })).toBeVisible();
    await expect(ficha.getByText('Planificó la intervención.')).toBeVisible();
    await elegirRol(operador, 'Operador');
    const campo = operador.getByRole('textbox', { name: 'Comentario como operador' });
    await campo.fill('Comentario sintético entre sesiones.');
    await lista.bringToFront();
    await fila.focus();
    const filaOriginal = await fila.elementHandle();
    const confirmacion = operador.waitForResponse((r) => r.status() === 201 && r.url().endsWith('/api/v2/eventos'));
    await operador.getByRole('button', { name: 'Comentar', exact: true }).click();
    await confirmacion;

    await expect(fila.getByText('1 coment.')).toBeVisible();
    await expect(fila).toBeFocused();
    expect(await filaOriginal?.evaluate((elemento) => elemento.isConnected)).toBe(true);
    await expect(tablero.getByRole('link', { name: /IOT-DEMO-07/ }).getByText('1 coment.')).toBeVisible();
    await expect(ficha.getByText('Comentario sintético entre sesiones.')).toBeVisible();
  } finally {
    await Promise.all([lectura.close(), escritura.close()]);
    await web?.cerrar();
    await new Promise<void>((resolver) => servidor.close(() => resolver()));
    entorno.cerrar();
  }
});
