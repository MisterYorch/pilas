import { test, expect } from '@playwright/test';
import { medirColumnas, montarApi, tunel } from './fixtures/tablero-medidas.js';

/*
 * r2 P1-2 y P1-3: un navegador de escritorio estrechado a 320 px tiene barra de desplazamiento clásica (quedan 305 px).
 * Chromium sin cabeza la oculta por defecto; aquí se muestra, como en la revisión. Va en su propio archivo porque
 * launchOptions abre otro navegador y Playwright solo lo admite en el nivel superior. r3 P1-1: a 1280 la barra clásica
 * resta 15 px al panel del tablero.
 */
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => console.error('Error de página:', error));
});

for (const modo of ['claro', 'tunel'] as const) {
  test(`a 320 × 640 (${modo}) la cabecera queda en una fila y la primera tarjeta en y ≤ 200`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await montarApi(page);
    await page.goto('/trabajos?seccion=todos&vista=tablero');
    if (modo === 'tunel') await tunel(page);
    const tarjeta = page.getByRole('grid', { name: 'Trabajos por estado' }).getByRole('link').first();
    await expect(tarjeta).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    const medidas = await page.evaluate(() => ({
      cliente: document.documentElement.clientWidth,
      documento: document.documentElement.scrollWidth,
      barra: Math.round(document.querySelector('.barra')!.getBoundingClientRect().height),
    }));
    expect(medidas.cliente, 'la barra clásica ocupa su ancho').toBeLessThan(320);
    expect(medidas.documento).toBe(medidas.cliente);
    expect(medidas.barra, 'logo y controles en una sola fila de 52 px').toBeLessThanOrEqual(53);
    expect((await tarjeta.boundingBox())!.y).toBeLessThanOrEqual(200);
  });
}

for (const [ancho, alto] of [[320, 640], [390, 844]] as const) {
  for (const modo of ['claro', 'tunel'] as const) {
    test(`al 200 % a ${ancho} × ${alto} (${modo}) cada pastilla de columna se ve entera al elegirla`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await montarApi(page);
      await page.goto('/trabajos?seccion=todos&vista=tablero');
      if (modo === 'tunel') await tunel(page);
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      const selector = page.getByRole('group', { name: 'Columna del tablero' });
      await expect(selector).toBeVisible();
      const radios = selector.getByRole('radio');
      const total = await radios.count();
      expect(total).toBe(6);
      await selector.getByRole('radio', { checked: true }).focus();
      for (let i = 0; i < total; i++) {
        if (i > 0) await page.keyboard.press('ArrowRight');
        const elegida = selector.locator('label').filter({ has: page.locator('input:checked') });
        await expect.poll(() => elegida.evaluate((pastilla) => {
          const caja = pastilla.closest('fieldset')!;
          const visible = caja.getBoundingClientRect();
          const derecha = visible.left + caja.clientWidth;
          const b = pastilla.getBoundingClientRect();
          return b.left >= visible.left - 1 && b.right <= derecha + 1 && b.right <= document.documentElement.clientWidth;
        }), `la pastilla ${i + 1} se recorta`).toBe(true);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }
}

/*
 * r3 P1-1: el tope de ancho de la carcasa (76rem) recortaba los últimos 9 px de «Entregada» con barras clásicas.
 * El tablero tiene su propio tope (1400 px) y se ven tres columnas enteras, la tarjeta de «Entregada» y la pista
 * de la cuarta; con la lateral plegada, cuatro.
 */
for (const alto of [900, 720] as const) {
  for (const modo of ['claro', 'tunel'] as const) {
    for (const texto of [100, 200]) {
      test(`a 1280 × ${alto} (${modo}, texto al ${texto} %) con barras clásicas «Entregada» se ve entera y asoma la cuarta columna`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: alto });
        await montarApi(page);
        await page.goto('/trabajos?seccion=todos&vista=tablero');
        if (modo === 'tunel') await tunel(page);
        await expect(page.getByRole('grid', { name: 'Trabajos por estado' }).getByRole('link').first()).toBeVisible();
        await page.evaluate((texto) => { document.documentElement.style.fontSize = `${texto}%`; }, texto);
        await expect.poll(async () => (await medirColumnas(page)).abajo).toBeLessThanOrEqual(alto);
        const m = await medirColumnas(page);
        expect(m.cliente, 'la barra clásica ocupa su ancho').toBeLessThan(1280);
        expect(m.documento).toBeLessThanOrEqual(m.cliente);
        expect(m.entregada).toBe(2);
        expect(m.enteras, JSON.stringify(m)).toBeGreaterThanOrEqual(3);
        expect(m.cabeceras[2]!.derecha, '«Entregada» recortada').toBeLessThanOrEqual(m.derecha + 1);
        expect(m.tarjetaEntregada.derecha, 'tarjeta de «Entregada» recortada').toBeLessThanOrEqual(m.derecha + 1);
        expect(m.cabeceras[3]!.derecha, 'la cuarta queda parcialmente visible').toBeGreaterThan(m.derecha);
        expect(m.desplazaDeLado).toBe(true);
        expect(m.cabeceras[3]!.izquierda, 'debe asomar la cuarta columna').toBeLessThan(m.derecha - 16);
        const tarjeta = page.locator('[role="gridcell"][aria-colindex="3"] .tb-tarjeta').first();
        expect(await tarjeta.evaluate((enlace) => enlace.scrollWidth <= enlace.clientWidth + 1)).toBe(true);
      });
    }
  }
}

test('a 1280 con barras clásicas y la lateral plegada caben cuatro columnas enteras', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&vista=tablero');
  await page.getByRole('button', { name: 'Barra de secciones' }).click();
  await expect(page.getByRole('navigation', { name: 'Secciones del tablero' })).toHaveCount(0);
  const m = await medirColumnas(page);
  expect(m.enteras, JSON.stringify(m)).toBeGreaterThanOrEqual(4);
  expect(m.documento).toBeLessThanOrEqual(m.cliente);
  await page.evaluate(() => { localStorage.removeItem('pilas:tablero:lateral'); });
});
