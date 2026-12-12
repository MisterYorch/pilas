import { chromium, expect, test, type Page } from '@playwright/test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generar, NOCHE } from './fixtures/tablero-medidas.js';

const VENTANAS = [[320, 640], [390, 844], [768, 900], [1024, 768], [1280, 900]] as const;
const trabajos = generar(36, 'Reporte semanal sintético');
const carga = {
  id: '00000000-0000-4000-8000-000000000100', aplicadoEn: '2026-12-11T03:00:00.000Z',
  desde: NOCHE, hasta: '2026-12-17', empresas: [...new Set(trabajos.map(({ empresa }) => empresa))],
  nuevos: trabajos.map(({ id }) => id), actualizados: [],
};
const cargaAnterior = { ...carga, id: '00000000-0000-4000-8000-000000000101', desde: '2026-12-03', hasta: NOCHE };

async function medirEnlace(page: Page) {
  const enlace = page.getByRole('link', { name: 'Importar reporte semanal' });
  await expect(enlace).toHaveCount(1);
  await expect(enlace.locator('span:visible')).toHaveCount(1);
  return enlace.evaluate((nodo) => {
    const { left, top, right, bottom } = nodo.getBoundingClientRect();
    const centro = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    const rejilla = document.querySelector('.tb-tablero')?.getBoundingClientRect();
    const primera = document.querySelector('.tb-tarjeta')?.getBoundingClientRect().top ?? null;
    const primeraFin = document.querySelector('.tb-tarjeta')?.getBoundingClientRect().bottom ?? null;
    const panel = document.querySelector('.tb-tablero-desplazable')?.getBoundingClientRect();
    const enCurso = document.querySelector('.en-curso')?.getBoundingClientRect();
    const dock = document.querySelector('.navegacion[data-fija]')?.getBoundingClientRect();
    return {
      enCabecera: Boolean(nodo.closest('.tb-cabecera')),
      primeraPantalla: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight && scrollY === 0,
      pulsable: nodo.contains(centro),
      centro: centro?.className ?? null,
      caja: { left, top, right, bottom }, ventana: [innerWidth, innerHeight], primera, primeraFin,
      margenPanel: panel ? Math.round(innerHeight - panel.bottom) : null,
      capas: { enCurso: enCurso?.top, altoEnCurso: enCurso?.height, dock: dock?.top },
      antesDeRejilla: rejilla === undefined || bottom <= rejilla.top,
    };
  });
}

test('la acción rotulada y la última carga quedan en cabecera con zoom de pestaña', async ({ baseURL }, info) => {
  test.setTimeout(180_000);
  const extension = await mkdtemp(join(tmpdir(), 'pilas-zoom-'));
  try {
    // Emulación de DPR o zoom táctil no activa los breakpoints como el zoom de pestaña.
    await writeFile(join(extension, 'manifest.json'), JSON.stringify({
      manifest_version: 3, name: 'Zoom de pestaña para pruebas de Pilas', version: '1.0',
      background: { service_worker: 'zoom.js' }, permissions: ['tabs'],
    }));
    await writeFile(join(extension, 'zoom.js'), 'chrome.runtime.onInstalled.addListener(() => {});');
    const contexto = await chromium.launchPersistentContext('', {
      channel: 'chromium', reducedMotion: 'reduce',
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    try {
      const trabajador = contexto.serviceWorkers()[0] ?? await contexto.waitForEvent('serviceworker');
      const page = contexto.pages()[0]!;
      const cdp = await contexto.newCDPSession(page);
      let poblado = false;
      await page.route(/\/api\/v2\/tablero(?:\?|$)/, (ruta) => ruta.fulfill({
        json: { desde: NOCHE, hasta: carga.hasta, rol: 'supervisor', generadoEn: carga.aplicadoEn, trabajos: poblado ? trabajos : [] },
      }));
      await page.route('**/api/v2/tablero/ultima-carga**', (ruta) => {
        const id = new URL(ruta.request().url()).searchParams.get('importacion');
        return ruta.fulfill({ json: { hayTrabajos: poblado, carga: poblado ? (id === cargaAnterior.id ? cargaAnterior : carga) : null } });
      });
      await page.route('**/api/noche?**', (ruta) => ruta.fulfill({ status: 404 }));
      await page.goto(`${baseURL}/trabajos`);
      const resultados: Array<Awaited<ReturnType<typeof medirEnlace>> & { caso: string }> = [];

      for (const [width, height] of VENTANAS) {
        await page.setViewportSize({ width, height });
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: width <= 390 });
        for (const modo of ['claro', 'tunel'] as const) {
          await page.evaluate((tema) => {
            sessionStorage.setItem('ventana-segura:modo-tunel', tema === 'tunel' ? 'si' : 'no');
          }, modo);
          for (const zoom of [1, 2]) {
            await trabajador.evaluate(async ({ factor, origen }) => {
              const chrome = (globalThis as unknown as {
                chrome: { tabs: { query: (filtro: object) => Promise<Array<{ url?: string; id: number }>>;
                  setZoom: (id: number, zoom: number) => Promise<void> } };
              }).chrome;
              const tab = (await chrome.tabs.query({})).find(({ url }) => url?.startsWith(origen));
              if (!tab) throw new Error('No se encontró la pestaña del Tablero.');
              await chrome.tabs.setZoom(tab.id, factor);
            }, { factor: zoom, origen: baseURL! });
            await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBeCloseTo(zoom, 1);
            for (const estado of ['vacio', 'poblado', 'filtrado'] as const) {
              await test.step(`${width}px · ${modo} · ${zoom * 100}% · ${estado}`, async () => {
                poblado = estado !== 'vacio';
                const filtros = estado === 'filtrado' ? `&importada=${cargaAnterior.id}&f.empresa=Empresa+sin+resultados` : '';
                await page.goto(`${baseURL}/trabajos?vista=tablero&seccion=todos${filtros}`);
                await expect.poll(() => page.locator('html').getAttribute('data-modo')).toBe(modo === 'tunel' ? 'tunel' : null);
                if (estado === 'poblado') await expect(page.locator('.tb-tarjeta').first()).toBeVisible();
                if (estado === 'filtrado') {
                  await expect(page.getByText('Ningún trabajo cumple estos filtros.')).toBeVisible();
                  await expect(page.locator('[data-carga-resaltada]')).toHaveAttribute('data-carga-resaltada', cargaAnterior.id);
                }
                if (estado === 'vacio') await expect(page.getByText('Importa el reporte semanal para empezar.')).toBeVisible();
                const resumen = page.locator('.tb-cabecera [data-ultima-carga]');
                if (poblado) {
                  await expect(resumen).toHaveAttribute('data-ultima-carga', carga.id);
                  await expect(resumen.locator('summary')).toContainText('5 empresas');
                }
                else await expect(resumen).toHaveCount(0);
                await page.evaluate(() => document.fonts.ready.then(() => undefined));
                const medidas = await medirEnlace(page);
                const caso = `${estado}-${width}-${modo}-${zoom * 100}`;
                resultados.push({ caso, ...medidas });
                expect(medidas.ventana[0]).toBeCloseTo(width / zoom, 0);
                expect.soft(medidas, JSON.stringify(medidas)).toMatchObject({
                  enCabecera: true, primeraPantalla: true, pulsable: true, antesDeRejilla: true,
                });
                if (estado === 'poblado') {
                  if (zoom === 1 && width <= 390) {
                    // TABLERO-r4: ≤ 200 a 320 y ≤ 230 a 390. r3: a 320 en Túnel el techo geométrico con la última carga es
                    // carcasa 52 + Importar 56 + fila del resumen 56 (objetivo de Túnel, P2-2) + modos 56 + 4 de hueco = 224.
                    // r4 (dictamen r3): el 224 vale solo con la última carga presente a 320 en Túnel; sin carga y en claro,
                    // 200, y a 390, 230. Además la primera tarjeta termina por encima de la barra inferior al entrar.
                    const limite = width === 320 ? (modo === 'tunel' ? 224 : 200) : 230;
                    expect.soft(medidas.primera, caso).toBeLessThanOrEqual(limite);
                    expect.soft(medidas.capas.dock, caso).toBeDefined();
                    expect.soft(medidas.primeraFin ?? Infinity, caso).toBeLessThanOrEqual(medidas.capas.dock ?? -Infinity);
                  }
                  // r3 P2-2: con puntero táctil, el desplegable mide el objetivo del modo (56 en Túnel hasta 720 px CSS).
                  const mando = await resumen.locator('summary').evaluate((nodo) => nodo.getBoundingClientRect().height);
                  if (width <= 390) expect.soft(mando, caso).toBeGreaterThanOrEqual(modo === 'tunel' && width / zoom <= 720 ? 56 : 44);
                  // r3 P1-1: cada línea del resumen y su mando reciben el toque en su centro (nada fijo encima).
                  const lineas = await resumen.locator('summary').evaluate((nodo) => {
                    const salida: Array<{ texto: string; visible: boolean }> = [];
                    const textos = document.createTreeWalker(nodo, NodeFilter.SHOW_TEXT);
                    while (textos.nextNode()) {
                      const rango = document.createRange();
                      rango.selectNodeContents(textos.currentNode);
                      for (const { x, y, width: ancho, height: alto } of Array.from(rango.getClientRects())) {
                        salida.push({ texto: textos.currentNode.textContent ?? '', visible: nodo.contains(document.elementFromPoint(x + ancho / 2, y + alto / 2)) });
                      }
                    }
                    return salida;
                  });
                  expect.soft(lineas.length, caso).toBeGreaterThan(0);
                  expect.soft(lineas.filter(({ visible }) => !visible), caso).toEqual([]);
                  if (zoom === 1 && width === 1280) {
                    expect.soft(medidas.margenPanel, caso).toBeGreaterThanOrEqual(8);
                    expect.soft(medidas.margenPanel, caso).toBeLessThanOrEqual(9);
                  }
                  const antesDeRejilla = await resumen.evaluate((nodo) => {
                    const panel = document.querySelector('.tb-tablero')!;
                    return nodo.getBoundingClientRect().bottom <= panel.getBoundingClientRect().top;
                  });
                  expect(antesDeRejilla).toBe(true);
                  if (zoom === 1 && (width === 1280 || width === 390)) {
                    const path = info.outputPath(`${caso}.png`);
                    await page.screenshot({ path });
                    await info.attach(caso, { path });
                  }
                }
              });
            }
          }
        }
      }
      await test.step('la carga anterior conserva el encuadre explícito sin marcar los trabajos movidos', async () => {
        await page.goto(`${baseURL}/trabajos?importada=${cargaAnterior.id}&vista=tablero&seccion=todos&desde=${NOCHE}&hasta=${carga.hasta}`);
        await expect(page.locator('.tb-tarjeta').first()).toBeVisible();
        await expect(page.locator('[data-carga-resaltada]')).toContainText('Ningún trabajo de la carga aparece en esta vista.');
        await expect(page.locator('.tb-tarjeta[data-carga]')).toHaveCount(0);
        await expect(page.locator('[data-ultima-carga]')).toHaveAttribute('data-ultima-carga', carga.id);
      });
      const path = info.outputPath('medidas.json');
      await writeFile(path, JSON.stringify(resultados, null, 2));
      await info.attach('medidas', { path });
    } finally {
      await contexto.close();
    }
  } finally {
    await rm(extension, { recursive: true, force: true });
  }
});
