import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { expect, test } from '@playwright/test';
import Database from 'better-sqlite3';
import { createApp } from '../../api/src/app.js';
import { flujo } from '../../api/src/rutas/flujo.js';
import { sembrarCatalogoDePrueba, zonaSintetica } from '../../api/test/catalogo-sincronizacion.js';
import { SesionV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { elegirRol } from './fixtures/rol.js';
import { iniciarServidorVite } from './fixtures/servidor-vite.js';

const noche = '2026-12-09';
const referencia = 'SINT-SSE-01';

test('el inicio desde el teléfono llega por SSE a Mi turno del supervisor en menos de un segundo', async ({ browser }, info) => {
  const db = new Database(':memory:');
  const app = createApp(db);
  const montado = app.routes.some(({ method, path }) => method === 'GET' && path === '/v2/flujo');
  if (!montado && process.env.PILAS_E2E_TIEMPO_REAL !== '1') {
    db.close();
    test.skip(true, 'El registro de GET /v2/flujo en createApp se aplica al integrar TMP-84.');
  }
  if (!montado) app.route('/', flujo);
  const api = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
  let web: Awaited<ReturnType<typeof iniciarServidorVite>> | undefined;
  const laptop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const telefono = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  try {
    sembrarCatalogoDePrueba(db);
    const id = randomUUID();
    const sesion = await app.request('/v2/sesion', { headers: { 'X-Actor-Id': 'supervisor' } });
    const { servidorId, revisionPermisos } = SesionV2Schema.parse(await sesion.json());
    const alta = await app.request('/v2/eventos', {
      method: 'POST', headers: {
        'Content-Type': 'application/json', 'X-Actor-Id': 'supervisor',
        'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos,
      },
      body: JSON.stringify({
        id: randomUUID(), intervencionId: id, dispositivoId: randomUUID(), tipo: 'intervencion-planificada',
        versionBase: 0, capturadoEnDispositivo: new Date().toISOString(),
        datos: { plan: {
          numeroOrden: referencia, empresa: 'Empresa Ficticia', tipo: 'inspeccion',
          descripcion: 'Inspección sintética para verificar el inicio desde el teléfono',
          zona: zonaSintetica, inicio: { fecha: noche, hora: '23:00' },
        } },
      }),
    });
    expect(alta.status, await alta.text()).toBe(201);

    if (!api.listening) await once(api, 'listening');
    const baseApi = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
    web = await iniciarServidorVite([{
      name: 'api-tiempo-real',
      config: () => ({ server: { proxy: {
        '/api': { target: baseApi, rewrite: (ruta) => ruta.replace(/^\/api/, '') },
      } } }),
    }]);
    // ADR 0011: Mi turno vive en la sección «Míos» del tablero.
    const ruta = `${web.origen}/trabajos?noche=${noche}&seccion=mios`;
    const encuadre = `${ruta}&desde=${noche}&hasta=2026-12-10`;
    const supervisor = await laptop.newPage();
    const mantenedor = await telefono.newPage();
    const sondeo: string[] = [];
    // Sondeo del canal en vivo = el respaldo de flujo.ts (`limite=`), como en avisos-montaje.spec. La descarga periódica
    // de la cola de sincronización del indicador v4 (`despues=`, cada 3 s) es otra lectura válida y no cuenta.
    supervisor.on('request', (req) => {
      const url = new URL(req.url());
      if (req.method() === 'GET' && url.pathname === '/api/v2/eventos' && url.searchParams.has('limite')) sondeo.push(req.url());
    });
    const conectado = supervisor.waitForResponse((r) =>
      new URL(r.url()).pathname === '/api/v2/flujo' && r.status() === 200);
    await supervisor.goto(ruta);
    await conectado;
    await expect(supervisor).toHaveURL(encuadre);
    await expect(supervisor.getByRole('region', { name: /^Planificados / }).getByText(referencia, { exact: false })).toBeVisible();

    await mantenedor.goto(ruta);
    await elegirRol(mantenedor, 'Mantenedor'); // con la carcasa v4 el rol puede ir en chip (TMP-72)
    const iniciar = mantenedor.getByRole('button', { name: `Iniciar ${referencia}` });
    await expect(iniciar).toBeEnabled();
    const enCurso = supervisor.getByRole('region', { name: /^En curso / }).getByText(referencia, { exact: false });
    await expect(enCurso).toHaveCount(0);

    let navegaciones = 0;
    supervisor.on('framenavigated', (marco) => {
      if (marco === supervisor.mainFrame()) navegaciones++;
    });
    const confirmacion = mantenedor.waitForResponse((r) => new URL(r.url()).pathname === '/api/v2/eventos'
      && r.status() === 201 && r.request().postDataJSON()?.tipo === 'intervencion-iniciada');
    // La carcasa v4 (TMP-72) monta el indicador de sincronización en la cabecera, que al cargar pide una vez los
    // eventos pendientes (despues=0). Lo que se prueba aquí es que la actualización en vivo llega por SSE sin sondeo:
    // se cuentan las consultas desde el clic.
    sondeo.length = 0;
    const inicio = performance.now();
    await iniciar.click();
    await enCurso.waitFor({ state: 'visible', timeout: 1000 });
    const ms = Math.round((performance.now() - inicio) * 10) / 10;
    expect(ms, 'del clic a la tarjeta visible en el supervisor').toBeLessThan(1000);
    await confirmacion;
    expect(sondeo).toHaveLength(0);
    expect(navegaciones).toBe(0);
    await expect(supervisor).toHaveURL(encuadre);
    await info.attach('inicio-a-supervisor', { contentType: 'application/json', body: JSON.stringify({ ms }) });
    console.log(`TMP-84, clic a tarjeta visible: ${ms} ms`);

    const capturas = process.env.PILAS_SSE_CAPTURAS;
    if (capturas) {
      await expect(mantenedor.getByRole('region', { name: /^En curso / }).getByText(referencia, { exact: false })).toBeVisible();
      await supervisor.screenshot({ path: `${capturas}/supervisor-1280.png`, fullPage: true, animations: 'disabled' });
      await mantenedor.screenshot({ path: `${capturas}/mantenedor-390.png`, fullPage: true, animations: 'disabled' });
    }
  } finally {
    await Promise.all([laptop.close(), telefono.close()]);
    await web?.cerrar();
    await new Promise<void>((resolver) => api.close(() => resolver()));
    db.close();
  }
});
