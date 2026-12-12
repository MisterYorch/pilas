import { expect, test, type Locator, type Page } from '@playwright/test';

// OF-MASCOTA (TMP-116): mascota animada y rieles en la sección «Mascota» de /sistema. Datos inventados.

const seccion = (page: Page) => page.getByRole('region', { name: 'Mascota', exact: true });

/** Animaciones y transiciones en marcha dentro de la mascota o de los rieles. */
const animacionesActivas = (page: Page) => page.evaluate(() => document.getAnimations()
  .filter((animacion) => {
    const objetivo = (animacion.effect as KeyframeEffect | null)?.target;
    return animacion.playState === 'running' && objetivo instanceof Element && objetivo.closest('.pilas-animada, .pilas-rieles');
  })
  .map((animacion) => (animacion as CSSAnimation).animationName ?? (animacion as CSSTransition).transitionProperty));

type Caja = { x: number; y: number; w: number; h: number };
const solapan = (a: Caja, b: Caja) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;

const medirRieles = (rieles: Locator) => rieles.evaluate((raiz) => {
  const caja = (nodo: Element) => {
    const r = nodo.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  };
  const actual = raiz.querySelector('li[aria-current="step"] .pilas-rieles__estacion')!;
  return {
    rotulos: [...raiz.querySelectorAll('.pilas-rieles__texto')].map(caja),
    tren: caja(raiz.querySelector('.pilas-rieles__tren .pilas-mascota')!),
    estacion: caja(actual),
    desborde: raiz.scrollWidth - raiz.clientWidth,
  };
});

test('la sección muestra los seis estados, decorativos, y se mueven con movimiento normal', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/sistema');
  const region = seccion(page);
  await expect(region).toBeVisible();
  const estados = await region.locator('.sistema-animadas .pilas-animada').evaluateAll((nodos) =>
    nodos.map((nodo) => [nodo.getAttribute('data-estado'), nodo.getAttribute('aria-hidden')]));
  expect(estados).toEqual(['reposo', 'marcha', 'alerta', 'pensando', 'celebra', 'sin-red'].map((estado) => [estado, 'true']));
  // Sin esto la prueba de movimiento reducido no probaría nada. Los gestos son breves: se repiten antes de contar.
  await region.getByRole('button', { name: 'Repetir animaciones' }).click();
  expect((await animacionesActivas(page)).length).toBeGreaterThan(0);
});

test('los gestos y el avance duran de 150 a 400 ms y el humo queda visible al terminar', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/sistema');
  const region = seccion(page);

  // Recoge las duraciones en el primer fotograma para incluir los gestos más breves.
  for (const [accion, selector] of [
    ['Repetir animaciones', '.sistema-animadas'],
    ['Siguiente estación', '.pilas-rieles'],
  ]) {
    const tiempos = await region.getByRole('button', { name: accion }).evaluate(async (boton, objetivo) => {
      (boton as HTMLButtonElement).click();
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return boton.closest('section')!.querySelector(objetivo)!.getAnimations({ subtree: true }).map((animacion) => {
        const { duration, iterations, endTime } = animacion.effect!.getComputedTiming();
        return { duration: Number(duration), iterations, endTime };
      });
    }, selector);
    expect(tiempos.length).toBeGreaterThan(0);
    for (const { duration, iterations, endTime } of tiempos) {
      expect(duration).toBeGreaterThanOrEqual(150);
      expect(duration).toBeLessThanOrEqual(400);
      expect(iterations).toBe(1);
      expect(endTime).toBeLessThanOrEqual(400);
    }
  }

  await expect.poll(() => animacionesActivas(page)).toEqual([]);
  const humo = region.locator('.sistema-animadas .pa-humo circle');
  await expect.poll(() => humo.evaluateAll((circulos) => circulos.map((circulo) => getComputedStyle(circulo).opacity)))
    .toEqual(['0.8', '0.8', '0.8']);
});

test('la pausa se aplica a todas las mascotas y los rieles y persiste al recargar', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/sistema');
  const region = seccion(page);
  const pausa = region.getByRole('button', { name: 'Pausar animaciones' });
  await pausa.focus();
  await page.keyboard.press('Space');
  const reanudar = region.getByRole('button', { name: 'Reanudar animaciones' });
  await expect(reanudar).toBeFocused();

  await page.reload();
  await expect(reanudar).toBeVisible();
  await region.getByRole('button', { name: 'Siguiente estación' }).click();
  await expect(region.locator('li[aria-current="step"]')).toContainText('Recibida');
  expect(await animacionesActivas(page)).toEqual([]);

  // La preferencia también alcanza a la galería de marca en otra ruta.
  await page.goto('/marca');
  const reanudarMarca = page.getByRole('button', { name: 'Reanudar animaciones' });
  await expect(reanudarMarca).toBeVisible();
  expect(await page.locator('.galeria-marca').evaluate((galeria) => galeria.getAnimations({ subtree: true }).length)).toBe(0);
  await reanudarMarca.click();
  await page.goto('/sistema');
  await expect(pausa).toBeVisible();
  await region.getByRole('button', { name: 'Repetir animaciones' }).click();
  expect((await animacionesActivas(page)).length).toBeGreaterThan(0);
});

test.describe('con movimiento reducido', () => {
  test.use({ reducedMotion: 'reduce' });

  test('no hay animaciones ni transiciones activas, ni al avanzar por los rieles', async ({ page }) => {
    await page.goto('/sistema');
    const region = seccion(page);
    await expect(region).toBeVisible();
    expect(await animacionesActivas(page)).toEqual([]);

    // La marcha se sigue leyendo quieta: el humo se ve.
    const humo = await region.locator('.sistema-animadas .pilas-animada[data-estado="marcha"] .pa-humo circle').first()
      .evaluate((circulo) => Number(getComputedStyle(circulo).opacity));
    expect(humo).toBeGreaterThan(0.5);

    await region.getByRole('button', { name: 'Siguiente estación' }).click();
    await expect(region.getByRole('listitem').filter({ hasText: 'Recibida' })).toHaveAttribute('aria-current', 'step');
    expect(await animacionesActivas(page)).toEqual([]);
    await region.getByRole('button', { name: 'Repetir animaciones' }).click();
    expect(await animacionesActivas(page)).toEqual([]);

    await region.getByRole('button', { name: 'Pausar animaciones' }).click();
    await region.getByRole('button', { name: 'Reanudar animaciones' }).click();
    expect(await animacionesActivas(page)).toEqual([]);
  });
});

for (const ancho of [390, 1280]) {
  for (const tunel of [false, true]) {
    test(`rieles a ${ancho} px en ${tunel ? 'Túnel' : 'claro'}: rótulos sin solaparse y la mascota en la estación actual`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await page.goto('/sistema');
      if (tunel) {
        await page.getByRole('banner').getByRole('button', { name: 'Modo Túnel' }).click();
        await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
      }
      const region = seccion(page);
      const siguienteBoton = region.getByRole('button', { name: 'Siguiente estación' });
      const anteriorBoton = region.getByRole('button', { name: 'Estación anterior' });
      // Feedback v7 (PULIDO-PANTALLAS): 56 de campo solo en el teléfono; en el escritorio, Túnel mide 44.
      const minimo = tunel && ancho <= 720 ? 56 : 44;
      for (const boton of await region.getByRole('button').all()) {
        const caja = (await boton.boundingBox())!;
        // P1-3 de la revisión: en Túnel de escritorio, 44 con tolerancia de redondeo; una vuelta a 56 no pasa.
        expect.soft(caja.height).toBeGreaterThanOrEqual(minimo - 0.5);
        if (tunel && ancho > 720) expect.soft(caja.height).toBeLessThanOrEqual(44.5);
        expect.soft(caja.width).toBeGreaterThanOrEqual(minimo - 0.5);
      }
      const lista = region.getByRole('list', { name: 'Cadena de entrega de la muestra' });
      await expect(lista).toBeVisible();
      await expect(lista.locator('li[aria-current="step"]')).toContainText('Entregada');
      await expect(lista.locator('li[data-estado="hecho"]')).toHaveCount(2);
      const rieles = region.locator('.pilas-rieles');
      await rieles.scrollIntoViewIfNeeded();

      await siguienteBoton.focus();
      for (const siguiente of ['Recibida', 'Verificada', 'Aprobada']) {
        await page.keyboard.press('Space');
        await expect(lista.locator('li[aria-current="step"]')).toContainText(siguiente);
        // Cuando termina de rodar, la estación actual queda debajo de la mascota.
        await expect.poll(async () => {
          const { tren, estacion } = await medirRieles(rieles);
          const cx = estacion.x + estacion.w / 2;
          const cy = estacion.y + estacion.h / 2;
          return cx >= tren.x && cx <= tren.x + tren.w && cy >= tren.y - 2 && cy <= tren.y + tren.h + 2;
        }).toBe(true);
        const medidas = await medirRieles(rieles);
        expect(medidas.desborde).toBeLessThanOrEqual(0);
        for (const [i, rotulo] of medidas.rotulos.entries()) {
          expect(solapan(rotulo, medidas.tren), `la mascota tapa el rótulo ${i + 1}`).toBe(false);
          for (const otro of medidas.rotulos.slice(i + 1)) expect(solapan(rotulo, otro), `rótulos ${i + 1} solapados`).toBe(false);
        }
      }
      await expect(region.locator('.pilas-rieles .pilas-animada')).toHaveAttribute('data-estado', 'celebra');
      await expect(siguienteBoton).toBeDisabled();
      await expect(siguienteBoton).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(lista.locator('li[aria-current="step"]')).toContainText('Aprobada');
      await page.screenshot({ path: test.info().outputPath(`rieles-${ancho}-${tunel ? 'tunel' : 'claro'}.png`), fullPage: false });

      await page.keyboard.press('Shift+Tab');
      await expect(anteriorBoton).toBeFocused();
      for (let i = 0; i < 5; i++) await page.keyboard.press('Enter');
      await expect(lista.locator('li[aria-current="step"]')).toContainText('Planificada');
      await expect(anteriorBoton).toBeDisabled();
      await expect(anteriorBoton).toBeFocused();
      await page.keyboard.press('Space');
      await expect(lista.locator('li[aria-current="step"]')).toContainText('Planificada');
    });
  }
}
