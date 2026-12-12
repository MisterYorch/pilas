import { expect, test, type Page } from '@playwright/test';
import { generar, montarApi, NOCHE, tunel } from './fixtures/tablero-medidas.js';

const RUTA = '/trabajos?seccion=todos&vista=tablero';
const SIGUIENTE_NOCHE = '2026-12-11';
const panel = (page: Page) => page.locator('.tb-tablero-desplazable');
const posicion = (page: Page) => panel(page).evaluate((caja) => caja.scrollLeft);

test.use({ viewport: { width: 1280, height: 900 } });

test('arrastrar el fondo y Mayús+rueda recorren las columnas sin abrir fichas', async ({ page }) => {
  await montarApi(page);
  await page.goto(RUTA);
  const rejilla = page.getByRole('grid', { name: 'Trabajos por estado' });
  await expect(rejilla.getByRole('link').first()).toBeVisible();
  await expect(rejilla.locator('.tb-tarjeta-titulo').first()).toHaveCSS('cursor', 'pointer');
  const cabecera = (await rejilla.getByRole('columnheader').nth(1).boundingBox())!;
  const x = cabecera.x - 4;
  const y = cabecera.y + 12;
  const objetivo = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.outerHTML.split('>')[0], { x, y });
  expect(objetivo).toContain('tb-tablero');
  expect(await panel(page).evaluate((caja) => getComputedStyle(caja).cursor)).toBe('grab');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(panel(page)).toHaveAttribute('data-arrastrando-fondo');
  await page.mouse.move(x - 180, y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => posicion(page)).toBeGreaterThanOrEqual(170);
  await expect(page).toHaveURL(/\/trabajos\?/);

  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 220);
  await page.keyboard.up('Shift');
  await expect.poll(() => posicion(page)).toBeGreaterThanOrEqual(380);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('las flechas superiores son alcanzables con Tab y llegan a Recibida sin bajar la página', async ({ page }) => {
  await montarApi(page);
  await page.goto(RUTA);
  const anterior = page.getByRole('button', { name: 'Columnas anteriores' });
  const siguiente = page.getByRole('button', { name: 'Columnas siguientes' });
  await expect(anterior).toBeDisabled();
  await page.getByRole('radio', { name: 'Tablero', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(anterior).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(siguiente).toBeFocused();
  await page.keyboard.press('Enter');
  const recibida = page.getByRole('columnheader', { name: /^Recibida/ });
  await expect(recibida).toBeInViewport({ ratio: 0.98 });
  await expect(anterior).toBeEnabled();
  await expect(page.getByRole('columnheader', { name: /^En curso/ })).toBeInViewport({ ratio: 0.98 });
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(siguiente).toBeDisabled();
});

for (const reducido of ['no-preference', 'reduce'] as const) {
  test(`las flechas desplazan una columna con movimiento ${reducido}`, async ({ page }) => {
    await montarApi(page);
    await page.emulateMedia({ reducedMotion: reducido });
    await page.goto(RUTA);
    const caja = panel(page);
    await caja.evaluate((elemento) => {
      const scrollBy = elemento.scrollBy.bind(elemento);
      Object.defineProperty(elemento, 'scrollBy', {
        value(opciones: ScrollToOptions) {
          (elemento as HTMLElement).dataset.gesto = opciones.behavior;
          scrollBy(opciones);
        },
      });
    });
    await page.getByRole('button', { name: 'Columnas siguientes' }).press('Enter');
    await expect(caja).toHaveAttribute('data-gesto', reducido === 'reduce' ? 'instant' : 'smooth');
    await expect.poll(() => caja.evaluate((elemento) => {
      const segunda = elemento.querySelectorAll('[role="columnheader"]')[1]!;
      return Math.abs(segunda.getBoundingClientRect().left - elemento.getBoundingClientRect().left);
    })).toBeLessThanOrEqual(1);
  });
}

test('el tablero encuadra su barra con la reserva inferior de la carcasa', async ({ page }) => {
  await montarApi(page);
  await page.goto(RUTA);
  await expect(panel(page)).toBeVisible();
  // Reproduce la reserva medida de la pila en la carcasa, sin depender de avisos flotantes asíncronos.
  await page.addStyleTag({ content: ':root { --en-curso-reserva-total: 340px; } .contenido { padding-block-end: var(--en-curso-reserva-total); }' });
  for (const modo of ['claro', 'tunel'] as const) {
    if (modo === 'tunel') await tunel(page);
    for (const texto of [100, 200]) {
      await page.evaluate((texto) => { document.documentElement.style.fontSize = `${texto}%`; }, texto);
      const caso = `${modo} al ${texto} %`;
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight), { message: caso })
        .toBeLessThanOrEqual(160);
      await expect.poll(async () => {
        const caja = await panel(page).boundingBox();
        return caja ? caja.y + caja.height : Infinity;
      }, { message: caso }).toBeLessThanOrEqual(900);
    }
  }
});

test('el borde desplaza solo al arrastrar una tarjeta y se detiene al salir o soltar', async ({ page }) => {
  await montarApi(page);
  await page.goto(RUTA);
  const tarjeta = page.getByRole('grid').getByRole('link').first();
  await expect(tarjeta).toBeVisible();
  const caja = (await panel(page).boundingBox())!;
  const destino = { x: caja.x + caja.width - 22, y: caja.y + 100 };
  await page.mouse.move(destino.x, destino.y);
  await expect.poll(() => posicion(page)).toBe(0);
  const origen = (await tarjeta.boundingBox())!;
  await page.mouse.move(origen.x + 30, origen.y + 30);
  await page.mouse.down();
  await page.mouse.move(destino.x, destino.y, { steps: 12 });
  // Chromium inicia dragover tras un segundo movimiento en el destino.
  await page.mouse.move(destino.x - 1, destino.y);
  await expect(page.getByRole('status').filter({ hasText: 'Para cambiar de estado' })).toBeVisible();
  await expect.poll(() => posicion(page)).toBeGreaterThan(50);
  await page.mouse.up();
  await expect(page.getByText('Para cambiar de estado', { exact: false })).toHaveCount(0);
  const alSoltar = await posicion(page);
  await page.evaluate(() => new Promise<void>((resolver) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolver()));
  }));
  expect(await posicion(page)).toBe(alSoltar);
  await expect(page).toHaveURL(/\/trabajos\?/);
});

test('las migas, el alta y las vistas guardadas conservan el encuadre en historial y recarga', async ({ page }) => {
  await montarApi(page);
  await page.goto(RUTA);
  const migas = page.getByRole('navigation', { name: 'Ruta de navegación' });
  await expect(migas).toHaveText(/Pilas\s*Trabajos/);
  await expect(migas.getByRole('link', { name: 'Pilas' })).toHaveCount(0);
  const vistas = page.getByRole('navigation', { name: 'Vistas guardadas' });
  await vistas.getByRole('link', { name: 'Activos', exact: true }).click();
  await expect(vistas.getByRole('link', { name: 'Activos', exact: true })).toHaveAttribute('aria-current', 'page');
  await vistas.getByRole('link', { name: 'Planificados', exact: true }).click();
  await page.goBack();
  await expect(vistas.getByRole('link', { name: 'Activos', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(vistas.getByRole('link', { name: 'Activos', exact: true })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('link', { name: 'Nuevo trabajo', exact: true }).click();
  await expect(page).toHaveURL(/\/trabajo\/nuevo$/);
  await expect(page.getByRole('heading', { name: 'Nuevo trabajo' })).toBeVisible();
});

test('una fila de Lista mide al menos 44 px y el vacío de filtros ofrece volver a los resultados', async ({ page }) => {
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&f.empresa=Empresa%20inexistente&vista=lista');
  const filtro = page.getByRole('button', { name: /^Filtro/ });
  const chip = page.getByRole('button', { name: 'Quitar filtro Empresa inexistente' });
  await expect(chip).toBeVisible();
  await chip.focus();
  await page.keyboard.press('Enter');
  await expect(filtro).toBeFocused();
  const lista = page.getByRole('list', { name: 'Trabajos de Todos' });
  expect((await lista.getByRole('link').first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.goto('/trabajos?seccion=todos&f.empresa=Empresa%20inexistente&vista=lista');
  await page.getByRole('button', { name: 'Quitar filtros', exact: true }).click();
  await expect(lista.getByRole('link').first()).toBeVisible();
});

test('noche fija las mismas fechas y trabajos al recargar antes y después del corte de mediodía GYE', async ({ page }) => {
  const trabajos = generar(2, 'Plan de prueba');
  await page.route('**/api/v2/tablero**', (ruta) => {
    const q = new URL(ruta.request().url()).searchParams;
    const desde = q.get('desde') ?? SIGUIENTE_NOCHE;
    const hasta = q.get('hasta') ?? '2026-12-12';
    return ruta.fulfill({ json: {
      desde, hasta, rol: 'supervisor', generadoEn: '2026-12-11T03:00:00.000Z',
      trabajos: desde === NOCHE && hasta === SIGUIENTE_NOCHE ? trabajos : [],
    } });
  });
  for (const hora of ['16:59:59', '17:00:01']) {
    await page.clock.setFixedTime(new Date(`2026-12-11T${hora}Z`));
    const lectura = page.waitForRequest((peticion) => new URL(peticion.url()).pathname === '/api/v2/tablero');
    await page.goto(`/trabajos?seccion=todos&noche=${NOCHE}&vista=lista`);
    const consulta = new URL((await lectura).url()).searchParams;
    expect([consulta.get('desde'), consulta.get('hasta')]).toEqual([NOCHE, SIGUIENTE_NOCHE]);
    await expect(page.getByRole('list', { name: 'Trabajos de Todos' }).getByRole('link')).toHaveCount(2);
  }
});

test('solo el contenido se funde entre secciones y vistas, con cambio inmediato en reducido y pausa global', async ({ page }) => {
  await montarApi(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(RUTA);
  await expect(page.getByRole('grid').getByRole('link').first()).toBeVisible();
  const animaciones = () => page.evaluate(() => window.document.body.dataset.fundidos?.split(',').filter(Boolean) ?? []);
  await page.evaluate(() => {
    document.body.dataset.fundidos = '';
    // Registra el tiempo y el pseudoelemento reales del navegador, incluso si el fundido acaba antes del click.
    document.addEventListener('animationstart', (evento) => {
      if (evento.pseudoElement.startsWith('::view-transition')) {
        const css = getComputedStyle(document.documentElement, evento.pseudoElement);
        document.body.dataset.fundidos += `${evento.pseudoElement}:${css.animationDuration},`;
      }
    });
  });
  const verificar = async (cantidad: number) => {
    await expect.poll(animaciones).toHaveLength(cantidad);
    for (const entrada of await animaciones()) expect(entrada).toMatch(/^::view-transition-(old|new)\(tb-contenido\):0\.16s$/);
    await expect.poll(() => page.evaluate(() => document.documentElement.matches(':active-view-transition'))).toBe(false);
  };
  const lateral = page.getByRole('navigation', { name: 'Secciones del tablero' });
  const migas = page.getByRole('navigation', { name: 'Ruta de navegación' });
  const posicionFija = async () => {
    const cajas = await Promise.all([lateral.boundingBox(), migas.boundingBox()]);
    return cajas.map((caja) => caja && [caja.x, caja.y, caja.width]);
  };
  const antes = await posicionFija();
  await page.getByRole('navigation', { name: 'Secciones del tablero' }).getByRole('link', { name: /^Necesitan mi acción/ }).click();
  await verificar(2);
  await page.getByRole('radio', { name: 'Lista', exact: true }).check();
  await verificar(4);
  expect(await posicionFija()).toEqual(antes);
  await expect(page.getByRole('radio', { name: 'Lista', exact: true })).toBeFocused();
  await page.getByRole('radio', { name: 'Línea', exact: true }).check();
  await verificar(6);
  await expect(lateral).toBeHidden();
  await expect(migas).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('radio', { name: 'Tablero', exact: true }).check();
  await expect(page.getByRole('grid')).toBeVisible();
  await verificar(6);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-animaciones-pausadas', '');
    window.dispatchEvent(new Event('pilas:pausa-animaciones'));
  });
  await page.getByRole('radio', { name: 'Lista', exact: true }).check();
  await expect(page.getByRole('list', { name: 'Trabajos de Necesitan mi acción' })).toBeVisible();
  await verificar(6);
});

test('la vista Lista elegida en el inicio prevalece sobre una preferencia previa de Tablero', async ({ page }) => {
  await montarApi(page);
  await page.addInitScript(() => {
    localStorage.setItem('pilas:tablero:preferencias', '{"vista":"tablero"}');
  });
  await page.goto('/trabajos');
  await expect(page.getByRole('grid')).toBeVisible();
  await page.getByRole('radio', { name: 'Lista', exact: true }).check();
  await expect(page.getByRole('list', { name: 'Trabajos de Esta noche' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('list', { name: 'Trabajos de Esta noche' })).toBeVisible();
});

test('la barra horizontal queda en pantalla después de estrechar el panel y ampliar el texto', async ({ page }) => {
  await montarApi(page);
  await page.goto(`${RUTA}&desde=2026-12-10&hasta=2026-12-11`);
  await expect(page.getByRole('grid').getByRole('link').first()).toBeVisible();
  for (const width of [1100, 1024, 900]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => panel(page).evaluate((caja) => caja.getBoundingClientRect().bottom)).toBeLessThanOrEqual(900);
  }
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect.poll(() => panel(page).evaluate((caja) => caja.getBoundingClientRect().bottom)).toBeLessThanOrEqual(900);
});

for (const modo of ['claro', 'tunel'] as const) {
  test(`Línea muestra el cierre y la apertura a todo el ancho en ${modo}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-11T04:00:00Z'));
    if (modo === 'tunel') await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
    await page.goto(`/trabajos?vista=linea&noche=${NOCHE}&cierre=22:00&apertura=06:00`);
    const grafico = page.locator('.unifilar');
    await expect(grafico).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: 'Buscar trabajos o preguntar a Pilas' })).toBeVisible();
    await expect(page.locator('.noche-meta')).toContainText('Armado en este dispositivo');
    await expect(page.locator('.tb-origen')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Quitar filtro Esta noche' })).toHaveCount(0);
    await expect.poll(async () => (await page.locator('.tb-linea').boundingBox())!.width).toBeGreaterThanOrEqual(1180);
    await expect.poll(async () => (await grafico.boundingBox())!.y).toBeLessThanOrEqual(260);
    const eje = page.locator('.unifilar-desplazable');
    await expect(eje.getByText('Cierre 22:00', { exact: true })).toBeInViewport({ ratio: 0.98 });
    await expect(eje.getByText('Apertura 06:00', { exact: true })).toBeInViewport({ ratio: 0.98 });
  });
}

test('en móvil el alta tiene nombre accesible y vive con las vistas guardadas en Secciones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await montarApi(page);
  await page.goto('/trabajos?vista=tablero');
  await expect(page.getByRole('navigation', { name: 'Ruta de navegación' })).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Vistas guardadas' })).toBeHidden();
  // TABLERO-INICIO (TMP-156): «Importar reporte semanal» ocupa la primera fila y el alta pasa a la hoja Secciones.
  await expect(page.getByRole('link', { name: 'Importar reporte semanal', exact: true })).toBeVisible();
  await expect(page.locator('.tb-cabecera .tb-alta')).toBeHidden();
  const secciones = page.getByRole('button', { name: /^Secciones, estás en/ });
  await secciones.press('Enter');
  const hoja = page.getByRole('dialog', { name: 'Secciones' });
  await expect(hoja.getByRole('link', { name: /^Activos/ })).toBeVisible();
  const alta = hoja.getByRole('link', { name: 'Nuevo trabajo', exact: true });
  await expect(alta).toBeInViewport();
  await expect(alta).toHaveAccessibleName('Nuevo trabajo');
  await expect(alta.getByText('Nuevo trabajo', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(hoja).toBeHidden();
  await expect(secciones).toBeFocused();
  await secciones.press('Enter');
  await alta.focus();
  await expect(alta).toBeFocused();
  await alta.press('Enter');
  await expect(page).toHaveURL(/\/trabajo\/nuevo$/);
});

test('Esta noche vuelve al rango actual desde una noche explícita en Línea', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T16:59:59Z'));
  await montarApi(page);
  await page.goto(`/trabajos?vista=linea&noche=${SIGUIENTE_NOCHE}`);
  const abrirSecciones = page.getByRole('button', { name: /^Secciones, estás en/ });
  await abrirSecciones.press('Enter');
  const lateral = page.getByRole('navigation', { name: 'Secciones del tablero' });
  const estaNoche = lateral.getByRole('link', { name: /^Esta noche/ });
  const destino = new URL((await estaNoche.getAttribute('href'))!, page.url());
  expect(destino.searchParams.get('noche')).toBe(NOCHE);
  const lectura = page.waitForRequest((peticion) => {
    const url = new URL(peticion.url());
    return url.pathname === '/api/v2/tablero' && url.searchParams.get('desde') === NOCHE;
  });
  await estaNoche.click();
  const consulta = new URL((await lectura).url()).searchParams;
  expect(consulta.get('hasta')).toBe(SIGUIENTE_NOCHE);
  await expect(page).toHaveURL(new RegExp(`[?&]noche=${NOCHE}(?:&|$)`));
});
