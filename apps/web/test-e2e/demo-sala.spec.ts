import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { expect, test, type Page } from '@playwright/test';
import { createApp } from '../../api/src/app.js';
import { openDatabase } from '../../api/src/database.js';
import { fotosEntrega } from '../../api/test/entrega-fixture.js';
import { bomba, corte, generarLibro } from '../../../fixtures/sinteticos/guion-demo/libro.js';
import { elegirRol } from './fixtures/rol.js';

test.use({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });

async function comprobarCabecera(page: Page) {
  const cabecera = page.getByRole('banner');
  const chip = cabecera.locator('[data-contexto-demo]');
  const controles = cabecera.locator('.barra-controles');
  for (const width of [320, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(chip, `chip de demo a ${width} px`).toBeVisible();
    await expect(chip.getByText(/Demo ·/)).toBeVisible();
    await expect(chip.locator('time:visible')).toHaveCount(1);
    await expect(chip).not.toHaveAttribute('aria-label');
    await expect.poll(async () => (await cabecera.boundingBox())?.height).toBeLessThanOrEqual(width < 721 ? 52 : width < 1024 ? 100 : 56);
    const [marca, fila, rotulo] = await Promise.all([
      cabecera.locator('.marca').boundingBox(), controles.boundingBox(), chip.boundingBox(),
    ]);
    expect(Math.abs(fila!.y - marca!.y), `marca y controles en la misma fila a ${width} px`).toBeLessThan(1);
    expect(rotulo!.x + rotulo!.width, `chip dentro de la cabecera a ${width} px`).toBeLessThanOrEqual(width);
  }
}

test('el mantenedor predeterminado conserva el selector de rol sin variables de demo', async ({ page }) => {
  await page.goto('/trabajos');
  await elegirRol(page, 'Mantenedor');
  await page.setViewportSize({ width: 320, height: 900 });
  const chip = page.getByRole('button', { name: 'Mantenedor', exact: true });
  await expect(page.getByRole('banner').locator('[data-contexto-demo]')).toHaveCount(0);
  await chip.focus();
  await page.keyboard.press('Enter');
  const contexto = page.getByRole('menu', { name: 'Rol simulado' });
  await expect(contexto.getByText('Mantenedor simulado · Empresa Ficticia')).toHaveCount(0);
  await expect(contexto.locator('time')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(chip).toBeFocused();
});

test('abre la noche histórica importada y el mantenedor de Empresa Nube inspecciona y entrega', async ({ page, request }) => {
  const fecha = '2026-02-20';
  const empresa = 'Empresa Nube';
  const entorno = { PILAS_EMPRESA_MANTENEDOR: empresa, PILAS_NOCHE_DEMO: fecha };
  const evidencias = await mkdtemp(join(tmpdir(), 'pilas-sala-inventada-'));
  const respaldo = { ...entorno, EVIDENCIAS_DIR: evidencias };
  const anterior = Object.fromEntries(Object.keys(respaldo).map((clave) => [clave, process.env[clave]]));
  Object.assign(process.env, respaldo);

  const db = openDatabase(':memory:');
  const api = createApp(db);
  const dist = new URL('../dist/', import.meta.url);
  const web = new Hono()
    .all('/api/*', (c) => api.fetch(new Request(c.req.url.replace('/api/', '/'), c.req.raw)))
    .use('*', serveStatic({ root: fileURLToPath(dist) }))
    .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
  const servidor = serve({ fetch: web.fetch, hostname: '127.0.0.1', port: 0 });

  try {
    if (!servidor.listening) await once(servidor, 'listening');
    const origen = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
    const sesion = await request.get(origen + '/api/v2/sesion', { headers: { 'X-Actor-Id': 'supervisor' } });
    const { servidorId, revisionPermisos } = await sesion.json();
    const headers = { 'X-Actor-Id': 'supervisor', 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos };
    const previa = await request.post(origen + '/api/v2/importaciones', {
      headers,
      multipart: {
        archivo: { name: 'sala-inventada.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          buffer: await generarLibro({ fecha, empresa }) },
        id: randomUUID(), versionPlantilla: '1',
      },
    });
    expect(previa.status()).toBe(201);
    const { id, revision } = await previa.json();
    expect((await request.post(origen + `/api/v2/importaciones/${id}/aplicar`, { headers, data: { revision } })).ok()).toBe(true);

    await page.goto(origen + '/trabajos?seccion=todos&vista=tablero');
    // El disparador toma su nombre del rol y la fecha visibles.
    const chipSupervisor = page.getByRole('button', { name: 'Supervisor Demo · 20 feb 2026', exact: true });
    await expect(chipSupervisor).toHaveAccessibleName('Supervisor Demo · 20 feb 2026');
    await expect(chipSupervisor.locator('time:visible')).toHaveAttribute('datetime', fecha);
    await page.getByRole('link', { name: /^Esta noche/ }).click();
    await expect(page).toHaveURL(/desde=2026-02-20/);
    const tarjeta = page.getByRole('link', { name: new RegExp(`${bomba.descripcion}.*R01`, 'i') });
    await expect(tarjeta).toBeVisible();
    await tarjeta.click();
    await expect(page.getByRole('heading', { name: bomba.descripcion, exact: true })).toBeVisible();
    await elegirRol(page, 'Mantenedor');
    await comprobarCabecera(page);
    const chip = page.getByRole('button', { name: /^Mantenedor Demo · / });
    await chip.click();
    const contexto = page.getByRole('menu', { name: 'Rol simulado' });
    await expect(contexto.locator('time')).toHaveAttribute('datetime', fecha);
    await expect(contexto.getByText('Noche de demostración: 20 feb 2026')).toBeVisible();
    await expect(contexto.getByText('Mantenedor simulado · Empresa Nube')).toBeVisible();
    await expect(contexto.getByText('Roles simulados: cambia lo que ves, no los permisos')).toBeVisible();
    await expect(contexto.getByRole('menuitem', { name: 'Pausar animaciones' })).toBeVisible();
    await expect(contexto.getByRole('menuitemradio')).toHaveCount(3);
    await page.keyboard.press('Home');
    await expect(contexto.getByRole('menuitemradio', { name: 'Supervisor' })).toBeFocused();
    await page.keyboard.press('Escape');

    // FICHA-FIX r2 (ADR 0011): la inspección es una sección de la ficha; ya no hay enlace «Abrir la inspección».
    const inspeccion = page.getByRole('region', { name: 'Inspección', exact: true });
    await expect(inspeccion.getByRole('heading', { name: bomba.control, exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Medida en cm' }).fill('40');
    async function guardarPunto(orden: number, nombreBoton: string) {
      const guardada = page.waitForResponse((respuesta) => {
        const peticion = respuesta.request();
        if (!respuesta.url().endsWith('/v2/eventos') || peticion.method() !== 'POST') return false;
        const evento = peticion.postDataJSON();
        return evento.tipo === 'respuesta-checklist' && evento.datos.orden === orden;
      });
      await page.getByRole('button', { name: nombreBoton, exact: true }).click();
      expect((await guardada).status()).toBe(201);
    }

    await guardarPunto(1, 'Guardar medida');
    for (const [indice, titulo] of [bomba.valvula, bomba.alarma].entries()) {
      await page.getByRole('button', { name: 'Siguiente punto', exact: true }).click();
      await expect(page.getByRole('heading', { name: titulo, exact: true })).toBeVisible();
      await guardarPunto(indice + 2, 'Cumple');
    }

    await page.goto(origen + '/turno');
    const iniciar = page.getByRole('button', { name: `Iniciar ${bomba.iot}` });
    await expect(iniciar).toBeVisible();
    await expect(page.getByText(corte.iot, { exact: true })).toHaveCount(0);
    await iniciar.click();
    await page.getByRole('link', { name: `Entregar: ${bomba.iot}` }).click();
    await page.getByLabel('Evidencia de la entrega').setInputFiles(fileURLToPath(fotosEntrega.despues));
    await page.getByRole('button', { name: 'Entregar trabajo', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Acción confirmada por el servidor.' })).toBeVisible();

    await elegirRol(page, 'Supervisor');
    await page.goto(origen + '/noche');
    await expect(page.getByRole('heading', { name: 'Noche del vie 20 al sáb 21 feb', exact: true })).toBeVisible();
    await elegirRol(page, 'Operador');
    await page.goto(origen + '/trabajos?seccion=avisos');
    const entrega = page.getByRole('listitem').filter({ hasText: 'Trabajo entregado. Falta recibirlo.' });
    await expect(entrega.getByRole('link', { name: `Abrir intervención ${bomba.iot}` })).toBeVisible();
    await elegirRol(page, 'Supervisor');
    const informe = page.waitForResponse((respuesta) => {
      const url = new URL(respuesta.url());
      return url.pathname === '/api/v2/indicadores' && url.searchParams.get('desde') === fecha;
    });
    await page.goto(origen + '/cumplimiento');
    expect((await informe).status()).toBe(200);
    await expect(page.getByRole('button', { name: /Empresa Nube.*Bombas pluviales/ })).toBeVisible();
  } finally {
    await page.goto('about:blank').catch(() => undefined);
    try {
      await new Promise<void>((resolver, rechazar) =>
        servidor.close((error) => error ? rechazar(error) : resolver()));
    } finally {
      db.close();
      for (const [clave, valor] of Object.entries(anterior)) {
        if (valor === undefined) delete process.env[clave];
        else process.env[clave] = valor;
      }
      await rm(evidencias, { recursive: true, force: true });
    }
  }
});
