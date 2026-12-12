import { test, expect, type Locator, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { generar, medirColumnas, montarApi, NOCHE, tunel } from './fixtures/tablero-medidas.js';

// Las migas, el alta y las vistas guardadas ocupan sitio sobre el tablero de TMP-123.
const MEDIDAS_MOVIL = [[390, 844, 230], [320, 640, 200]] as const;

/*
 * CRITICA-FIX-A (TMP-105): medidas del inicio «Trabajos» en los anchos del pase de 60 s.
 * - 1280 × 900 y 1280 × 720 (proyector): tres columnas enteras y la pista de la cuarta, barra horizontal a la vista y
 *   la columna «Entregada» completa (CRITICA-UX P1-1).
 * - 390 × 844 y 320 × 640: la primera tarjeta queda en la primera pantalla, con el alta y las vistas guardadas en Secciones, en claro y en Túnel.
 * - El nombre accesible de filas, tarjetas y enlaces laterales contiene su texto visible (A11Y P1-1 y P1-2).
 * - La marca «Datos inventados» se ve en la cabecera de Lista y Tablero cuando los datos lo son (REV-DEMO-SINTETICA).
 * Datos sintéticos servidos con page.route, como en tablero.spec.ts.
 */

async function capturar(page: Page, nombre: string) {
  const carpeta = process.env.TABLERO_CAPTURAS;
  if (!carpeta) return;
  await mkdir(carpeta, { recursive: true });
  await page.screenshot({ path: `${carpeta}/${nombre}.png` });
}

/** Palabras del texto visible (sin lo oculto ni lo marcado aria-hidden), en orden. */
async function palabrasVisibles(elemento: Locator): Promise<string[]> {
  return elemento.evaluate((raiz) => {
    const partes: string[] = [];
    const recorrer = (nodo: Node) => {
      if (nodo.nodeType === Node.TEXT_NODE) {
        partes.push(nodo.textContent ?? '');
        return;
      }
      if (!(nodo instanceof HTMLElement || nodo instanceof SVGElement)) return;
      if (nodo.getAttribute('aria-hidden') === 'true' || nodo.classList.contains('visualmente-oculto')) return;
      const estilo = getComputedStyle(nodo);
      if (estilo.display === 'none' || estilo.visibility === 'hidden') return;
      for (const hijo of nodo.childNodes) recorrer(hijo);
      partes.push(' ');
    };
    recorrer(raiz);
    return partes.join('').split(/\s+/).map((p) => p.replace(/[.,:;·]/g, '')).filter(Boolean);
  });
}

/** r2 P1-1: la página entera no se desplaza de lado (el documento no es más ancho que su área útil). */
async function sinDesbordeLateral(page: Page) {
  const { documento, cliente } = await page.evaluate(() => ({
    documento: document.documentElement.scrollWidth, cliente: document.documentElement.clientWidth,
  }));
  expect(documento, 'la página se desplaza de lado').toBeLessThanOrEqual(cliente);
}

async function titulosPorColumna(panel: Locator) {
  return panel.evaluate((caja) => {
    const vista = caja.getBoundingClientRect();
    const cabeceras = [...caja.querySelectorAll('[role="columnheader"]')];
    const columnas = cabeceras.filter((cabecera) => cabecera.getBoundingClientRect().right <= vista.left + caja.clientWidth);
    return columnas.map((columna) => [...caja.querySelectorAll(
      `[role="gridcell"][aria-colindex="${columna.getAttribute('aria-colindex')}"] .tb-tarjeta-titulo`,
    )].filter((titulo) => titulo.getBoundingClientRect().top < vista.top + caja.clientHeight).length);
  });
}

async function nombreAccesible(elemento: Locator): Promise<string> {
  const instantanea = await elemento.ariaSnapshot();
  return /"(.*)"/.exec(instantanea.split('\n')[0]!)?.[1] ?? instantanea.split('\n')[0]!.replace(/^- \w+ /, '');
}

/** WCAG 2.5.3: cada palabra visible aparece en el nombre accesible, en el mismo orden. */
async function nombreContieneVisible(elemento: Locator) {
  const nombre = (await nombreAccesible(elemento)).replace(/[.,:;·]/g, '').toLowerCase();
  const palabras = (await palabrasVisibles(elemento)).map((p) => p.toLowerCase());
  let desde = 0;
  for (const palabra of palabras) {
    const donde = nombre.indexOf(palabra, desde);
    expect(donde, `«${palabra}» falta (o va en otro orden) en el nombre «${nombre}»`).toBeGreaterThanOrEqual(0);
    desde = donde + palabra.length;
  }
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => console.error('Error de página:', error));
});

for (const alto of [900, 720] as const) {
  for (const modo of ['claro', 'tunel'] as const) {
    test(`a 1280 × ${alto} (${modo}) se ven tres columnas enteras, la pista de la cuarta, la barra y «Entregada»`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: alto });
      await montarApi(page);
      await page.goto('/trabajos?seccion=todos&vista=tablero');
      if (modo === 'tunel') await tunel(page);
      const rejilla = page.getByRole('grid', { name: 'Trabajos por estado' });
      await expect(rejilla.getByRole('columnheader')).toHaveCount(6);
      await expect(rejilla.getByRole('link').first()).toBeVisible();
      const medidas = await medirColumnas(page);
      expect(medidas.enteras, JSON.stringify(medidas.cabeceras)).toBeGreaterThanOrEqual(3);
      const pista = medidas.cabeceras[medidas.enteras];
      expect(pista, 'debe asomar la siguiente columna').toBeDefined();
      expect(pista!.izquierda).toBeLessThan(medidas.derecha - 16);
      // La barra horizontal (pie de la caja desplazable) queda dentro de la pantalla.
      expect(medidas.desplazaDeLado).toBe(true);
      // CRITICA-FIX-A r2 P1-1: solo se desplaza el panel; la página (cabecera y lateral) no crece de lado.
      await sinDesbordeLateral(page);
      expect(medidas.abajo).toBeLessThanOrEqual(medidas.alto);
      // «Entregada» y su primera tarjeta, enteras y a la vista: ahí aterriza la tarjeta del guion.
      expect(medidas.entregada).toBe(2);
      expect(medidas.tarjetaEntregada.derecha).toBeLessThanOrEqual(medidas.derecha + 1);
      expect(medidas.tarjetaEntregada.abajo).toBeLessThanOrEqual(medidas.alto);
      // Las cabeceras de columna siguen arriba al desplazar el tablero (adhesivas, como en Dex).
      await page.locator('.tb-tablero-desplazable').evaluate((caja) => { caja.scrollTop = 400; });
      const cabecera = rejilla.getByRole('columnheader').first();
      const cajaArriba = await page.locator('.tb-tablero-desplazable').evaluate((caja) => caja.getBoundingClientRect().top);
      expect(Math.abs((await cabecera.boundingBox())!.y - cajaArriba)).toBeLessThanOrEqual(2);
      await page.locator('.tb-tablero-desplazable').evaluate((caja) => { caja.scrollTop = 0; });
      await capturar(page, `tablero-1280x${alto}-${modo}`);
    });
  }
}

for (const [ancho, alto] of [[1280, 900], [1280, 720], [1024, 768]] as const) {
  for (const modo of ['claro', 'tunel'] as const) {
    for (const texto of [100, 200]) {
      test(`TMP-123: la pila flotante no reduce el tablero a ${ancho} × ${alto} (${modo}, texto al ${texto} %)`, async ({ page }) => {
        await page.setViewportSize({ width: ancho, height: alto });
        await montarApi(page);
        await page.goto('/trabajos?seccion=todos&vista=tablero&completados=todos');
        if (modo === 'tunel') await tunel(page);
        const panel = page.locator('.tb-tablero-desplazable[data-varias]');
        await expect(panel.getByRole('link')).toHaveCount(36);
        // Reproduce la reserva de la carcasa con avisos y un trabajo en curso, con geometría estable.
        const reserva = alto === 720 && modo === 'tunel' ? 427 : 349;
        const reservas = await page.addStyleTag({ content: `
          :root { --avisos-reserva: ${reserva}px; --en-curso-reserva-total: ${reserva + 8}px; }
          .contenido { padding-block-end: var(--en-curso-reserva-total); }
          #pila-sintetica { position: fixed; right: 16px; bottom: 16px; width: 400px; height: ${reserva - 16}px; }
        ` });
        await page.evaluate((texto) => {
          document.documentElement.style.fontSize = `${texto}%`;
          const pila = document.createElement('div');
          pila.id = 'pila-sintetica';
          document.body.append(pila);
        }, texto);
        await expect.poll(async () => alto - (await medirColumnas(page)).abajo).toBeLessThanOrEqual(40);
        expect((await medirColumnas(page)).abajo).toBeLessThanOrEqual(alto);

        if (ancho === 1280 && alto === 720 && modo === 'tunel' && texto === 100) {
          const entregada = panel.getByRole('columnheader', { name: /^Entregada/ });
          const titulo = await entregada.locator('.tb-columna-titulo').boundingBox();
          const pila = await page.locator('#pila-sintetica').boundingBox();
          expect(titulo!.y + titulo!.height, 'el aviso del proyector deja leer «Entregada»').toBeLessThanOrEqual(pila!.y);
          const alturas = await page.locator('.tb-opciones .tb-boton, .tb-segmento > span, .tb-flechas-columnas .tb-boton')
            .evaluateAll((controles) => controles.map((control) => control.getBoundingClientRect().height));
          // TMP-166 (enmienda a ADR 0010): en Túnel de escritorio la cabecera mide 44; los 56 quedan para el teléfono.
          expect(alturas).toEqual(Array<number>(7).fill(44));
        }

        if (alto === 900 && texto === 100) {
          const visibles = await titulosPorColumna(panel);
          expect(visibles).toHaveLength(3);
          expect(Math.min(...visibles), JSON.stringify(visibles)).toBeGreaterThanOrEqual(3);
        }

        const medidas = await panel.evaluate((caja) => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          const hueco = innerHeight - caja.getBoundingClientRect().bottom;
          const ultima = [...caja.querySelectorAll('[role="gridcell"][aria-colindex="6"] .tb-tarjeta')].at(-1)!;
          const inicioPila = document.querySelector('#pila-sintetica')!.getBoundingClientRect().top;
          caja.scrollLeft = caja.scrollWidth;
          caja.scrollTop += ultima.getBoundingClientRect().bottom - inicioPila + 8;
          const tarjeta = ultima.getBoundingClientRect();
          const tocado = document.elementFromPoint(tarjeta.left + 24, tarjeta.bottom - 8);
          return {
            hueco, inicioPila, finTarjeta: tarjeta.bottom,
            tarjetaAlcanzable: ultima.contains(tocado), capa: tocado?.className, coordenadas: tarjeta.toJSON(),
            inicioPanel: caja.getBoundingClientRect().top, scrollY: window.scrollY,
          };
        });
        expect(medidas.hueco, 'hueco debajo del panel al bajar la página').toBeLessThanOrEqual(160);
        expect(medidas.finTarjeta, 'la última tarjeta de la columna derecha pasa por encima de la pila')
          .toBeLessThan(medidas.inicioPila);
        expect(medidas.tarjetaAlcanzable, `la última tarjeta se puede pulsar por encima de la pila: ${JSON.stringify(medidas)}`).toBe(true);

        // CUX2-L1 mueve los avisos al inicio y deja de publicar la reserva inferior.
        await reservas.evaluate((estilo) => { (estilo as HTMLStyleElement).remove(); });
        await page.locator('#pila-sintetica').evaluate((pila) => {
          pila.style.cssText = 'position: fixed; right: 16px; top: 64px; width: 360px; height: 200px;';
          window.scrollTo(0, 0);
        });
        await expect.poll(async () => alto - (await medirColumnas(page)).abajo).toBeLessThanOrEqual(40);
      });
    }
  }
}

test('plegar la barra lateral deja cuatro columnas enteras a 1280 y se recuerda', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&vista=tablero');
  const plegar = page.getByRole('button', { name: 'Barra de secciones' });
  await expect(plegar).toHaveAttribute('aria-expanded', 'true');
  await plegar.click();
  await expect(plegar).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('navigation', { name: 'Secciones del tablero' })).toHaveCount(0);
  expect((await medirColumnas(page)).enteras).toBeGreaterThanOrEqual(4);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Barra de secciones' })).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Barra de secciones' }).click();
  await expect(page.getByRole('navigation', { name: 'Secciones del tablero' })).toBeVisible();
});

test('con el texto al 200 % las secciones pasan a la hoja, también con la barra plegada (P3-6)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos');
  await page.getByRole('button', { name: 'Barra de secciones' }).click();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await expect(page.getByRole('button', { name: 'Barra de secciones' })).toBeHidden();
  const secciones = page.getByRole('button', { name: 'Secciones, estás en Todos' });
  await expect(secciones).toBeVisible();
  await secciones.click();
  await expect(page.getByRole('dialog', { name: 'Secciones' }).getByRole('link', { name: /^Activos/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => { localStorage.removeItem('pilas:tablero:lateral'); });
});

test('con el texto al 200 % a 1280 × 720 solo se desplaza el panel del tablero, no la página (r2 P1-1)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&vista=tablero');
  await expect(page.getByRole('grid', { name: 'Trabajos por estado' }).getByRole('link').first()).toBeVisible();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  const desplazable = page.locator('.tb-tablero-desplazable');
  await expect.poll(() => desplazable.evaluate((caja) => caja.scrollWidth > caja.clientWidth)).toBe(true);
  await sinDesbordeLateral(page);
  // La última tarjeta de la última columna sigue dentro del panel, no de la página.
  await desplazable.evaluate((caja) => { caja.scrollLeft = caja.scrollWidth; });
  await sinDesbordeLateral(page);
});

test('las tarjetas no se estiran a la altura de su vecina (P2-3)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&vista=tablero');
  await expect(page.getByRole('grid', { name: 'Trabajos por estado' }).getByRole('link').first()).toBeVisible();
  const huecos = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tb-tarjeta')].map((tarjeta) => {
    // Hueco libre dentro de la tarjeta: alto de la tarjeta menos lo que ocupa su contenido.
    const caja = tarjeta.getBoundingClientRect();
    const ultimo = (tarjeta.lastElementChild as HTMLElement).getBoundingClientRect();
    return caja.bottom - ultimo.bottom;
  }));
  expect(Math.max(...huecos)).toBeLessThanOrEqual(16);
  // Entre dos tarjetas seguidas de una columna hay el mismo hueco (8 px, ±4 por el paso de la rejilla).
  const separacion = await page.evaluate(() => {
    const columna = [...document.querySelectorAll<HTMLElement>('[role="gridcell"][aria-colindex="1"] .tb-tarjeta')].map((t) => t.getBoundingClientRect());
    return columna.slice(1).map((b, i) => b.top - columna[i]!.bottom);
  });
  for (const hueco of separacion) {
    expect(hueco).toBeGreaterThanOrEqual(6);
    expect(hueco).toBeLessThanOrEqual(12);
  }
});

for (const [ancho, alto, limite] of MEDIDAS_MOVIL) {
  for (const modo of ['claro', 'tunel'] as const) {
    test(`a ${ancho} × ${alto} (${modo}) el contenido empieza en la primera pantalla: tarjeta en y ≤ ${limite}`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await montarApi(page);
      await page.goto('/trabajos?seccion=todos&vista=tablero');
      if (modo === 'tunel') await tunel(page);
      const tarjeta = page.getByRole('grid', { name: 'Trabajos por estado' }).getByRole('link').first();
      await expect(tarjeta).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      expect((await tarjeta.boundingBox())!.y).toBeLessThanOrEqual(limite);
      await page.getByRole('button', { name: /^Secciones, estás en/ }).click();
      const secciones = page.getByRole('dialog', { name: 'Secciones' });
      await expect(secciones.getByRole('link', { name: 'Nuevo trabajo' })).toHaveAttribute('href', '/trabajo/nuevo');
      await page.keyboard.press('Escape');
      await expect(secciones).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);
      // Las pastillas de columna van en una sola fila (desplazable de lado).
      const pastillas = page.getByRole('group', { name: 'Columna del tablero' }).locator('label');
      const filas = new Set(await pastillas.evaluateAll((todas) => todas.map((p) => Math.round(p.getBoundingClientRect().top))));
      expect(filas.size).toBe(1);
      await capturar(page, `tablero-${ancho}-${modo}`);

      await page.getByRole('radio', { name: 'Lista', exact: true }).check();
      const fila = page.getByRole('list', { name: 'Trabajos de Todos' }).getByRole('link').first();
      await expect(fila).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      expect((await fila.boundingBox())!.y).toBeLessThanOrEqual(limite + 44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);
      await capturar(page, `lista-${ancho}-${modo}`);
    });
  }
}

test.describe('teléfono táctil (puntero grueso, objetivos de 44 px y de 56 en Túnel)', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('Esta noche conserva el título visible y la primera tarjeta en y ≤ 200 a 320 en Túnel', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await montarApi(page);
    await page.goto('/trabajos?seccion=noche&vista=tablero');
    await tunel(page);
    await expect(page.getByRole('heading', { name: 'Esta noche' })).toBeVisible();
    const tarjeta = page.getByRole('grid', { name: 'Trabajos por estado' }).getByRole('link').first();
    await expect(tarjeta).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    expect((await tarjeta.boundingBox())!.y).toBeLessThanOrEqual(200);
  });

  for (const [ancho, alto, limite] of MEDIDAS_MOVIL) {
    for (const modo of ['claro', 'tunel'] as const) {
      test(`a ${ancho} × ${alto} (${modo}) la primera tarjeta empieza en y ≤ ${limite}`, async ({ page }) => {
        await page.setViewportSize({ width: ancho, height: alto });
        await montarApi(page);
        await page.goto('/trabajos?seccion=todos&vista=tablero');
        if (modo === 'tunel') await tunel(page);
        const tarjeta = page.getByRole('grid', { name: 'Trabajos por estado' }).getByRole('link').first();
        await expect(tarjeta).toBeVisible();
        await page.evaluate(() => window.scrollTo(0, 0));
        expect((await tarjeta.boundingBox())!.y).toBeLessThanOrEqual(limite);
        // r3 P1-2: Lista·Tablero·Línea y la pastilla de columna comparten fila (en claro a 320 la pastilla bajaba).
        const fila = await page.locator('.tb-cabecera').evaluate((cabecera) => {
          const centro = (selector: string) => {
            const b = cabecera.querySelector(selector)!.getBoundingClientRect();
            return b.top + b.height / 2;
          };
          return { segmentado: centro('.tb-segmentado'), pastillas: centro('.tb-ranura-columnas') };
        });
        expect(Math.abs(fila.segmentado - fila.pastillas), JSON.stringify(fila)).toBeLessThanOrEqual(8);
        // Bloque común y r2 P2-2: en Túnel, Secciones, Filtro, Vista y las pastillas miden 56 × 56 como mínimo. r3 P2-1:
        // también los tres segmentos de Lista·Tablero·Línea desde 360 px; a 320 miden 56 de alto y 44 de ancho, porque
        // tres de 56 dejan 110 px a la pastilla «Planificada 18» (134 px) y la bajarían de fila (acta en el HANDOFF).
        const minimo = modo === 'tunel' ? 56 : 44;
        const minimoSegmento = ancho < 360 ? 44 : minimo;
        const objetivos = await page.locator('.tb-cabecera').evaluate((cabecera) => [
          ...cabecera.querySelectorAll<HTMLElement>('.tb-boton-secciones, .tb-boton-herramienta:not(.tb-plegar), .tb-segmento > span, .tb-pastilla > span, .tb-alta, .tb-migas a, .tb-vista-guardada'),
        ].filter((e) => e.getClientRects().length).map((e) => {
          const b = e.getBoundingClientRect();
          return {
            nombre: e.getAttribute('aria-label') ?? e.textContent?.trim() ?? '', segmento: e.matches('.tb-segmento > span'),
            alto: Math.round(b.height), ancho: Math.round(b.width),
          };
        }));
        expect(objetivos.length).toBeGreaterThanOrEqual(6);
        for (const objetivo of objetivos) {
          expect(objetivo.alto, JSON.stringify(objetivo)).toBeGreaterThanOrEqual(minimo);
          expect(objetivo.ancho, JSON.stringify(objetivo)).toBeGreaterThanOrEqual(objetivo.segmento ? minimoSegmento : minimo);
        }
      });
    }
  }
});

test('en el móvil, una columna elegida sin trabajos lo dice en vez de quedar en blanco (r2, guion a 390)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&vista=tablero&f.estado=planificada');
  const selector = page.getByRole('group', { name: 'Columna del tablero' });
  await selector.getByRole('radio', { name: /^En curso 0$/ }).check();
  const rejilla = page.getByRole('grid', { name: 'Trabajos por estado' });
  await expect(rejilla).toBeVisible();
  await expect(rejilla.getByRole('gridcell')).toHaveText('Sin trabajos');
  await selector.getByRole('radio', { name: /^Planificada 6$/ }).check();
  await expect(rejilla.getByRole('link')).toHaveCount(6);
});

test('el nombre accesible de filas, tarjetas y enlaces laterales contiene su texto visible (WCAG 2.5.3)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&vista=lista');
  const lista = page.getByRole('list', { name: 'Trabajos de Todos' });
  const fila = lista.getByRole('link', { name: /^IOT-S-0001\b/ });
  await expect(fila).toBeVisible();
  // El nombre empieza por la referencia y el título, y dice el estado y la prioridad que solo se ven como glifo.
  await expect(fila).toHaveAccessibleName(/^IOT-S-0001 Inspección de catenaria sintética 1 ?, Planificada, prioridad crítica\./);
  for (const enlace of await lista.getByRole('link').all()) await nombreContieneVisible(enlace);
  const lateral = page.getByRole('navigation', { name: 'Secciones del tablero' });
  const guardadas = page.getByRole('navigation', { name: 'Vistas guardadas' });
  await expect(guardadas.getByRole('link', { name: 'Todos' })).toHaveAttribute('aria-current', 'page');
  for (const navegacion of [lateral, guardadas]) {
    for (const enlace of await navegacion.getByRole('link').all()) await nombreContieneVisible(enlace);
  }

  await page.getByRole('radio', { name: 'Tablero', exact: true }).check();
  const rejilla = page.getByRole('grid', { name: 'Trabajos por estado' });
  await expect(rejilla.getByRole('link', { name: /^IOT-S-0001\b/ })).toBeVisible();
  for (const tarjeta of (await rejilla.getByRole('link').all()).slice(0, 18)) await nombreContieneVisible(tarjeta);
});

test('la marca «Datos inventados» se ve en la cabecera de Lista y Tablero solo con datos de muestra', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos');
  const cabecera = page.locator('.tb-cabecera');
  await expect(cabecera.getByText('Datos inventados', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'Tablero', exact: true }).check();
  await expect(cabecera.getByText('Datos inventados', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(cabecera.getByText('Datos inventados', { exact: true })).toBeVisible();

  await page.unrouteAll();
  await montarApi(page, 'Plan semanal de prueba');
  await page.reload();
  await expect(page.getByRole('grid', { name: 'Trabajos por estado' })).toBeVisible();
  await expect(cabecera.getByText('Datos inventados', { exact: true })).toHaveCount(0);
});

test.describe('móvil con teclado', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Escape en la hoja «Secciones» devuelve el foco a su botón; elegir una sección lo lleva al título', async ({ page }) => {
    await montarApi(page);
    await page.goto('/trabajos?seccion=todos');
    const boton = page.getByRole('button', { name: 'Secciones, estás en Todos' });
    await boton.focus();
    await page.keyboard.press('Enter');
    const hoja = page.getByRole('dialog', { name: 'Secciones' });
    await expect(hoja).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(hoja).toBeHidden();
    await expect(boton).toBeFocused();

    await boton.click();
    await hoja.getByRole('link', { name: /^Activos/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Activos' })).toBeFocused();
  });
});

test('«Esta noche» vacía ofrece importar el plan y ver todos (P2-11)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route('**/api/v2/tablero**', (route) => route.fulfill({
    json: { desde: NOCHE, hasta: '2026-12-11', rol: 'supervisor', generadoEn: '2026-12-11T03:00:00.000Z', trabajos: [] },
  }));
  // Con el tablero v2 vacío, fuente.ts prueba el plan de /api/noche. Esa API en memoria es compartida y otra prueba
  // (el guion) puede haber importado allí su plan: aquí la noche tampoco tiene plan.
  await page.route('**/api/noche**', (route) => route.fulfill({ status: 404, json: {} }));
  // Reloj en la noche del tablero (10-dic, 22:00 GYE): «Esta noche» es la del servidor y su rango no cuenta como filtro.
  await page.clock.setFixedTime(new Date('2026-12-11T03:00:00.000Z'));
  await page.goto('/trabajos?seccion=noche');
  const vacio = page.locator('.tb-vacio');
  await expect(vacio.getByText('No hay trabajos planificados para esta noche.')).toBeVisible();
  // TABLERO-INICIO (TMP-156): el único enlace de importación vive en la cabecera.
  const importar = page.getByRole('link', { name: 'Importar reporte semanal' });
  await expect(importar).toHaveCount(1);
  await expect(page.locator('.tb-cabecera').getByRole('link', { name: 'Importar reporte semanal' }))
    .toHaveAttribute('href', '/importar?volver=tablero');
  // r2 P3-1: sin ningún trabajo leído, «Ver todos» llevaría a otro vacío; solo queda importar.
  await expect(vacio.getByRole('link', { name: /^Ver todos/ })).toHaveCount(0);
});

test('«Esta noche» vacía con trabajos de otra noche ofrece verlos todos (P2-11, r2 P3-1)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const otraNoche = generar(3, 'Plan semanal de prueba').map((trabajo) => ({ ...trabajo, fecha: '2026-12-11', inicio: null, fin: null, horaConsta: false }));
  await page.route('**/api/v2/tablero**', (route) => route.fulfill({
    json: { desde: NOCHE, hasta: '2026-12-11', rol: 'supervisor', generadoEn: '2026-12-11T03:00:00.000Z', trabajos: otraNoche },
  }));
  await page.clock.setFixedTime(new Date('2026-12-11T03:00:00.000Z'));
  await page.goto('/trabajos?seccion=noche');
  const vacio = page.locator('.tb-vacio');
  await expect(vacio.getByText('No hay trabajos planificados para esta noche.')).toBeVisible();
  await vacio.getByRole('link', { name: 'Ver todos los trabajos' }).click();
  await expect(page).toHaveURL(/seccion=todos/);
  await expect(page).not.toHaveURL(/desde=/);
});

test('la alerta de error está en el árbol accesible antes del fallo y luego dice qué pasó (r2 P2-1)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&vista=lista');
  await expect(page.getByRole('list', { name: 'Trabajos de Todos' })).toBeVisible();
  const alerta = page.locator('.tb-principal').getByRole('alert');
  // Vacía pero presente: un lector de pantalla anuncia el cambio de texto de una región viva que ya conocía.
  await expect(alerta).toHaveCount(1);
  await expect(alerta).toHaveText('');
  expect(await page.locator('.tb-principal').ariaSnapshot()).toContain('- alert');

  await page.unrouteAll();
  await page.route('**/api/v2/tablero**', (route) => route.fulfill({ status: 503, json: { error: { codigo: 'REINTENTAR', mensaje: 'Registro ocupado.' } } }));
  await page.reload();
  await expect(alerta).not.toHaveText('');
  await expect(page.locator('.tb-principal').getByRole('button', { name: 'Reintentar' })).toBeVisible();
});

test('el menú Vista cabe bajo su botón a 1280 × 720: un selector por renglón y pastillas solo para propiedades (r2 P2-3)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await montarApi(page);
  for (const vista of ['lista', 'tablero'] as const) {
    await page.goto(`/trabajos?seccion=todos&vista=${vista}`);
    await page.getByRole('button', { name: 'Vista' }).click();
    const menu = page.getByRole('dialog', { name: 'Vista' });
    await expect(menu).toBeVisible();
    const nombres = vista === 'lista' ? ['Agrupar por', 'Subagrupar por', 'Ordenar por', 'Completados'] : ['Columnas por', 'Ordenar por', 'Completados'];
    for (const nombre of nombres) {
      const selector = menu.getByRole('combobox', { name: nombre, exact: true });
      await expect(selector).toBeVisible();
      // Rótulo y selector en el mismo renglón.
      const rotulo = await menu.getByText(nombre, { exact: true }).boundingBox();
      const caja = await selector.boundingBox();
      expect(Math.abs(rotulo!.y + rotulo!.height / 2 - (caja!.y + caja!.height / 2)), nombre).toBeLessThanOrEqual(4);
    }
    const borde = await menu.boundingBox();
    expect(borde!.y + borde!.height).toBeLessThanOrEqual(720);
    await page.keyboard.press('Escape');
  }
});
