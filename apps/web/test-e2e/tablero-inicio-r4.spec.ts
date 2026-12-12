import { chromium, expect, test, type Locator, type Page } from '@playwright/test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generar, NOCHE } from './fixtures/tablero-medidas.js';

/*
 * TABLERO-INICIO r4 (TMP-156), dictamen NO-GO de r3. Solo datos sintéticos servidos con page.route.
 * - P1-1: un reporte de una sola empresa con un nombre de 74 caracteres no baja el resumen bajo la barra a 320 px al
 *   200 % en Túnel; el nombre entero se lee dentro del desplegable, que se abre con toque y con teclado.
 * - P2-1: a esa escala la marca «Datos inventados» queda por encima de la barra al entrar, y Secciones, Filtro y Vista
 *   reciben el toque en su centro sin solaparse.
 * - P2-2: desde 1000 px la cabecera interna de Tablero y Lista no pasa de dos filas, sin la fila propia de herramientas.
 */

const NOMBRE_LARGO = 'Consorcio Sintético de Mantenimiento Ferroviario y Señalización Andes S.A.';
const trabajos = generar(36, 'Datos inventados · Reporte semanal sintético');
const cargaDe = (empresas: string[]) => ({
  id: '00000000-0000-4000-8000-000000000200', aplicadoEn: '2026-12-11T03:00:00.000Z',
  desde: NOCHE, hasta: '2026-12-17', empresas, nuevos: [], actualizados: [],
});

async function servir(page: Page, empresas: string[]) {
  const carga = cargaDe(empresas);
  await page.route(/\/api\/v2\/tablero(?:\?|$)/, (ruta) => ruta.fulfill({
    json: { desde: NOCHE, hasta: carga.hasta, rol: 'supervisor', generadoEn: carga.aplicadoEn, trabajos },
  }));
  await page.route('**/api/v2/tablero/ultima-carga**', (ruta) => ruta.fulfill({ json: { hayTrabajos: true, carga } }));
  await page.route('**/api/noche?**', (ruta) => ruta.fulfill({ status: 404 }));
}

/** Cada renglón de texto del nodo recibe el toque en su centro y termina por encima de la barra fija. */
async function renglones(nodo: Locator) {
  return nodo.evaluate((elemento) => {
    const barra = document.querySelector('.navegacion[data-fija]')?.getBoundingClientRect().top ?? innerHeight;
    const salida: Array<{ texto: string; arriba: number; abajo: number; visible: boolean }> = [];
    const textos = document.createTreeWalker(elemento, NodeFilter.SHOW_TEXT);
    while (textos.nextNode()) {
      const rango = document.createRange();
      rango.selectNodeContents(textos.currentNode);
      for (const { x, y, width, height } of Array.from(rango.getClientRects())) {
        if (!width) continue;
        const tocado = document.elementFromPoint(x + width / 2, y + height / 2);
        salida.push({ texto: textos.currentNode.textContent ?? '', arriba: y, abajo: y + height, visible: elemento.contains(tocado) && y + height <= barra });
      }
    }
    return salida;
  });
}

async function cajaPulsable(nodo: Locator) {
  return nodo.evaluate((elemento) => {
    const { left, top, right, bottom, height } = elemento.getBoundingClientRect();
    const barra = document.querySelector('.navegacion[data-fija]')?.getBoundingClientRect().top ?? innerHeight;
    return { left, top, right, bottom, height, barra, pulsable: elemento.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2)) };
  });
}

test('320 px al 200 % en Túnel: empresa única de nombre largo, marca antes de la barra y mandos sin solape', async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  expect(NOMBRE_LARGO).toHaveLength(74);
  const extension = await mkdtemp(join(tmpdir(), 'pilas-zoom-r4-'));
  try {
    // Zoom de pestaña real: la emulación de DPR no activa los puntos de corte igual.
    await writeFile(join(extension, 'manifest.json'), JSON.stringify({
      manifest_version: 3, name: 'Zoom de pestaña para pruebas de Pilas', version: '1.0',
      background: { service_worker: 'zoom.js' }, permissions: ['tabs'],
    }));
    await writeFile(join(extension, 'zoom.js'), 'chrome.runtime.onInstalled.addListener(() => {});');
    const contexto = await chromium.launchPersistentContext('', {
      channel: 'chromium', reducedMotion: 'reduce', hasTouch: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    try {
      const trabajador = contexto.serviceWorkers()[0] ?? await contexto.waitForEvent('serviceworker');
      const page = contexto.pages()[0]!;
      const cdp = await contexto.newCDPSession(page);
      await page.setViewportSize({ width: 320, height: 640 });
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
      const medidas: Record<string, unknown> = {};
      for (const [caso, empresas] of [['una', [NOMBRE_LARGO]], ['cinco', [...new Set(trabajos.map(({ empresa }) => empresa))]]] as const) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await servir(page, [...empresas]);
        await page.goto(`${baseURL}/`);
        await page.evaluate(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
        await trabajador.evaluate(async ({ origen }) => {
          const chrome = (globalThis as unknown as {
            chrome: { tabs: { query: (filtro: object) => Promise<Array<{ url?: string; id: number }>>;
              setZoom: (id: number, zoom: number) => Promise<void> } };
          }).chrome;
          const tab = (await chrome.tabs.query({})).find(({ url }) => url?.startsWith(origen));
          if (!tab) throw new Error('No se encontró la pestaña del Tablero.');
          await chrome.tabs.setZoom(tab.id, 2);
        }, { origen: baseURL! });
        await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBeCloseTo(2, 1);
        await page.goto(`${baseURL}/trabajos`);
        await expect.poll(() => page.locator('html').getAttribute('data-modo')).toBe('tunel');
        await expect(page.locator('.tb-tarjeta').first()).toBeAttached();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        expect(await page.evaluate(() => innerWidth)).toBeCloseTo(160, 0);

        // P1-1: el resumen solo cuenta las empresas y todas sus líneas quedan sobre la barra.
        const detalle = page.locator('.tb-cabecera details[data-ultima-carga]');
        const resumen = detalle.locator('summary');
        await expect(resumen).toHaveText(new RegExp(`^Última carga .+ · ${caso === 'una' ? '1 empresa' : '5 empresas'}$`));
        const lineas = await renglones(resumen);
        expect(lineas.length).toBeGreaterThan(0);
        expect(lineas.filter(({ visible }) => !visible), caso).toEqual([]);

        // P2-1: la marca de datos de muestra, al entrar y sin desplazar, recibe el toque por encima de la barra.
        const marca = page.locator('.tb-cabecera .tb-marca-inventados');
        const cajaMarca = await cajaPulsable(marca);
        expect(await page.evaluate(() => scrollY)).toBe(0);
        expect(cajaMarca.pulsable, JSON.stringify(cajaMarca)).toBe(true);
        expect(cajaMarca.bottom).toBeLessThanOrEqual(cajaMarca.barra);
        expect((await renglones(page.locator('.tb-cabecera #tb-titulo'))).every(({ visible }) => visible)).toBe(true);

        // P1-1: con toque se abre y el nombre se lee entero, por encima de la barra, desplazando la página.
        await resumen.tap();
        await expect(detalle).toHaveAttribute('open', '');
        const elementos = detalle.locator('li');
        await expect(elementos).toHaveCount(empresas.length);
        const primero = elementos.first();
        await expect(primero).toHaveText(empresas[0]);
        await primero.evaluate((nodo) => nodo.scrollIntoView({ block: 'center' }));
        const lineasNombre = await renglones(primero);
        expect(lineasNombre.filter(({ visible }) => !visible), `${caso} nombre`).toEqual([]);
        if (caso === 'una') {
          const path = info.outputPath('empresa-unica-abierta-320-tunel-200.png');
          await page.screenshot({ path });
          await info.attach('empresa-unica-abierta', { path });
        }
        await page.evaluate(() => scrollTo(0, 0));
        await resumen.tap();
        await expect(detalle).not.toHaveAttribute('open', '');

        // Con teclado: Enter abre y vuelve a cerrar.
        await resumen.focus();
        await page.keyboard.press('Enter');
        await expect(detalle).toHaveAttribute('open', '');
        await expect(primero).toHaveText(empresas[0]);
        await page.keyboard.press('Enter');
        await expect(detalle).not.toHaveAttribute('open', '');

        // P2-1: Secciones, Filtro y Vista, acercados con scroll, reciben el toque en su centro y no se solapan.
        const mandos = [
          page.locator('.tb-cabecera .tb-boton-secciones'),
          page.getByRole('button', { name: /^Filtro/ }),
          page.getByRole('button', { name: /^Vista/ }),
        ];
        const cajas = [];
        for (const mando of mandos) {
          await mando.evaluate((nodo) => nodo.scrollIntoView({ block: 'center' }));
          const caja = await cajaPulsable(mando);
          expect(caja.pulsable, JSON.stringify(caja)).toBe(true);
          expect(caja.height).toBeGreaterThanOrEqual(56);
          cajas.push(await mando.evaluate((nodo) => {
            const { left, top, right, bottom } = nodo.getBoundingClientRect();
            return { left, top: top + scrollY, right, bottom: bottom + scrollY };
          }));
        }
        for (let i = 0; i < cajas.length; i++) {
          for (let j = i + 1; j < cajas.length; j++) {
            const [a, b] = [cajas[i]!, cajas[j]!];
            const solapan = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
            expect(solapan, `${caso} mandos ${i} y ${j}: ${JSON.stringify([a, b])}`).toBe(false);
          }
        }
        medidas[caso] = { lineas, lineasNombre, marca: cajaMarca, mandos: cajas };
        await trabajador.evaluate(async ({ origen }) => {
          const chrome = (globalThis as unknown as {
            chrome: { tabs: { query: (filtro: object) => Promise<Array<{ url?: string; id: number }>>;
              setZoom: (id: number, zoom: number) => Promise<void> } };
          }).chrome;
          const tab = (await chrome.tabs.query({})).find(({ url }) => url?.startsWith(origen));
          if (tab) await chrome.tabs.setZoom(tab.id, 1);
        }, { origen: baseURL! });
      }
      const path = info.outputPath('medidas-320-200.json');
      await writeFile(path, JSON.stringify(medidas, null, 2));
      await info.attach('medidas-320-200', { path });
    } finally {
      await contexto.close();
    }
  } finally {
    await rm(extension, { recursive: true, force: true });
  }
});

test('desde 1000 px la cabecera interna de Tablero y Lista no pasa de dos filas en Túnel', async ({ page }, info) => {
  test.setTimeout(120_000);
  await servir(page, ['Empresa Vía', 'Empresa Señales']);
  await page.goto('/');
  await page.evaluate(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
  const medidas: object[] = [];
  for (const plegado of [false, true]) {
    await page.evaluate((valor) => {
      if (valor) localStorage.setItem('pilas:tablero:lateral', 'plegado');
      else localStorage.removeItem('pilas:tablero:lateral');
    }, plegado);
    for (const vista of ['tablero', 'lista'] as const) {
      for (const width of [1000, 1024, 1100, 1160, 1200, 1230, 1280, 1366, 1440, 1600]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/trabajos?vista=${vista}`);
        await expect.poll(() => page.locator('html').getAttribute('data-modo')).toBe('tunel');
        await expect(page.locator('.tb-cabecera [data-ultima-carga]')).toBeVisible();
        await expect(page.locator('.tb-cabecera .tb-importar-boton')).toHaveAccessibleName('Importar reporte semanal');
        await expect(page.locator('.tb-cabecera .tb-importar-largo')).toBeVisible();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const caso = `${plegado ? 'plegado' : 'lateral'}-${vista}-${width}`;
        const medida = await page.locator('.tb-cabecera').evaluate((cabecera) => {
          const visibles = Array.from(cabecera.querySelectorAll<HTMLElement>(
            '.tb-plegar, .tb-boton-secciones, #tb-titulo, .tb-marca-inventados, .tb-importar-boton, [data-ultima-carga], .tb-alta, .tb-vista-guardada, .tb-opciones .tb-boton, .tb-segmentado, .tb-flechas-columnas',
          )).filter((nodo) => nodo.getClientRects().length > 0);
          const cajas = visibles.map((nodo) => {
            const { top, bottom, height } = nodo.getBoundingClientRect();
            return { clase: nodo.className, top, bottom, height, centro: (top + bottom) / 2 };
          });
          // Una fila nueva empieza cuando un control arranca por debajo del final de todos los de la fila anterior.
          const filas: Array<{ top: number; bottom: number }> = [];
          for (const caja of [...cajas].sort((a, b) => a.top - b.top)) {
            const fila = filas.find((f) => caja.top < f.bottom - 1);
            if (fila) fila.bottom = Math.max(fila.bottom, caja.bottom);
            else filas.push({ top: caja.top, bottom: caja.bottom });
          }
          const controles = Array.from(cabecera.querySelectorAll<HTMLElement>('a.tb-boton, button, summary, .tb-segmento > span'))
            .filter((nodo) => nodo.getClientRects().length > 0)
            .map((nodo) => nodo.getBoundingClientRect().height);
          return {
            alto: cabecera.getBoundingClientRect().height, filas: filas.length, mayorControl: Math.max(...controles),
            baseHerramientas: getComputedStyle(cabecera.querySelector('.tb-herramientas')!).flexBasis, cajas,
          };
        });
        medidas.push({ caso, ...medida });
        expect.soft(medida.baseHerramientas, caso).not.toBe('100%');
        expect.soft(medida.filas, caso).toBeLessThanOrEqual(2);
        expect.soft(medida.alto, caso).toBeLessThanOrEqual(2 * 44 + 8);
        expect.soft(medida.mayorControl, caso).toBeLessThanOrEqual(44);
        // Los controles compactos conservan su nombre accesible.
        await expect.soft(page.getByRole('button', { name: /^Filtro/ })).toBeVisible();
        await expect.soft(page.getByRole('button', { name: /^Vista/ })).toBeVisible();
        await expect.soft(page.getByRole('link', { name: 'Nuevo trabajo', exact: true }).first()).toBeVisible();
        for (const nombre of ['Lista', 'Tablero', 'Línea']) {
          await expect.soft(page.getByRole('radio', { name: nombre, exact: true })).toBeAttached();
        }
        if (width === 1000 || width === 1280) {
          const path = info.outputPath(`${caso}.png`);
          await page.screenshot({ path, clip: { x: 0, y: 0, width, height: 360 } });
          await info.attach(caso, { path });
        }
      }
    }
  }
  const path = info.outputPath('medidas-cabecera-escritorio.json');
  await writeFile(path, JSON.stringify(medidas, null, 2));
  await info.attach('medidas-cabecera-escritorio', { path });
});
