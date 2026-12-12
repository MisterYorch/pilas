import { expect, test } from '@playwright/test';
import { elegirRol } from './fixtures/rol.js';
import { serve } from '@hono/node-server';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import { entornoEntrega, fotosEntrega } from '../../api/test/entrega-fixture.js';

test('la compuerta enlaza el crítico y confirma toda la cadena en el registro común', async ({ page, context }) => {
  const entorno = entornoEntrega();
  const api = serve({ fetch: entorno.fetch, hostname: '127.0.0.1', port: 0 });
  let web: ViteDevServer | undefined;
  try {
    await entorno.iniciar();
    if (!api.listening) await new Promise<void>((resolver) => api.once('listening', resolver));
    web = await createServer({
      root: fileURLToPath(new URL('../', import.meta.url)),
      server: { host: '127.0.0.1', port: 0, proxy: {
        '/api': { target: `http://127.0.0.1:${(api.address() as AddressInfo).port}`, rewrite: (ruta) => ruta.replace(/^\/api/, '') },
      } },
    });
    await web.listen();
    const { port } = web.httpServer!.address() as AddressInfo;
    const escrituras: Array<{ ruta: string; tipo: string; intervencionId: string }> = [];
    const lecturasFallidas: string[] = [];
    const esLecturaFicha = (url: string) => url.endsWith('/api/v2/eventos?despues=0');
    page.on('requestfailed', (peticion) => {
      const fallo = peticion.failure()?.errorText;
      // La ficha puede cancelar una lectura al remontarse. Abajo se exige su respuesta completa igualmente.
      if (esLecturaFicha(peticion.url()) && fallo === 'net::ERR_ABORTED') return;
      if (peticion.url().includes('/api/v2/eventos?')) lecturasFallidas.push(`${fallo} ${peticion.url()}`);
    });
    page.on('response', (respuesta) => {
      if (respuesta.url().includes('/api/v2/eventos?') && !respuesta.ok()) lecturasFallidas.push(respuesta.url());
    });
    page.on('request', (request) => {
      if (request.method() !== 'POST' || !request.url().includes('/api/') || request.url().includes('/api/v2/relevo/')) return;
      escrituras.push({ ruta: new URL(request.url()).pathname, ...request.postDataJSON() });
    });

    const feed = page.waitForEvent('requestfinished', (peticion) => esLecturaFicha(peticion.url()));
    await page.goto(`http://127.0.0.1:${port}/entrega/demo`);
    const respuestaFeed = await (await feed).response();
    expect(respuestaFeed?.ok()).toBe(true);
    const datosFeed = await respuestaFeed?.json();
    expect(datosFeed.eventos).toEqual(expect.arrayContaining([expect.objectContaining({ intervencionId: entorno.id })]));
    const compuerta = page.locator('.entrega-compuerta');
    await expect(compuerta).toHaveAttribute('data-estado', 'bloqueada');
    const lenguajeDeVia = /liberaci[oó]n de v[ií]a|liber[ae]r? la v[ií]a|v[ií]a bloqueada|aprobar (la )?entrega de v[ií]a/iu;
    await expect(compuerta).not.toContainText(lenguajeDeVia);
    await expect(page.locator('.estado-sincronizacion__boton')).toHaveAccessibleName('Sincronización: Sincronizado');
    expect(lecturasFallidas).toEqual([]);
    const reloj = page.getByRole('timer');
    await expect(reloj).toHaveCSS('font-variant-numeric', 'tabular-nums');
    await reloj.evaluate((elemento) => elemento.setAttribute('data-comprobar-continuidad', 'activo'));
    const relojCon = async (segundos: number) => {
      await page.route('**/api/entrega/demo?*', async (ruta) => {
        const respuesta = await ruta.fetch();
        const vista = await respuesta.json();
        const apertura = new Date(Date.parse(vista.consultadoEn) + segundos * 1000).toISOString();
        await ruta.fulfill({ response: respuesta, json: { ...vista, apertura } });
      }, { times: 1 });
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
    };
    await relojCon(14 * 3600 + 10 * 60 + 12);
    await expect(reloj).toHaveText('Faltan 14 h 10 min');
    await relojCon(13 * 60 + 30);
    await expect(reloj).toHaveText(/^Faltan 13 min \d+ s$/);
    await page.route('**/api/entrega/demo?*', async (ruta) => {
      const respuesta = await ruta.fetch();
      const vista = await respuesta.json();
      const apertura = '2026-12-10T10:30:00.000Z';
      await ruta.fulfill({ response: respuesta, json: { ...vista, apertura, consultadoEn: apertura } });
    }, { times: 1 });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(reloj).toHaveText('Apertura de las 05:30 ya pasó');
    await expect(reloj).toHaveAttribute('data-comprobar-continuidad', 'activo');

    await test.step('la cabecera conserva espacio para el título con texto al 200 %', async () => {
      const anterior = page.viewportSize()!;
      await page.setViewportSize({ width: 1280, height: 900 });
      const escala = await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      await expect.poll(() => page.locator('#titulo-entrega').evaluate((titulo) =>
        titulo.getBoundingClientRect().width / Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
      )).toBeGreaterThanOrEqual(12);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280);
      await escala.evaluate((elemento) => elemento.parentNode?.removeChild(elemento));
      await page.setViewportSize(anterior);
    });

    const aprobar = page.getByRole('button', { name: 'Aprobar el trabajo', exact: true });
    const critico = 'Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.';
    await expect(compuerta.getByRole('heading')).toHaveText('Verificación técnica bloqueada');
    await expect(compuerta.getByText(critico, { exact: true })).toBeVisible();
    await expect(aprobar).toHaveCount(0);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.locator('.estado-sincronizacion__boton')).toHaveAccessibleName('Sincronización: Sincronizado');
    await page.getByRole('link', { name: 'Ver hallazgo crítico n.º 1' }).click();
    await expect(page.getByRole('heading', { name: 'Hallazgo n.º 1' })).toBeFocused();
    await expect(page.locator('.entrega')).not.toContainText(entorno.hallazgoId);
    await expect(page.getByRole('heading', { name: 'Aprobación registrada' })).toHaveCount(0);
    expect(escrituras).toHaveLength(0);

    await elegirRol(page, 'Mantenedor');
    await expect(aprobar).toHaveCount(0);
    await expect(compuerta.locator('button').first()).toHaveText('Entregar trabajo');
    await expect(page.getByLabel('Evidencia de la entrega')).toHaveAccessibleName(/Elegir foto/);
    await page.getByLabel('Evidencia de la entrega').setInputFiles(fileURLToPath(fotosEntrega.antes));
    await page.getByRole('button', { name: 'Entregar trabajo' }).click();
    await expect(page.getByRole('button', { name: 'Entregar trabajo' })).toHaveCount(0);
    await elegirRol(page, 'Operador');
    await expect(aprobar).toHaveCount(0);
    await expect(compuerta.getByRole('button').first()).toHaveText('Recibir vía');
    // R05 ya no retiene la recepción (acta CUX2-L2 r2): el operador recibe con el crítico y su motivo a la vista.
    await expect(page.getByRole('button', { name: 'Recibir vía' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Recibir vía' })).toHaveAccessibleDescription(
      /^Puedes registrar la recepción con el hallazgo crítico abierto\. La vía la decides tú desde el PCC\. Hallazgo crítico abierto: impide verificar y aprobar este trabajo\. Se avisa al PCC\./u,
    );
    await expect(compuerta.getByRole('heading')).toHaveText('Verificación técnica bloqueada');
    await expect(compuerta.getByText('Recepción en espera.', { exact: true })).toHaveCount(0);

    await elegirRol(page, 'Mantenedor');
    await page.getByRole('region', { name: 'Después' }).getByRole('button', { name: 'Subir evidencia', exact: true }).click();
    await page.getByLabel('Corrección realizada').fill('Se repuso el perno del soporte de prueba.');
    await page.getByLabel('Foto de la corrección').setInputFiles(fileURLToPath(fotosEntrega.despues));
    await page.getByRole('button', { name: 'Guardar corrección' }).click();
    await expect(page.getByText('Pendiente de cierre · Severidad crítica')).toBeVisible();
    await elegirRol(page, 'Supervisor');
    await page.getByRole('button', { name: 'Aceptar cierre del hallazgo n.º 1' }).click();
    await expect(page.getByText('Cerrado · Severidad crítica')).toBeVisible();
    await elegirRol(page, 'Operador');
    await expect(compuerta).toHaveAttribute('data-estado', 'en-cadena');
    await expect(compuerta.getByRole('heading')).toHaveText('En cadena · falta la recepción del operador');
    await page.getByRole('button', { name: 'Recibir vía' }).click();
    await expect(page.getByRole('button', { name: 'Recibir vía' })).toHaveCount(0);
    await elegirRol(page, 'Supervisor');
    await expect(compuerta.getByRole('button').first()).toHaveText('Verificar trabajo');
    await expect(compuerta).toHaveAttribute('data-estado', 'en-cadena');
    await page.getByRole('button', { name: 'Verificar trabajo' }).click();
    await expect(compuerta).toHaveAttribute('data-estado', 'lista');
    await expect(page.getByRole('heading', { name: 'Lista para aprobar el trabajo' })).toBeVisible();
    await expect(compuerta.getByRole('button').first()).toHaveText('Aprobar el trabajo');
    await expect(page.getByRole('heading', { name: 'Aprobación registrada' })).toHaveCount(0);
    await expect(page.locator('.entrega-tesela')).toHaveCount(0);

    await page.route('**/api/entrega/demo?*', async (ruta) => {
      const respuesta = await ruta.fetch();
      const vista = await respuesta.json();
      await ruta.fulfill({ response: respuesta, json: {
        ...vista, bloqueosAprobacion: [{ codigo: 'R05', mensaje: 'Hallazgo crítico abierto.', referencia: entorno.hallazgoId }],
      } });
    }, { times: 1 });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(aprobar).toHaveAttribute('aria-disabled', 'true');
    await expect(aprobar).toHaveAccessibleDescription(/Hallazgo crítico abierto: impide verificar y aprobar este trabajo\. Se avisa al PCC\./u);
    await expect(compuerta).not.toContainText(lenguajeDeVia);
    await aprobar.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    expect(escrituras.filter(({ tipo }) => tipo === 'aprobacion-registrada')).toHaveLength(0);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(aprobar).toBeEnabled();

    await aprobar.click();
    const dialogo = page.getByRole('alertdialog');
    await expect(dialogo).toHaveAccessibleName(/^¿Aprobar el trabajo .+\?$/u);
    await expect(dialogo).not.toContainText(lenguajeDeVia);
    const seguir = dialogo.getByRole('button', { name: 'Seguir revisando' });
    await expect(seguir).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialogo).toBeHidden();
    await expect(aprobar).toBeFocused();
    await page.keyboard.press('Enter');

    const capturas = process.env.ENTREGA_CAPTURAS;
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const caja = (await dialogo.boundingBox())!;
      expect(caja.x + caja.width / 2).toBeCloseTo(width / 2, 0);
      expect(caja.y + caja.height / 2).toBeCloseTo(400, 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await expect(dialogo).toHaveCSS('border-top-width', '0px');
      expect(await dialogo.evaluate((elemento) => getComputedStyle(elemento).rowGap)).not.toBe('0px');
      if (capturas && [390, 1280].includes(width)) await page.screenshot({ path: `${capturas}/dialogo-${width}.png` });
    }
    await dialogo.getByRole('button', { name: 'Confirmar aprobación' }).click();
    await expect(dialogo).toBeHidden();
    const sello = page.getByRole('heading', { name: 'Aprobación registrada' });
    await expect(sello).toBeFocused();
    await expect(compuerta).not.toContainText(lenguajeDeVia);
    const cadena = page.getByRole('region', { name: 'Cadena de custodia' });
    await cadena.getByText('Ver registro de firmas').click();
    await expect(cadena.getByRole('listitem').filter({ hasText: 'Entrega · Mantenedor' })).toContainText('Dispositivo');
    await expect(cadena).not.toContainText(/· (mantenedor|operador|supervisor)\b/);
    await expect(page.getByRole('region', { name: 'Antes' }).getByRole('img')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Después' }).getByRole('img')).toBeVisible();
    await page.reload();
    await expect(sello).toBeVisible();
    await context.setOffline(true);
    await expect(sello).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Trabajo aprobado · confirmación pendiente' })).toBeVisible();
    await context.setOffline(false);

    expect(escrituras.map(({ tipo }) => tipo)).toEqual([
      'entrega-registrada', 'hallazgo-corregido', 'hallazgo-cerrado',
      'recepcion-registrada', 'verificacion-registrada', 'aprobacion-registrada',
    ]);
    expect(escrituras.every(({ ruta, intervencionId }) =>
      ruta === '/api/v2/eventos' && intervencionId === entorno.id)).toBe(true);

    await page.route('**/api/entrega/demo?*', async (ruta) => {
      const respuesta = await ruta.fetch();
      const vista = await respuesta.json();
      await ruta.fulfill({ response: respuesta, json: {
        ...vista, liberada: false,
        bloqueosAprobacion: [
          { codigo: 'CONFLICTO_TRAMO', mensaje: 'Un trabajo requiere energía.', referencia: 'R02', intervencionId: 'corte' },
          { codigo: 'CONFLICTO_TRAMO', mensaje: 'Otro trabajo ocupa la vía.', referencia: 'R01', intervencionId: 'ocupacion' },
        ],
      } });
    });
    await page.reload();
    await expect(compuerta).toHaveAttribute('data-estado', 'bloqueada');
    await expect(compuerta.getByRole('link', { name: 'Ver trabajo relacionado n.º 1 por la regla R02' })).toHaveAttribute('href', '/entrega/corte');
    await expect(compuerta.getByRole('link', { name: 'Ver trabajo relacionado n.º 2 por la regla R01' })).toHaveAttribute('href', '/entrega/ocupacion');

    await page.goto(`http://127.0.0.1:${port}/entrega/inexistente`);
    await expect(page.getByText('Intervención no encontrada.')).toBeVisible();
    await expect(page.getByText(/Aquí ves solo su entrega/)).not.toBeVisible();
    await expect(page.getByRole('link', { name: 'Volver a Trabajos' })).toHaveAttribute('href', '/trabajos');
  } finally {
    await web?.close();
    await new Promise<void>((resolver) => api.close(() => resolver()));
    entorno.cerrar();
  }
});
