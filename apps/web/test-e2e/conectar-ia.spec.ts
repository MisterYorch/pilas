import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { expect, test } from '@playwright/test';
import { entornoEntrega } from '../../api/test/entrega-fixture.js';
import { createApp } from '../../api/src/app.js';
import { SesionV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';

const periodo = { desde: '2026-12-10', hasta: '2026-12-11' };
const rutaTablero = `/trabajos?vista=tablero&seccion=todos&${new URLSearchParams(periodo)}`;
const motivo = 'Revisar primero el trabajo sintético con mayor riesgo en el plan.';
const titulo = 'Datos inventados · Revisión de bombas para la prueba de IA';

const usuario = 'supervisora-ia';
const prueba = test.extend<{ escenario: { origen: string; id: string; otro: string; contrasena: string } }>({
  escenario: async ({ context }, usar) => {
    const entorno = entornoEntrega();
    const otro = randomUUID();
    const { id, plan, confirmar, propuesta } = entorno;
    const contrasena = randomBytes(18).toString('base64url');
    const sal = randomBytes(16).toString('hex');
    const api = createApp(entorno.db, { configuracionSesion: {
      clave: randomBytes(32),
      cuentas: [{ usuario, actorId: 'supervisor', sal, hash: scryptSync(contrasena, sal, 64).toString('hex'), versionScrypt: 1 }],
    } });
    const dist = new URL('../dist/', import.meta.url);
    // La base de esta prueba no comparte sus trabajos con los demás casos de Playwright.
    const estaticos = new Hono()
      .use('*', serveStatic({ root: fileURLToPath(dist) }))
      .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
    const servidor = serve({ hostname: '127.0.0.1', port: 0, fetch: (solicitud) => {
      const url = new URL(solicitud.url);
      if (!url.pathname.startsWith('/api/')) return estaticos.fetch(solicitud);
      url.pathname = url.pathname.slice(4);
      return api.fetch(new Request(url, solicitud));
    } });
    try {
      if (!servidor.listening) await once(servidor, 'listening');
      const direccion = servidor.address();
      if (!direccion || typeof direccion === 'string') throw new Error('Falta el puerto de la prueba.');
      for (const [posicion, intervencionId] of [id, otro].entries()) {
        await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan: {
          ...plan, numeroIot: `IOT-S-IA-${posicion}`,
          descripcion: posicion === 0 ? titulo : 'Datos inventados · Segunda bomba de prueba',
          empresa: posicion === 0 ? plan.empresa : 'Otra empresa ficticia',
          sistema: 'Bombeo sintético', categoriaRiesgo: posicion === 0 ? 'alta' : 'baja',
          inicio: { fecha: periodo.desde, hora: '23:15' }, fin: { fecha: periodo.desde, hora: '23:45' },
        } } }, intervencionId));
      }
      await usar({ origen: `http://127.0.0.1:${direccion.port}`, id, otro, contrasena });
    } finally {
      await context.close();
      await new Promise<void>((resolver) => servidor.close(() => resolver()));
      entorno.cerrar();
    }
  },
});

prueba.use({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' });

prueba('La API crea una clave, muestra llamadas en vivo y acepta una prioridad', async ({ page, request, context, escenario }) => {
  const { origen, contrasena, id, otro } = escenario;
  await page.goto(origen + rutaTablero);
  await page.getByRole('textbox', { name: 'Usuario' }).fill(usuario);
  await page.getByLabel('Contraseña', { exact: true }).fill(contrasena);
  await page.getByRole('button', { name: 'Entrar', exact: true }).press('Enter');
  await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible();
  const sesion = SesionV2Schema.parse(await (await context.request.get(origen + '/api/v2/sesion')).json());
  expect(sesion.cuenta?.usuario).toBe(usuario);
  const headers = {
    'X-Actor-Id': sesion.actor.id, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos,
  };
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('button', { name: 'Más', exact: true }).press('Enter');
  await page.getByRole('dialog', { name: 'Más destinos' }).getByRole('link', { name: 'API', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'API', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Dirección del servidor' })).toHaveValue(`${origen}/api/mcp`);
  await expect(page.getByText(`Los agentes entran por MCP con su clave. Contrato OpenAPI: ${origen}/api/v2/ia/openapi.json`, { exact: true })).toBeVisible();
  const permiso = page.getByRole('checkbox', { name: 'Permitir que el asistente envíe sugerencias' });
  await expect(permiso).not.toBeChecked();
  await page.getByRole('textbox', { name: 'Nombre de la clave' }).fill('Ensayo sintético');
  await permiso.press('Space');
  await expect(permiso).toBeChecked();
  await page.getByRole('button', { name: 'Crear clave' }).press('Enter');
  const campo = page.getByRole('textbox', { name: 'Clave del asistente' });
  await expect(campo).toHaveValue(/^pilas_/);
  const token = await campo.inputValue();
  await page.getByRole('button', { name: 'Ocultar clave' }).click();

  async function llamar(name: string, args: object) {
    const respuesta = await request.post(origen + '/api/mcp', {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream' },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    });
    expect(respuesta.status()).toBe(200);
    const { result } = await respuesta.json();
    expect(result.isError, JSON.stringify(result)).toBeUndefined();
    return result.structuredContent;
  }

  const choques = await llamar('listar_choques', periodo) as { resultados: { intervencionIds: string[]; choque: object; decision: string }[] };
  const choque = choques.resultados.find(({ intervencionIds, decision }) =>
    decision === 'conflicto' && intervencionIds.includes(id) && intervencionIds.includes(otro));
  expect(choque).toBeDefined();
  await llamar('proponer_prioridad', { choque: choque!.choque, trabajoPrimero: id, motivo });
  await expect(page.getByRole('region', { name: 'Últimas llamadas' }).getByText('Sugerir una prioridad')).toBeVisible();
  const pendientes = page.getByRole('region', { name: 'Sugerencias pendientes' });
  await expect(pendientes.getByText(motivo)).toBeVisible();
  await expect(pendientes.getByText(`IA de ${usuario}`)).toBeVisible();

  const tablero = await context.newPage();
  await tablero.goto(origen + rutaTablero);
  await expect(tablero.getByRole('link', { name: new RegExp(titulo) }).getByText('Sugerencia de IA · pendiente de revisión')).toBeVisible();
  await page.bringToFront();
  await pendientes.getByRole('button', { name: 'Aceptar', exact: true }).press('Enter');
  await expect(page.getByText('Sugerencia aceptada y anotada en el trabajo.')).toBeFocused();
  await expect(pendientes.getByText('Todavía no hay sugerencias por revisar.')).toBeVisible();
  await pendientes.getByText('Sugerencias revisadas (1)').click();
  await expect(pendientes.getByText('Aceptada por supervisor.')).toBeVisible();
  await tablero.bringToFront();
  await expect(tablero.getByText('Sugerencia de IA · pendiente de revisión')).toHaveCount(0);
  const actividad = await (await context.request.get(`${origen}/api/v2/intervenciones/${id}/actividad`, { headers })).json();
  expect(actividad.eventos).toEqual(expect.arrayContaining([expect.objectContaining({
    tipo: 'comentario-agregado', texto: expect.stringContaining(motivo), actor: expect.objectContaining({ rol: 'supervisor' }),
  })]));

  await page.bringToFront();
  await page.getByRole('listitem').filter({ hasText: 'Ensayo sintético' }).getByRole('button', { name: 'Revocar', exact: true }).click();
  await expect(page.getByText('Clave revocada. El asistente perdió el acceso con esa clave.')).toBeVisible();
  const revocada = await request.post(origen + '/api/mcp', { headers: {
    Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream',
  }, data: { jsonrpc: '2.0', id: 2, method: 'tools/list' } });
  expect(revocada.status()).toBe(401);
});

test('Sin cuentas ni ensayo declarado, la API no está disponible y no ofrece claves', async ({ page, request }) => {
  // El servidor de Playwright arranca como la sala: actor simulado y sin PILAS_IA_ENSAYO.
  await page.goto('/conectar-ia');
  await expect(page.getByRole('heading', { level: 1, name: 'API', exact: true })).toBeVisible();
  await expect(page.getByText('La API no está disponible en esta instalación.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Crear clave' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Dirección del servidor' })).toHaveCount(0);
  const mcp = await request.post('/api/mcp', {
    headers: { Accept: 'application/json, text/event-stream' },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  });
  expect(mcp.status()).toBe(404);
  expect(await mcp.json()).toMatchObject({ error: { codigo: 'IA_NO_DISPONIBLE' } });
});
