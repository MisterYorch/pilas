import { fork } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

const excel = fileURLToPath(new URL('../../../fixtures/sinteticos/plantilla-v1/ventana-segura-sintetico-errores.xlsx', import.meta.url));
const servidor = fileURLToPath(new URL('../../api/test/cumplimiento.servidor.ts', import.meta.url));
const carpeta = process.env.FIX_C_CAPTURAS;

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

// Mide los elementos locales. El overflow-x de la carcasa oculta los recortes al medir todo el documento.
async function dentroDelAncho(elementos: Locator, contenedor: Locator) {
  const caja = (await contenedor.boundingBox())!;
  const limites = await elementos.evaluateAll((nodos) => nodos.map((nodo) => {
    const { left, right } = nodo.getBoundingClientRect();
    return { contenido: nodo.textContent?.trim(), izquierda: left, derecha: right };
  }));
  expect(limites.length).toBeGreaterThan(0);
  for (const { contenido, izquierda, derecha } of limites) {
    expect(izquierda, contenido).toBeGreaterThanOrEqual(caja.x - 1);
    expect(derecha, contenido).toBeLessThanOrEqual(caja.x + caja.width + 1);
  }
}

async function capturar(page: Page, objetivo: Locator, nombre: string) {
  if (!carpeta) return;
  await objetivo.evaluate((nodo) => nodo.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: join(carpeta, nombre + '.png') });
}

const tamanos = [{ ancho: 320, alto: 640 }, { ancho: 390, alto: 844 }];
if (carpeta) tamanos.push({ ancho: 1280, alto: 900 });

for (const { ancho, alto } of tamanos) {
  for (const modo of ['claro', 'tunel'] as const) {
    const sufijo = `${ancho}-${modo}-${ancho < 1280 ? 200 : 100}`;
    test.describe(sufijo, () => {
      test.use({ viewport: { width: ancho, height: alto } });
      test.beforeEach(async ({ page }) => {
        if (modo === 'tunel') await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
      });

      async function abrir(page: Page, ruta: string) {
        await page.goto(ruta);
        const html = page.locator('html');
        if (modo === 'tunel') await expect(html).toHaveAttribute('data-modo', 'tunel');
        else await expect(html).not.toHaveAttribute('data-modo', 'tunel');
        if (ancho < 1280) {
          await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
          await expect(html).toHaveCSS('font-size', '32px');
        }
      }

      test('Importar conserva las cifras de la vista previa', async ({ page }) => {
        await abrir(page, '/importar');
        const seleccion = page.waitForEvent('filechooser');
        await page.getByRole('button', { name: 'Seleccionar archivo' }).press('Enter');
        await (await seleccion).setFiles(excel);
        const vista = page.getByRole('region', { name: 'Vista previa' });
        await expect(vista).toBeVisible();
        const conteos = vista.locator('.importar-conteos');
        const cifras = conteos.locator('dd');
        await expect(cifras).toHaveText(['45', '63', '5']);
        await capturar(page, conteos, 'importar-' + sufijo);
        await dentroDelAncho(conteos, page.locator('.pantalla.importar'));
        await dentroDelAncho(conteos.locator('dt, dd'), conteos);
        const solapes = await conteos.locator(':scope > div').evaluateAll((filas) => filas.filter((fila) => {
          const etiqueta = fila.querySelector('dt')!.getBoundingClientRect();
          const cifra = fila.querySelector('dd')!.getBoundingClientRect();
          return etiqueta.right > cifra.left && etiqueta.bottom > cifra.top
            && cifra.right > etiqueta.left && cifra.bottom > etiqueta.top;
        }).length);
        expect(solapes).toBe(0);
      });

      test('la guía deja visibles preguntas y compositor al recorrerlos con teclado', async ({ page }) => {
        await abrir(page, '/importar');
        await page.keyboard.press('Control+j');
        const guia = page.getByRole('dialog', { name: 'Guía de la noche' });
        const pregunta = guia.getByRole('textbox', { name: 'Pregunta u orden', exact: true });
        const titulo = guia.getByRole('heading', { name: 'Preguntas sugeridas' });
        const enviar = guia.getByRole('button', { name: 'Enviar', exact: true });
        await expect(pregunta).toBeFocused();
        await capturar(page, guia, 'guia-' + sufijo);
        await expect(pregunta).toBeInViewport({ ratio: 0.99 });

        await titulo.scrollIntoViewIfNeeded();
        await expect(titulo).toBeInViewport({ ratio: 0.99 });
        // Entre las sugerencias y la pregunta están los dos enlaces de créditos de los iconos.
        for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+Tab');
        const sugerencia = guia.locator('.asistente-sugerencias button:focus');
        await expect(sugerencia).toBeFocused();
        await expect(sugerencia).toBeInViewport({ ratio: 0.99 });
        for (let i = 0; i < 3; i += 1) await page.keyboard.press('Tab');
        await expect(pregunta).toBeFocused();
        await expect(pregunta).toBeInViewport({ ratio: 0.99 });
        await page.keyboard.press('Tab');
        await expect(enviar).toBeFocused();
        await expect(enviar).toBeInViewport({ ratio: 0.99 });
        await dentroDelAncho(guia.locator('.asistente-captura input, .asistente-captura button'), guia);
        await capturar(page, guia, 'guia-enviar-' + sufijo);
        await page.keyboard.press('Escape');
        await expect(guia).toBeHidden();
        if (ancho < 1280) await expect(page.getByRole('main')).toBeFocused();
      });

      test('Cumplimiento conserva las celdas de hallazgos del grupo abierto', async ({ page }) => {
        const api = fork(servidor, { execArgv: ['--import', 'tsx'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
        try {
          const [puerto] = await Promise.race([
            once(api, 'message'),
            once(api, 'exit').then(([codigo]) => { throw new Error(`La API sintética terminó con código ${codigo}.`); }),
          ]);
          await page.route(/\/api\/v2\/(sesion|indicadores)(\?|$)/, async (ruta) => {
            const url = new URL(ruta.request().url());
            await ruta.fulfill({ response: await ruta.fetch({ url: `http://127.0.0.1:${puerto}${url.pathname.slice(4)}${url.search}` }) });
          });
          await abrir(page, '/cumplimiento?desde=2026-12-09&hasta=2026-12-11');
          const periodo = page.getByRole('form', { name: 'Período del informe' });
          const desde = periodo.getByRole('group', { name: 'Desde', exact: true });
          const hasta = periodo.getByRole('group', { name: 'Hasta (sin incluir)', exact: true });
          for (const fecha of [desde, hasta]) {
            await dentroDelAncho(fecha.getByRole('spinbutton'), fecha);
            await expect(fecha.getByRole('spinbutton', { name: 'año' })).toHaveValue('2026');
          }
          if (ancho === 320) {
            const filaDesde = (await desde.boundingBox())!;
            const filaHasta = (await hasta.boundingBox())!;
            expect(filaHasta.y).toBeGreaterThan(filaDesde.y + filaDesde.height);
            expect(filaHasta.width).toBeCloseTo(filaDesde.width, 0);
          }
          const titulo = page.getByRole('heading', { name: 'Cumplimiento', exact: true });
          await expect(titulo).toBeVisible();
          const desbordeTitulo = await titulo.evaluate((nodo) => {
            const caja = nodo.getBoundingClientRect();
            const texto = document.createRange();
            texto.selectNodeContents(nodo);
            return [...texto.getClientRects()].some(({ left, right }) => left < caja.left - 1 || right > caja.right + 1);
          });
          expect(desbordeTitulo).toBe(false);
          await page.getByRole('button', { name: /Empresa Ficticia.*Sistema A/ }).press('Enter');
          const tabla = page.getByRole('table', { name: 'Hallazgos por severidad' });
          await expect(tabla.getByRole('columnheader', { name: 'Abiertos y cerrados' })).toBeVisible();
          await expect(tabla.getByRole('rowheader')).toHaveCount(3);
          await capturar(page, tabla.getByRole('columnheader', { name: 'Abiertos y cerrados' }), 'cumplimiento-' + sufijo);
          const panel = page.locator('.cumplimiento-panel-contenido:visible');
          await dentroDelAncho(tabla, panel);
          await dentroDelAncho(tabla.locator('th, td, data'), panel);
        } finally {
          await page.unrouteAll({ behavior: 'ignoreErrors' });
          if (api.connected) api.disconnect();
        }
      });

      test('Auditar deja entera la fecha y consulta la noche elegida por teclado', async ({ page }) => {
        await abrir(page, '/auditar?noche=2026-12-10');
        const fecha = page.getByRole('group', { name: 'Inicio de la noche' });
        const segmentos = fecha.getByRole('spinbutton');
        await expect(segmentos).toHaveCount(3);
        await expect(segmentos.nth(0)).toHaveValue('10');
        await expect(segmentos.nth(1)).toHaveValue('12');
        await expect(segmentos.nth(2)).toHaveValue('2026');
        await page.getByText('Inicio de la noche', { exact: true }).click();
        await expect(segmentos.first()).toBeFocused();
        await capturar(page, fecha, 'auditar-fecha-' + sufijo);
        await dentroDelAncho(fecha, page.locator('.auditar-fecha'));
        await dentroDelAncho(segmentos, fecha);
        await page.keyboard.press('ArrowUp');
        await expect(segmentos.first()).toHaveValue('11');
        for (const posicion of [1, 2]) {
          await page.keyboard.press('Tab');
          await expect(segmentos.nth(posicion)).toBeFocused();
        }
        await page.keyboard.press('Tab');
        await expect(page.getByRole('button', { name: 'Consultar noche' })).toBeFocused();
        const elegida = '2026-12-11';
        const consulta = page.waitForRequest((peticion) => {
          const url = new URL(peticion.url());
          return url.pathname === '/api/riesgo' && url.searchParams.get('noche') === elegida;
        });
        await page.getByRole('button', { name: 'Consultar noche' }).press('Enter');
        await consulta;
      });
    });
  }
}
