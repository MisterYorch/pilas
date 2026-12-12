import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createApp } from '../../api/src/app.js';
import { openDatabase } from '../../api/src/database.js';
import { columnas, type Hoja } from '../../../packages/dominio/src/importacion/libro.js';
import { LibroExcel } from '../../../fixtures/sinteticos/guion-demo/libro.js';

// TMP-153 · Plan preventivo · próximas fechas, sobre la demo sintética y un Excel inventado.
test.use({ serviceWorkers: 'block' });

const script = fileURLToPath(new URL('../../../scripts/demo-sintetica.mjs', import.meta.url));
const capturas = process.env.PREVENTIVO_CAPTURAS;

async function libroQuincenal() {
  const libro = new LibroExcel();
  const filas: Record<Hoja, Record<string, string | number>[]> = {
    zonas: [], checklist: [], intervenciones: [],
    actividades: [
      {
        codigo: 'BOM-PRE-Q', empresa: 'Empresa Ficticia', sistema: 'Bombeo de drenaje',
        descripcion: 'Engrasar los rodamientos de las bombas', periodicidad_texto: 'Quincenal', periodicidad_dias: 15,
        turno: 'nocturno', duracion_min: 45, fuente_documento: 'Datos inventados · Plan preventivo de Pilas',
      },
      {
        codigo: 'EXT-PRE-Q', empresa: 'Otra empresa ficticia', sistema: 'Ventilación de prueba',
        descripcion: 'Revisar extractor de prueba', periodicidad_dias: 15,
      },
    ],
  };
  for (const nombre of Object.keys(filas) as Hoja[]) {
    const hoja = libro.addWorksheet(nombre);
    hoja.addRow(columnas[nombre]);
    for (const fila of filas[nombre]) hoja.addRow(columnas[nombre].map((columna) => fila[columna]));
  }
  return Buffer.from(await libro.xlsx.writeBuffer());
}

async function sinDesbordes(page: Page, anchos: number[]) {
  for (const width of anchos) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('heading', { level: 1, name: 'Plan preventivo · próximas fechas' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width} px`).toBe(width);
  }
}

// TMP-169 · Ningún rótulo se parte, «De dónde sale» ocupa todo el ancho de la tarjeta y no quedan huecos de más
// de 80 px entre bloques que van lado a lado (fecha y actividad; Sistema, Empresa y Turno).
// r2 · También la píldora de estado y cada fecha de la fila van en una línea, y ningún texto sale de su tarjeta.
// Los anchos de 160 y 195 son 320 y 390 al 200 %; `texto200` amplía solo el texto (1440 al 200 %).
async function sinHuecosNiCortes(page: Page, anchos: number[], { texto200 = false } = {}) {
  if (texto200) await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  for (const width of anchos) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.preventivo-fila').first()).toBeVisible();
    const medida = await page.evaluate(() => {
      const contenido = (el: Element) => {
        const rango = document.createRange();
        rango.selectNodeContents(el);
        return rango;
      };
      const lineas = (el: Element) => new Set([...contenido(el).getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top))).size;
      const hueco = (contenedor: Element) => {
        const cajas = [...contenedor.children].map((hijo) => ({ caja: hijo.getBoundingClientRect(), fin: contenido(hijo).getBoundingClientRect().bottom }));
        let mayor = 0;
        for (const a of cajas) for (const b of cajas) if (Math.abs(a.caja.top - b.caja.top) < 2) mayor = Math.max(mayor, Math.abs(a.fin - b.fin));
        return Math.round(mayor);
      };
      const filas = [...document.querySelectorAll('.preventivo-fila')];
      const rotulos = 'section.preventivo dt, .preventivo-fecha .ui-pastilla > span, .preventivo-fecha time';
      const tarjetas = [...document.querySelectorAll('.preventivo-fila, .preventivo-resumen > div')];
      return {
        partidos: [...document.querySelectorAll(rotulos)].filter((el) => lineas(el) > 1).map((el) => (el as HTMLElement).innerText),
        fuera: tarjetas.filter((t) => {
          const caja = t.getBoundingClientRect();
          return [...contenido(t).getClientRects()].some((q) => q.width > 1 && (q.left < caja.left - 1 || q.right > caja.right + 1));
        }).map((t) => (t as HTMLElement).innerText.slice(0, 40)),
        anchoCompleto: filas.every((fila) => fila.querySelector('.preventivo-origen')!.getBoundingClientRect().width === fila.querySelector('.preventivo-datos')!.getBoundingClientRect().width),
        mayorHueco: Math.max(...filas.flatMap((fila) => [hueco(fila), hueco(fila.querySelector('.preventivo-datos')!)])),
      };
    });
    expect(medida.partidos, `${width} px`).toEqual([]);
    expect(medida.fuera, `${width} px`).toEqual([]);
    expect(medida.anchoCompleto, `${width} px`).toBe(true);
    expect(medida.mayorHueco, `${width} px`).toBeLessThanOrEqual(80);
  }
  if (texto200) await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
}

// TMP-169 r2 · La opción elegida del período se distingue del carril y de su propio relleno con 3:1 o más.
async function contrasteSeleccion(page: Page) {
  return page.locator('.preventivo-periodo [role=radio][aria-checked=true] .pildora-segmento').evaluate((pildora) => {
    const rgb = (color: string) => (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luz = (c: number[]) => c.map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      .reduce((suma, v, i) => suma + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    const razon = (a: number[], b: number[]) => {
      const [x, y] = [luz(a), luz(b)].sort((m, n) => m - n);
      return (y! + 0.05) / (x! + 0.05);
    };
    const estilo = getComputedStyle(pildora);
    const perimetro = rgb(estilo.boxShadow);
    const carril = rgb(getComputedStyle(pildora.closest('.ui-segmentado')!).backgroundColor);
    return { carril: razon(perimetro, carril), relleno: razon(perimetro, rgb(estilo.backgroundColor)) };
  });
}

// TMP-169 r2 · Estado de vencimiento: la píldora dice solo «Vencida» y la fecha prevista va aparte, entera.
async function vencidaAparte(page: Page) {
  const fila = page.getByRole('region', { name: /^Semana 1 ·/ }).locator('.preventivo-fila[data-vencida]').first();
  await expect(fila.locator('.ui-pastilla')).toHaveText('Vencida');
  await expect(fila.locator('.preventivo-desde')).toHaveText(/^Desde el (\S+ \d+ \S+|\d\d\/\d\d\/\d{4})$/, { useInnerText: true });
  await expect(fila.locator('.preventivo-desde time')).toHaveAttribute('datetime', /^\d{4}-\d\d-\d\d$/);
}

async function capturar(page: Page, nombre: string) {
  if (!capturas) return;
  for (const [ancho, alto] of [[1280, 900], [390, 844]] as const) {
    await page.setViewportSize({ width: ancho, height: alto });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(capturas, `${nombre}-${ancho}.png`), fullPage: true, animations: 'disabled' });
    // Hueco bajo la sección hasta el siguiente contenido de la carcasa (regla de cero huecos grandes).
    const huecos = await page.evaluate(() => {
      const seccion = document.querySelector('section.preventivo')!.getBoundingClientRect();
      const filas = [...document.querySelectorAll('.preventivo-semanas > *, .preventivo-fila')].map((nodo) => nodo.getBoundingClientRect());
      const mayorEntreFilas = filas.slice(1).reduce((mayor, caja, i) => Math.max(mayor, caja.top - filas[i]!.bottom), 0);
      const pie = document.documentElement.scrollHeight - (seccion.bottom + window.scrollY);
      return { mayorEntreFilas: Math.round(mayorEntreFilas), bajoLaSeccion: Math.round(pie) };
    });
    test.info().annotations.push({ type: 'huecos', description: `${nombre}-${ancho}: ${JSON.stringify(huecos)}` });
  }
}

test('del Excel aplicado a las próximas fechas del plan preventivo, por semana y sin inventar fechas', async ({ page }) => {
  test.setTimeout(120_000);
  const salida = await mkdtemp(join(tmpdir(), 'pilas-preventivo-e2e-'));
  const evidenciasAnteriores = process.env.EVIDENCIAS_DIR;
  let servidor: ReturnType<typeof serve> | undefined;
  let db: ReturnType<typeof openDatabase> | undefined;
  try {
    const ruta = execFileSync(process.execPath, [script, '--salida', salida, '--ahora', new Date().toISOString()], { encoding: 'utf8' }).trim();
    const manifiesto = JSON.parse(await readFile(ruta, 'utf8')) as { base: string; evidencias: string };
    process.env.EVIDENCIAS_DIR = manifiesto.evidencias;
    db = openDatabase(manifiesto.base);
    const app = createApp(db);
    const dist = new URL('../dist/', import.meta.url);
    const ensayo = new Hono()
      .route('/api', app)
      .use('*', serveStatic({ root: fileURLToPath(dist) }))
      .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
    servidor = serve({ fetch: ensayo.fetch, hostname: '127.0.0.1', port: 0 });
    await once(servidor, 'listening');
    const direccion = servidor.address();
    if (!direccion || typeof direccion === 'string') throw new Error('El servidor de ensayo no tiene un puerto local.');
    const origen = `http://127.0.0.1:${direccion.port}`;
    if (capturas) await mkdir(capturas, { recursive: true });

    // 1. Importar: tras aplicar el plan, el enlace lleva a la sección.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${origen}/importar`);
    const [selector] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Seleccionar archivo' }).click(),
    ]);
    await selector.setFiles({ name: 'plan-preventivo-inventado.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: await libroQuincenal() });
    await expect(page.getByRole('heading', { name: 'Vista previa' })).toBeVisible();
    await page.getByRole('button', { name: /Aplicar 2 filas aptas/ }).click();
    await expect(page.getByRole('heading', { name: 'Importación aplicada' })).toBeVisible();
    await page.getByRole('link', { name: 'Plan preventivo · próximas fechas' }).click();
    await expect(page).toHaveURL(/\/preventivo$/);

    // 2. Rótulo, resumen y semanas.
    const pantalla = page.locator('section.preventivo');
    await expect(page.getByRole('heading', { level: 1, name: 'Plan preventivo · próximas fechas' })).toBeVisible();
    await expect(page.getByText('Fechas sugeridas; la ventana la asigna el operador.', { exact: true })).toBeVisible();
    await expect(pantalla.getByRole('heading', { level: 2, name: /^Semana \d/ })).toHaveCount(8);
    const semana1 = page.getByRole('region', { name: /^Semana 1 ·/ });
    const anual = semana1.getByRole('listitem').filter({ hasText: 'Cambiar los sellos mecánicos de las bombas' });
    await expect(anual.locator('.ui-pastilla')).toHaveText('Vencida');
    await expect(anual.locator('.preventivo-desde')).toHaveText(/^Desde el \S+ \d+ \S+$/, { useInnerText: true });
    await expect(anual.getByText(/\d+\sciclos? sin hacer \(\d+\sd[ií]as? de atraso\)\. Reprogramación sugerida para esta fecha\./)).toBeVisible();
    await expect(anual.getByText(/Última intervención validada \(IOT-BOM-PRE-A, noche del /)).toBeVisible();
    await expect(anual.getByText(/De noche, desde las 23:00 hasta las 06:00 del .* \(7\sh\)\./)).toBeVisible();
    await expect(anual.getByText('Pasa la apertura del servicio.')).toBeVisible();
    const quincenal = semana1.getByRole('listitem').filter({ hasText: 'Engrasar los rodamientos de las bombas' });
    await expect(quincenal.getByText(/^Inicio del plan \(.*\), todavía sin ejecución validada en Pilas, cada 15\sdías\. Plan: Quincenal, 15\sdías\.$/)).toBeVisible();
    await expect(quincenal.getByText('Bombeo de drenaje', { exact: true })).toBeVisible();
    await expect(quincenal.getByText('Empresa Ficticia', { exact: true })).toBeVisible();
    await expect(quincenal.getByText('Primera fecha sugerida', { exact: true })).toBeVisible();
    await expect(pantalla.getByText(/Última intervención validada \(IOT-BOM-PRE-M, noche del .*\), cada mes\./).first()).toBeVisible();
    await expect(pantalla.getByText(/cada 3\smeses\./).first()).toBeVisible();
    await expect(pantalla.getByText(/cada 6\smeses\./).first()).toBeVisible();
    const sin = page.getByRole('region', { name: 'Sin periodicidad numérica' });
    await expect(sin.getByText('Texto del plan: «Según lluvias»')).toBeVisible();
    await expect(sin.getByText('Desazolvar el cárcamo tras lluvias fuertes')).toBeVisible();
    const vencidas = Number(await pantalla.getByRole('definition').first().textContent());
    expect(vencidas).toBeGreaterThanOrEqual(1);

    // 3. Período en la dirección.
    await page.getByRole('radio', { name: '4 semanas' }).click();
    await expect(page).toHaveURL(/semanas=4/);
    await expect(pantalla.getByRole('heading', { level: 2, name: /^Semana \d/ })).toHaveCount(4);
    await page.getByRole('radio', { name: '8 semanas' }).click();
    await expect(pantalla.getByRole('heading', { level: 2, name: /^Semana \d/ })).toHaveCount(8);

    // 4. Reflujo: 320 (1280 al 400 %), 390, 640 (1280 al 200 %) y 1280.
    await sinDesbordes(page, [320, 390, 640, 1280]);
    await sinHuecosNiCortes(page, [160, 195, 390, 768, 1024, 1280]);
    await sinHuecosNiCortes(page, [1440], { texto200: true });
    for (const ancho of [1280, 768, 195, 160]) {
      await page.setViewportSize({ width: ancho, height: 900 });
      await vencidaAparte(page);
    }
    // Con menos de 16 rem: rótulos compactos y fechas dd/mm/aaaa.
    await expect(pantalla.locator('.preventivo-resumen dt').last()).toHaveText('Actividades', { useInnerText: true });
    await expect(pantalla.locator('.preventivo-dia').first()).toHaveText(/^\d\d\/\d\d\/\d{4}$/, { useInnerText: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const [lado, valor] of Object.entries(await contrasteSeleccion(page))) expect(valor, `claro, ${lado}`).toBeGreaterThanOrEqual(3);
    await capturar(page, 'preventivo-claro');

    // 5. Más lleva a la sección.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${origen}/trabajos`);
    await page.getByRole('navigation', { name: 'Principal' }).getByRole('button', { name: 'Más', exact: true }).click();
    const mas = page.getByRole('dialog', { name: 'Más destinos' });
    await mas.getByRole('link', { name: /^Plan preventivo/ }).click();
    await expect(page).toHaveURL(/\/preventivo$/);
    await expect(page.getByText('Fechas sugeridas; la ventana la asigna el operador.', { exact: true })).toBeVisible();

    // 6. Túnel: mismo contenido y sin desbordes.
    await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    await vencidaAparte(page);
    await sinDesbordes(page, [320, 390, 1280]);
    await sinHuecosNiCortes(page, [160, 195, 390, 768, 1024, 1280]);
    await sinHuecosNiCortes(page, [1440], { texto200: true });
    for (const ancho of [1280, 768, 195, 160]) {
      await page.setViewportSize({ width: ancho, height: 900 });
      await vencidaAparte(page);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const [lado, valor] of Object.entries(await contrasteSeleccion(page))) expect(valor, `Túnel, ${lado}`).toBeGreaterThanOrEqual(3);
    // Túnel: 44 px en tableta y escritorio y 56 solo en el teléfono (SISTEMA-DE-DISENO, TMP-169).
    const periodo = page.getByRole('radiogroup', { name: 'Período' });
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const radio of await periodo.getByRole('radio').all()) {
      expect((await radio.boundingBox())?.height).toBeCloseTo(44, 0);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const radio of await periodo.getByRole('radio').all()) {
      expect((await radio.boundingBox())?.height).toBeGreaterThanOrEqual(56);
    }
    await capturar(page, 'preventivo-tunel');

    // 7. El cambio de rol oculta las filas anteriores antes de recibir la nueva respuesta.
    await page.setViewportSize({ width: 1280, height: 900 });
    const ajenas = pantalla.getByText('Revisar extractor de prueba', { exact: true });
    await expect(ajenas.first()).toBeVisible();
    let responder!: () => void;
    const espera = new Promise<void>((resolver) => { responder = resolver; });
    await page.route('**/api/v2/preventivo?*', async (route) => {
      if (route.request().headers()['x-actor-id'] === 'mantenedor') await espera;
      await route.continue();
    });
    try {
      await page.locator('button.chip-rol').click();
      await page.getByRole('menuitemradio', { name: 'Mantenedor', exact: true }).click();
      await expect(pantalla.getByRole('status')).toHaveText('Calculando las próximas fechas…');
      await expect(pantalla.locator('.preventivo-estado-fila .pilas-rieles')).toBeVisible();
      await expect(ajenas).toHaveCount(0);
    } finally {
      responder();
    }
    await expect(pantalla.getByRole('status')).toContainText('Solo las actividades de tu empresa.');
    await expect(pantalla.locator('.preventivo-estado-fila .pilas-rieles')).toHaveCount(0);
    await expect(ajenas).toHaveCount(0);

    // 8. TMP-169 r2 · Con un 503 sintético, «Volver a consultar» mide 44 en Túnel de tableta y escritorio.
    await page.unroute('**/api/v2/preventivo?*');
    await page.route('**/api/v2/preventivo?*', (route) => route.fulfill({ status: 503, json: { error: { codigo: 'REINTENTAR' } } }));
    await page.reload();
    const reintento = pantalla.getByRole('button', { name: 'Volver a consultar' });
    for (const ancho of [721, 1280]) {
      await page.setViewportSize({ width: ancho, height: 900 });
      await expect(reintento).toBeVisible();
      expect((await reintento.boundingBox())?.height, `${ancho} px`).toBeGreaterThanOrEqual(44);
    }
  } finally {
    await page.close();
    if (servidor) await new Promise((listo) => servidor!.close(listo));
    db?.close();
    if (evidenciasAnteriores === undefined) delete process.env.EVIDENCIAS_DIR;
    else process.env.EVIDENCIAS_DIR = evidenciasAnteriores;
    await rm(salida, { recursive: true, force: true });
  }
});
