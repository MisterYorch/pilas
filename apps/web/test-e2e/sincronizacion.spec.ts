import { expect, test, type Locator, type Page } from '@playwright/test';
import { serve } from '@hono/node-server';
import Database from 'better-sqlite3';
import { createApp } from '../../api/src/app.js';
import { generarCuentasDemo } from '../../api/src/rutas/cuentas-demo.js';
import { leerConfiguracionSesion } from '../../api/src/rutas/sesion.js';
import { sembrarCatalogoDePrueba } from '../../api/test/catalogo-sincronizacion.js';
import { iniciarServidorVite } from './fixtures/servidor-vite.js';
import { PaginaV2Schema, SesionV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';

let servidor: Awaited<ReturnType<typeof iniciarServidorVite>>;
let url: string;
let db: Database.Database;
let apiLocal: ReturnType<typeof serve>;
let pasarelaCaida = false;
let credencial: { usuario: string; contrasena: string };

test.beforeAll(async () => {
  db = new Database(':memory:');
  const { credenciales, entorno } = generarCuentasDemo();
  const { usuario, contrasena } = credenciales.find(({ actorId }) => actorId === 'supervisor')!;
  credencial = { usuario, contrasena };
  const app = createApp(db, { configuracionSesion: leerConfiguracionSesion(entorno), exigirCuentas: true });
  sembrarCatalogoDePrueba(db);
  const puertoApi = await new Promise<number>((resolver) => {
    apiLocal = serve({
      fetch: (peticion) => pasarelaCaida && new URL(peticion.url).pathname === '/v2/eventos'
        ? new Response(null, { status: 502 }) : app.fetch(peticion),
      hostname: '127.0.0.1',
      port: 0,
    }, ({ port }) => resolver(port));
  });
  servidor = await iniciarServidorVite([{
    name: 'api-de-sincronizacion',
    config: () => ({ server: { proxy: {
      '/api': { target: `http://127.0.0.1:${puertoApi}`, rewrite: (ruta) => ruta.replace(/^\/api/, '') },
    } } }),
  }]);
  url = `${servidor.origen}/test-e2e/fixtures/sincronizacion.html`;
});
test.beforeEach(async ({ context }) => {
  const respuesta = await context.request.post(new URL('/api/v2/sesion/entrar', url).href, { data: credencial });
  expect(respuesta.status()).toBe(200);
});
test.afterAll(async () => {
  await servidor?.cerrar();
  if (apiLocal) {
    await new Promise<void>((resolver, rechazar) => apiLocal.close((error) => error ? rechazar(error) : resolver()));
  }
  db?.close();
});

// v4: el botón de la escala única se hunde a escala 0,97 al pulsar; con movimiento reducido no se mueve.
async function comprobarPulsado(page: Page, boton: Locator, escala: string) {
  await boton.hover();
  await page.mouse.down();
  try {
    await expect(boton).toHaveCSS('scale', escala);
  } finally {
    await page.mouse.up();
  }
}

test('captura sin red, reenvía tras perder el ACK y deja una sola copia confirmada', async ({ page, context }) => {
  const peticiones: Array<{ cuerpo: string; status: number }> = [];
  await page.route('**/api/v2/eventos', async (ruta) => {
    if (ruta.request().method() !== 'POST') return ruta.continue();
    const respuesta = await ruta.fetch();
    peticiones.push({ cuerpo: ruta.request().postData()!, status: respuesta.status() });
    if (peticiones.length === 1) return ruta.abort();
    return ruta.fulfill({ response: respuesta });
  });

  await page.goto(url);
  // La captura de prueba se monta en un portal antes de que termine de cargar la ruta diferida.
  await expect(page.getByRole('heading', { name: 'Esta noche', level: 1 })).toBeVisible();
  const guardar = page.getByRole('button', { name: 'Guardar captura sintética' });
  const indicador = page.locator('.estado-sincronizacion');
  const lectura = indicador.locator('.estado-sincronizacion__lectura[aria-live="polite"]');
  const boton = page.getByRole('button', { name: /^Sincronización: / });
  await expect(guardar).toBeEnabled();
  await expect(lectura).toContainText('Con red · 0 en cola');
  await expect(boton).toHaveAttribute('data-estado', 'al-dia');
  await expect(boton).toHaveAccessibleName('Sincronización: Sincronizado');
  // Al montar el visto aparece quieto: no hubo nada que sincronizar.
  await expect(boton.locator('.senal-visto')).toHaveCount(1);
  await expect(boton.locator('.senal-visto[data-dibujar]')).toHaveCount(0);
  // La ruta inicial carga Noche de forma diferida; sin esta espera, cortar la red
  // en el servidor de Vite de la prueba deja el módulo a medio importar.
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await guardar.click();
  await expect(page.getByText('Guardado en este dispositivo')).toBeVisible();
  await expect(lectura).toContainText('Sin red · 1 en cola');
  await expect(boton).toHaveAttribute('data-estado', 'sin-senal');
  await expect(boton).toHaveAccessibleName('Sincronización: Sin red · 1 en cola');
  await expect(boton.locator('.ui-insignia')).toHaveText('1');
  expect(peticiones).toHaveLength(0);

  const capturas = process.env.SYNC_CAPTURAS;
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (capturas && [390, 1280].includes(width)) {
      await page.screenshot({ path: `${capturas}/sync-${width}.png`, fullPage: true });
    }
  }

  // Pequeño en escritorio (36 px) y con el desglose de la cola: hora y estado de cada pendiente.
  expect((await boton.boundingBox())?.height).toBe(36);
  await boton.focus();
  await page.keyboard.press('Enter');
  const desglose = page.getByRole('dialog', { name: 'Sincronización' });
  await expect(desglose).toBeVisible();
  const filas = desglose.getByRole('list', { name: 'Capturas en cola' }).getByRole('listitem');
  await expect(filas).toHaveCount(1);
  await expect(filas.first()).toContainText('Intervención planificada');
  await expect(filas.first()).toContainText('Sin red');
  await expect(filas.first().locator('time')).toHaveText(/^\d{2}:\d{2}$/);
  const reintentar = desglose.getByRole('button', { name: 'Reintentar ahora la sincronización' });
  await comprobarPulsado(page, reintentar, '0.97');
  await reintentar.focus();
  await expect(reintentar).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(lectura).toContainText('Sin red · 1 en cola');
  await page.keyboard.press('Escape');
  await expect(desglose).toBeHidden();
  await expect(boton).toBeFocused();

  await page.getByRole('button', { name: 'Modo Túnel' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
  await boton.click();
  await expect(desglose).toBeVisible();
  await desglose.evaluate((popover) => Promise.all(popover.getAnimations({ subtree: true }).map((animacion) => animacion.finished)));
  expect((await reintentar.boundingBox())?.height, 'en Túnel el reintento es objetivo de campo').toBeGreaterThanOrEqual(56);
  await comprobarPulsado(page, reintentar, '0.97');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await comprobarPulsado(page, reintentar, 'none');
  await page.keyboard.press('Escape');
  await expect(desglose).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // Al volver la red: pasa por «sincronizando» (barras en bucle) y queda al día con el visto dibujado.
  await boton.evaluate((elemento) => {
    const registro: string[] = [];
    (window as unknown as { estadosIndicador: string[] }).estadosIndicador = registro;
    new MutationObserver(() => registro.push(elemento.dataset.estado ?? '')).observe(elemento, { attributes: true, attributeFilter: ['data-estado'] });
  });
  await context.setOffline(false);
  await expect(page.getByText('Captura confirmada por el servidor')).toBeVisible({ timeout: 15_000 });
  await expect(lectura).toContainText('Con red · 0 en cola');
  await expect(boton).toHaveAttribute('data-estado', 'al-dia', { timeout: 10_000 });
  await expect(boton.locator('.senal-visto[data-dibujar]')).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as { estadosIndicador: string[] }).estadosIndicador)).toContain('sincronizando');
  expect(peticiones.map(({ status }) => status)).toEqual([201, 200]);
  expect(peticiones[1]?.cuerpo).toBe(peticiones[0]?.cuerpo);

  const api = new URL('/api/v2/', url);
  const actor = { 'X-Actor-Id': 'supervisor' };
  const sesion = await context.request.get(new URL('sesion', api).href, { headers: actor });
  const { servidorId, revisionPermisos } = SesionV2Schema.parse(await sesion.json());
  const eventos = await context.request.get(new URL('eventos', api).href, { headers: {
    ...actor, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos,
  } });
  const id = JSON.parse(peticiones[0]!.cuerpo).id;
  expect(PaginaV2Schema.parse(await eventos.json()).eventos.filter((evento) => evento.id === id)).toHaveLength(1);
});

test('al volver la red, el acuse deja la cabecera sincronizada en menos de tres segundos y sin error', async ({ page, context }) => {
  await page.goto(url);
  const guardar = page.getByRole('button', { name: 'Guardar captura sintética' });
  const boton = page.getByRole('button', { name: /^Sincronización: / });
  await expect(boton).toHaveAttribute('data-estado', 'al-dia');
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await guardar.click();
  await expect(boton).toHaveAttribute('title', 'Sin red · 1');
  await boton.evaluate((elemento) => {
    new MutationObserver((cambios) => {
      if (elemento.dataset.estado === 'error' || cambios.some(({ oldValue }) => oldValue === 'error')) {
        elemento.dataset.huboError = 'si';
      }
    }).observe(elemento, { attributes: true, attributeOldValue: true, attributeFilter: ['data-estado'] });
  });

  const acuse = page.waitForResponse((respuesta) => respuesta.url().endsWith('/api/v2/eventos')
    && respuesta.request().method() === 'POST' && respuesta.status() === 201);
  await context.setOffline(false);
  await acuse;
  await expect(boton).toHaveAccessibleName('Sincronización: Sincronizado', { timeout: 2_900 });
  await expect(page.getByText('Captura confirmada por el servidor')).toBeVisible();
  await expect(boton).not.toHaveAttribute('data-hubo-error', 'si');
});

test('un 502 servido detrás del proxy deja la cabecera en «Sin respuesta»', async ({ page }) => {
  await page.goto(url);
  const indicador = page.locator('.estado-sincronizacion');
  const boton = indicador.getByRole('button', { name: /^Sincronización: / });
  await expect(boton).toHaveAccessibleName('Sincronización: Sincronizado');
  const peticion = page.waitForResponse((respuesta) =>
    new URL(respuesta.url()).pathname === '/api/v2/eventos' && respuesta.status() === 502);
  pasarelaCaida = true;
  try {
    await peticion;
    await expect(boton).toHaveAccessibleName('Sincronización: Sin respuesta del servidor');
    await expect(boton).toHaveAttribute('title', 'Sin respuesta');
    await expect(indicador.locator('[aria-live]')).toHaveText('Sin respuesta del servidor. Con red · 0 en cola');
    await boton.click();
    const desglose = page.getByRole('dialog', { name: 'Sincronización' });
    const reintentar = desglose.getByRole('button', { name: 'Reintentar ahora la sincronización' });
    await expect(desglose.getByText('Sin respuesta del servidor', { exact: true })).toBeVisible();
    if (process.env.SYNC_CAPTURAS) {
      await page.screenshot({ path: `${process.env.SYNC_CAPTURAS}/sin-respuesta-1280-claro.png` });
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Modo Túnel' }).click();
      await page.setViewportSize({ width: 390, height: 844 });
      await boton.click();
      await expect(desglose).toBeVisible();
      await page.screenshot({ path: `${process.env.SYNC_CAPTURAS}/sin-respuesta-390-tunel.png` });
    }
    pasarelaCaida = false;
    await reintentar.focus();
    await page.keyboard.press('Enter');
    await expect(boton).toHaveAccessibleName('Sincronización: Sincronizado');
    await expect(reintentar).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(boton).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(boton).toHaveAttribute('aria-expanded', 'true');
    await expect(desglose).toBeVisible();
    await expect(reintentar).toHaveCount(0);
  } finally {
    pasarelaCaida = false;
  }
});
