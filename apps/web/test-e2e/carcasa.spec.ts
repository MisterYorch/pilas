import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { escribirFecha } from './fixtures/fecha-segmentada.js';

// ADR 0011: Trabajos · Cumplimiento · Más. Noche es la vista Línea del tablero y `/noche` sigue como alias.
const destinos = [
  { nombre: 'Trabajos', ruta: '/trabajos', titulo: /^(Mi turno|Esta noche|Trabajos)$/ },
  { nombre: 'Cumplimiento', ruta: '/cumplimiento', titulo: /^Cumplimiento$/ },
];

const tituloTrabajos = /^(Mi turno|Esta noche|Trabajos)$/;

const navegacion = (page: Page) => page.getByRole('navigation', { name: 'Principal' });
const masDestinos = (page: Page) => navegacion(page).getByRole('button', { name: /^Más/ });
const hojaDestinos = (page: Page) => page.getByRole('dialog', { name: 'Más destinos' });

async function abrirDesdeMas(page: Page, nombre: string) {
  await masDestinos(page).click();
  await hojaDestinos(page).getByRole('link', { name: new RegExp(`^${nombre} `) }).click();
}

// El popover entra con un fundido y escala 0,98: se mide cuando su animación termina.
async function asentarPopover(page: Page, nombre: string) {
  await page.getByRole('dialog', { name: nombre }).evaluate((popover) => Promise.all(popover.getAnimations({ subtree: true }).map((animacion) => animacion.finished)));
}

async function tabularHasta(page: Page, objetivo: Locator, tecla: 'Tab' | 'Shift+Tab' = 'Tab') {
  for (let intento = 0; intento < 30; intento++) {
    await page.keyboard.press(tecla);
    if (await objetivo.evaluate((elemento) => document.activeElement === elemento)) return;
  }
  await expect(objetivo).toBeFocused();
}

// Espera los módulos que arrancan en diferido. Las peticiones de datos y SSE pueden seguir abiertas.
async function esperarPrecarga(page: Page, ...pantallas: string[]) {
  await page.waitForFunction(async (prefijos) => {
    const recursos = performance.getEntriesByType('resource').map(({ name }) => name);
    const modulos = prefijos.map((prefijo) => recursos.find((url) => {
      const archivo = new URL(url).pathname.split('/').at(-1);
      return archivo?.startsWith(`${prefijo}-`) && archivo.endsWith('.js');
    }));
    if (!modulos.every((url) => url !== undefined)) return false;
    await Promise.all(modulos.map((url) => import(url)));
    return true;
  }, ['movimiento-funciones', ...pantallas]);
}

type Cuadro = {
  opacidad: number; x: number; y: number; saliente: boolean; tipo: string | null; entradaMs: string | null;
  pildoraX: number | null; pildoraAlineada: boolean; abriendo: boolean; ancho: number; duracionesOpacidad: number[];
};

// Empieza a observar antes de navegar y termina cuando la vista nueva se asienta.
async function muestrear(page: Page, navegar: () => Promise<unknown>, titulo: string | RegExp): Promise<Cuadro[]> {
  const registro = await page.evaluateHandle(() => {
    const cuadros: Cuadro[] = [];
    const saliente = document.querySelector('.transicion-pantalla');
    let cuadro = 0;
    const leer = () => {
      const pantalla = document.querySelector<HTMLElement>('.transicion-pantalla');
      if (!pantalla) return;
      const pildora = document.querySelector('[data-pildora="pildora-navegacion"]');
      const cajaPildora = pildora?.getBoundingClientRect();
      const cajaDestino = pildora?.parentElement?.getBoundingClientRect();
      const estilo = getComputedStyle(pantalla);
      const matriz = new DOMMatrixReadOnly(estilo.transform === 'none' ? undefined : estilo.transform);
      const duracionesOpacidad = pantalla.getAnimations().flatMap(({ effect }) => {
        if (!(effect instanceof KeyframeEffect) || !effect.getKeyframes().some((clave) => 'opacity' in clave)) return [];
        const duracion = effect.getComputedTiming().duration;
        return typeof duracion === 'number' && duracion > 0 ? [duracion] : [];
      });
      cuadros.push({
        opacidad: Number(estilo.opacity),
        saliente: pantalla === saliente,
        x: matriz.m41,
        y: matriz.m42,
        tipo: pantalla.dataset.transicion ?? null,
        entradaMs: pantalla.dataset.entradaMs ?? null,
        pildoraX: cajaPildora?.x ?? null,
        pildoraAlineada: Boolean(cajaPildora && cajaDestino && Math.abs(cajaPildora.x - cajaDestino.x) < 0.5
          && Math.abs(cajaPildora.width - cajaDestino.width) < 0.5),
        abriendo: pantalla.textContent?.includes('Abriendo pantalla…') ?? false,
        ancho: document.documentElement.scrollWidth,
        duracionesOpacidad,
      });
    };
    const paso = () => {
      leer();
      cuadro = requestAnimationFrame(paso);
    };
    paso();
    return {
      terminar() {
        cancelAnimationFrame(cuadro);
        leer();
        return cuadros;
      },
    };
  });

  let cuadros: Cuadro[];
  try {
    await navegar();
    const nueva = page.locator('.transicion-pantalla').filter({
      has: page.getByRole('heading', { name: titulo, level: 1, exact: true }),
    });
    await expect(nueva).toHaveCSS('opacity', '1');
    await expect(nueva).toHaveCSS('transform', 'none');
  } finally {
    // Detiene el muestreo también cuando falla la navegación o la vista no llega a asentarse.
    cuadros = await registro.evaluate((valor) => valor.terminar()).finally(() => registro.dispose());
  }
  return cuadros;
}

const intermedio = (valor: number, a: number, b: number) => valor > Math.min(a, b) + 0.5 && valor < Math.max(a, b) - 0.5;

function duracionesDeOpacidad(cuadros: Cuadro[], saliente: boolean) {
  return [...new Set(cuadros.filter((cuadro) => cuadro.saliente === saliente).flatMap((cuadro) => cuadro.duracionesOpacidad))];
}

test('Los destinos y Más se recorren con teclado, la píldora sigue a la activa y el rol se mantiene', async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 800 });
  await page.goto('/');
  await expect(page).toHaveURL(/\/trabajos$/);
  const main = page.getByRole('main');
  const salto = page.getByRole('link', { name: 'Saltar al contenido' });
  await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(salto).toBeFocused();

  // En Trabajos la búsqueda está en el tablero. Tras «Más» siguen indicador, campana, tren y rol.
  for (const nombre of ['Trabajos', 'Línea', 'Importar', 'Cumplimiento', 'Qué revisar primero']) {
    await page.keyboard.press('Tab');
    await expect(navegacion(page).getByRole('link', { name: nombre, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(masDestinos(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: /^Sincronización: / })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Avisos' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Modo Túnel' })).toBeFocused();
  const chipRol = page.getByRole('button', { name: 'Supervisor', exact: true });
  await page.keyboard.press('Tab');
  await expect(chipRol).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitemradio', { name: 'Supervisor', checked: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: 'Mantenedor' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: 'Operador' })).toBeFocused();
  await page.keyboard.press('Enter');
  const chipOperador = page.getByRole('button', { name: 'Operador', exact: true });
  await expect(chipOperador).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Modo Túnel' })).toBeFocused();

  // Desde el salto se avanza al primer enlace; tras navegar se vuelve desde main hacia la cabecera.
  await salto.focus();
  let tecla: 'Tab' | 'Shift+Tab' = 'Tab';
  for (const { nombre, ruta, titulo } of destinos.slice(1).concat(destinos[0]!)) {
    const enlace = navegacion(page).getByRole('link', { name: nombre, exact: true });
    await tabularHasta(page, enlace, tecla);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${ruta}$`));
    await expect(main.getByRole('heading', { level: 1, name: titulo })).toBeVisible();
    await expect(enlace).toHaveAttribute('aria-current', 'page');
    await expect(enlace.locator('[data-pildora="pildora-navegacion"]')).toHaveCount(1);
    await expect(page.locator('[data-pildora="pildora-navegacion"]')).toHaveCount(1);
    await expect(main).toBeFocused();
    await expect(chipOperador).toBeVisible();
    tecla = 'Shift+Tab';
  }

  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Cumplimiento' })).toBeVisible();
  const mas = masDestinos(page);
  await mas.focus();
  await page.keyboard.press('Enter');
  const hoja = hojaDestinos(page);
  await expect(hoja).toBeVisible();
  await expect(hoja.getByRole('list', { name: 'Otros destinos' }).getByRole('link')).toHaveText([
    /^Plan preventivo/, 'Avisos', 'API',
  ]);
  // UI-0700: el crédito de los iconos sale de Más y queda en el pie de la carcasa.
  await expect(hoja.getByRole('link', { name: 'Iconos de Streamline' })).toHaveCount(0);
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Iconos de Streamline' })).toBeVisible();
  const api = hoja.getByRole('link', { name: 'API', exact: true });
  await api.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/conectar-ia$/);
  await expect(hoja).toBeHidden();
  await expect(page.getByRole('main')).toBeFocused();
  await expect(mas).toHaveAccessibleName('Más, estás en API');
  await mas.click();
  await expect(api).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(mas).toBeFocused();

  await page.goto('/inspeccion/sintetica-42');
  await expect(page.getByRole('heading', { name: 'Inspección' })).toBeVisible();
  await expect(navegacion(page).getByRole('link')).toHaveCount(5);
  await expect(navegacion(page).getByRole('link', { name: 'Trabajos' })).toHaveAttribute('aria-current', 'location');
  await page.goto('/inspeccion');
  await expect(page).toHaveURL(/\/trabajos$/);
  await expect(page.getByRole('heading', { name: 'Esta noche', level: 1 })).toBeVisible();
  await page.goto('/entrega');
  await expect(page).toHaveURL(/\/entrega$/);
  await expect(page.getByRole('heading', { name: 'Entrega de vía' })).toBeVisible();
  await expect(navegacion(page).getByRole('link')).toHaveCount(5);
});

test('el cambio de pantalla dura 160 ms con 6 px, la píldora se desliza y lista → detalle va en dirección', async ({ page }) => {
  await page.goto('/trabajos');
  await expect(page.getByRole('heading', { name: tituloTrabajos, level: 1 })).toBeVisible();
  await esperarPrecarga(page, 'cumplimiento');

  const xOrigen = (await navegacion(page).getByRole('link', { name: /^(Mi turno|Trabajos)$/ }).boundingBox())!.x;
  const xCumplimiento = (await navegacion(page).getByRole('link', { name: 'Cumplimiento' }).boundingBox())!.x;
  const cumplimiento = navegacion(page).getByRole('link', { name: 'Cumplimiento' });
  const cambio = await muestrear(page, () => cumplimiento.click(), 'Cumplimiento');
  const entrando = cambio.filter((cuadro) => !cuadro.saliente && cuadro.opacidad > 0 && cuadro.opacidad < 1);
  expect(entrando.length, 'la pantalla nueva se funde en varios cuadros').toBeGreaterThan(2);
  expect(entrando.some((cuadro) => cuadro.y > 0 && cuadro.y <= 6), 'sube desde 6 px como mucho').toBe(true);
  expect(entrando.every((cuadro) => cuadro.x === 0)).toBe(true);
  expect(cambio.at(-1)).toMatchObject({ opacidad: 1, x: 0, y: 0, tipo: 'pantalla', entradaMs: '160' });
  expect(cambio.some((cuadro) => cuadro.abriendo), 'una pantalla precargada no muestra «Abriendo pantalla…»').toBe(false);
  expect(duracionesDeOpacidad(cambio, true), 'salida de la pantalla anterior').toEqual([120]);
  expect(duracionesDeOpacidad(cambio, false), 'entrada de Cumplimiento').toEqual([160]);
  expect(
    cambio.some((cuadro) => cuadro.pildoraX !== null && intermedio(cuadro.pildoraX, xOrigen, xCumplimiento)),
    'la píldora pasa por posiciones intermedias',
  ).toBe(true);

  await page.goto('/zona/inexistente');
  await expect(page.getByRole('heading', { name: 'Pantalla no disponible' })).toBeVisible();
  await esperarPrecarga(page);
  const volver = page.getByRole('main').getByRole('link', { name: /Volver a/ });
  const atras = await muestrear(page, () => volver.click(), tituloTrabajos);
  expect(atras.at(-1)).toMatchObject({ tipo: 'detalle-atras', entradaMs: '200', opacidad: 1, x: 0 });
  expect(atras.some((cuadro) => cuadro.tipo === 'detalle-atras' && cuadro.x < 0 && cuadro.x >= -24), 'vuelve desde la izquierda').toBe(true);

  const adelante = await muestrear(page, () => page.goBack(), 'Pantalla no disponible');
  expect(adelante.some((cuadro) => cuadro.tipo === 'detalle-adelante' && cuadro.x > 0 && cuadro.x <= 24), 'entra al detalle desde la derecha').toBe(true);
});

test('con movimiento reducido la pantalla solo se funde en 120 ms y la píldora salta', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await page.goto('/trabajos');
    await expect(page.getByRole('heading', { name: tituloTrabajos, level: 1 })).toBeVisible();
    await esperarPrecarga(page, 'cumplimiento');
    const cumplimiento = navegacion(page).getByRole('link', { name: 'Cumplimiento' });
    const cambio = await muestrear(page, () => cumplimiento.click(), 'Cumplimiento');
    expect(cambio.every((cuadro) => cuadro.x === 0 && cuadro.y === 0), 'nada se desplaza').toBe(true);
    expect(cambio.at(-1)).toMatchObject({ opacidad: 1, tipo: 'pantalla', entradaMs: '120' });
    expect(cambio.every((cuadro) => cuadro.pildoraAlineada), 'la pastilla siempre coincide con el destino activo').toBe(true);
    expect(cambio.filter((cuadro) => cuadro.saliente).every((cuadro) => cuadro.opacidad === 1 || cuadro.opacidad === 0), 'la pantalla anterior no se desvanece').toBe(true);
    expect(duracionesDeOpacidad(cambio, true), 'sin animación de salida').toEqual([]);
    expect(duracionesDeOpacidad(cambio, false), 'fundido de entrada').toEqual([120]);
    const tokens = await page.evaluate(() => {
      const muestra = document.body.appendChild(document.createElement('div'));
      muestra.style.transition = 'opacity var(--mov-pantalla)';
      const css = getComputedStyle(muestra);
      const valor = [css.transitionDuration, css.transitionTimingFunction, getComputedStyle(document.documentElement).getPropertyValue('--mov-pantalla-desplazamiento').trim()];
      muestra.remove();
      return valor;
    });
    expect(tokens).toEqual(['0.12s', 'linear', '0px']);
  } finally {
    await context.close();
  }
});

test('el dock móvil, la hoja «Más», el modo túnel y las fuentes funcionan sin internet', async ({ browser, baseURL }) => {
  const origenLocal = new URL(baseURL!).origin;
  const context = await browser.newContext({ baseURL, viewport: { width: 320, height: 800 }, serviceWorkers: 'block' });
  try {
    const externas: string[] = [];
    const fuentes = new Set<string>();
    await context.route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origenLocal) {
        externas.push(url.hostname);
        return route.abort();
      }
      if (request.resourceType() === 'font') fuentes.add(url.pathname);
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto('/noche');
    const dock = navegacion(page);
    const caja = await dock.boundingBox();
    expect(caja?.y).toBeGreaterThan(600);
    await expect(dock.getByRole('link')).toHaveCount(2);
    const enDock = [...destinos.map(({ nombre }) => dock.getByRole('link', { name: nombre, exact: true })), masDestinos(page)];
    for (const destino of enDock) await expect(destino).toBeInViewport();

    const mas = masDestinos(page);
    await mas.focus();
    await page.keyboard.press('Enter');
    const hoja = hojaDestinos(page);
    await expect(hoja).toBeVisible();
    await expect(hoja.getByRole('link', { name: 'Importar' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(hoja).toBeHidden();
    await expect(mas).toBeFocused();

    await abrirDesdeMas(page, 'Qué revisar primero');
    await expect(page).toHaveURL(/\/auditar$/);
    await expect(hoja).toBeHidden();
    await expect(mas).toHaveAccessibleName('Más, estás en Qué revisar primero');
    await expect(mas.locator('[data-pildora="pildora-navegacion"]')).toHaveCount(1);
    await expect(page.getByRole('main')).toBeFocused();

    const revisarMandos = (minimo: { texto: number; alto: number; ancho: number }) => page.locator('.navegacion-enlace, .rol-opcion').evaluateAll(
      (mandos, { texto, alto, ancho }) => mandos.flatMap((mando) => {
        const etiqueta = mando.querySelector('.navegacion-texto, .rol-opcion > span:last-child')!;
        const caja = mando.getBoundingClientRect();
        const propia = etiqueta.getBoundingClientRect();
        const problemas = [];
        if (propia.left < caja.left - 0.5 || propia.right > caja.right + 0.5) problemas.push('recortada');
        if (parseFloat(getComputedStyle(etiqueta).fontSize) < texto) problemas.push('texto pequeño');
        if (caja.height < alto) problemas.push('objetivo bajo');
        if (caja.width < ancho) problemas.push('objetivo estrecho');
        return problemas.map((problema) => `${etiqueta.textContent}: ${problema}`);
      }),
      minimo,
    );
    expect(await revisarMandos({ texto: 13, alto: 44, ancho: 48 }), 'Planificación a 320 px').toEqual([]);

    // Los destinos y las opciones del rol conservan el tamaño de toque y la escala de texto.
    const chipRol = page.getByRole('button', { name: 'Supervisor', exact: true });
    const revisarRol = async (minimo: { texto: number; alto: number; ancho: number }) => {
      await chipRol.click();
      await expect(page.getByRole('menuitemradio', { name: 'Operador' })).toBeVisible();
      await page.getByRole('menu', { name: 'Rol simulado' }).evaluate(async (menu) => {
        await document.fonts.ready;
        await Promise.all(menu.getAnimations({ subtree: true }).map((a) => a.finished));
      });
      const problemas = await revisarMandos(minimo);
      await expect(page.getByRole('menuitemradio'), 'los tres roles se miden').toHaveCount(3);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menuitemradio', { name: 'Operador' })).toBeHidden();
      await expect(chipRol).toBeFocused();
      return problemas;
    };
    expect(await revisarRol({ texto: 13, alto: 44, ancho: 48 }), 'rol en Planificación a 320 px').toEqual([]);
    expect((await chipRol.boundingBox())!.height, 'el chip de rol cabe en la cabecera de 52').toBeLessThanOrEqual(44);
    expect(await page.evaluate(() => Math.round(document.querySelector('header.barra')!.getBoundingClientRect().height)), 'cabecera móvil de una o dos filas').toBeLessThanOrEqual(104);

    const tunel = page.getByRole('button', { name: 'Modo Túnel' });
    await tunel.focus();
    await page.keyboard.press('Space');
    await expect(tunel).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-tema', 'oscuro');
    await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await expect(dock.getByRole('link')).toHaveCount(2);
    for (const destino of enDock) await expect(destino).toBeInViewport();
    await mas.click();
    await expect(hoja.getByRole('link', { name: 'Qué revisar primero Prioridad por riesgo, decidida antes de bajar', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.keyboard.press('Escape');
    await expect(mas).toBeFocused();
    for (const ancho of [320, 360, 390]) {
      await page.setViewportSize({ width: ancho, height: 800 });
      expect(await revisarMandos({ texto: 16, alto: 56, ancho: 56 }), `Túnel a ${ancho} px: la regla de 16 y objetivos de 56`).toEqual([]);
      expect(await revisarRol({ texto: 16, alto: 56, ancho: 56 }), `rol en Túnel a ${ancho} px`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(ancho);
      // Túnel móvil: el rol sigue legible y `main` conserva todo el ancho útil.
      const medidas = await page.evaluate(() => ({
        cabecera: Math.round(document.querySelector('header.barra')!.getBoundingClientRect().height),
        main: Math.round(document.querySelector('main')!.getBoundingClientRect().width),
      }));
      expect(medidas.main, `Túnel a ${ancho} px`).toBe(ancho);
      expect(medidas.cabecera).toBeLessThanOrEqual(104);
    }
    await page.setViewportSize({ width: 320, height: 800 });

    const cargadas = await page.evaluate(async () => {
      const fuentesLocales = ['650 28px "Geist Variable"', '400 16px "Geist Variable"', '400 16px "Geist Mono Variable"'];
      return Promise.all(fuentesLocales.map(async (font) => (await document.fonts.load(font)).some((face) => face.status === 'loaded')));
    });
    expect(cargadas).toEqual([true, true, true]);
    expect(fuentes.size, 'Geist y Geist Mono; Newsreader se retiró de la UI (v4)').toBeGreaterThanOrEqual(2);
    expect([...fuentes].some((ruta) => ruta.includes('newsreader'))).toBe(false);
    const tipografia = await page.evaluate(() => {
      const h1 = getComputedStyle(document.querySelector('main h1')!);
      return { titular: h1.fontFamily.split(',')[0], cuerpo: getComputedStyle(document.body).fontSize };
    });
    expect(tipografia).toEqual({ titular: '"Geist Variable"', cuerpo: '18px' });

    const movimiento = () => page.evaluate(() => {
      const muestra = document.body.appendChild(document.createElement('div'));
      muestra.style.animation = 'verificar var(--mov-trazo)';
      muestra.style.transitionDuration = 'var(--mov-reordenar-retraso-max)';
      const css = getComputedStyle(muestra);
      const trazo = [css.animationDuration, css.animationTimingFunction, css.animationDelay];
      const demora = css.transitionDuration;
      muestra.style.animation = 'verificar var(--mov-fundido)';
      const fundido = css.animationDuration;
      muestra.style.animation = 'verificar var(--mov-pantalla)';
      const pantalla = [css.animationDuration, css.animationTimingFunction];
      muestra.remove();
      return { trazo, demora, fundido, pantalla };
    });
    expect(await movimiento()).toEqual({
      trazo: ['1.2s', 'cubic-bezier(0.77, 0, 0.175, 1)', '0.25s'], demora: '0.1s', fundido: '0.12s',
      pantalla: ['0.16s', 'cubic-bezier(0.22, 1, 0.36, 1)'],
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await movimiento()).toEqual({
      trazo: ['0s', 'linear', '0s'], demora: '0s', fundido: '0.12s', pantalla: ['0.12s', 'linear'],
    });
    expect(externas).toEqual([]);
  } finally {
    await context.close();
  }
});

// Recorre con Tab y anota cada foco que la navegación fija tapa, aunque sea en parte (WCAG 2.2, 2.4.11).
async function focosTapados(page: Page, pulsaciones: number) {
  const tapados: string[] = [];
  for (let i = 0; i < pulsaciones; i++) {
    await page.keyboard.press('Tab');
    await page.evaluate(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))));
    const tapado = await page.evaluate(() => {
      const foco = document.activeElement as HTMLElement | null;
      const barra = document.querySelector('nav[aria-label="Principal"]');
      if (!foco || !barra || foco === document.body || barra.contains(foco) || foco.closest('[role="dialog"]')) return null;
      const caja = foco.getBoundingClientRect();
      if (caja.height > window.innerHeight / 2) return null;
      const fija = barra.getBoundingClientRect();
      const solape = Math.min(caja.bottom, fija.bottom) - Math.max(caja.top, fija.top);
      const nombre = (foco.getAttribute('aria-label') ?? foco.textContent ?? foco.tagName).trim().slice(0, 40);
      return solape > 0 && Math.min(caja.right, fija.right) > Math.max(caja.left, fija.left) ? `${nombre}: ${Math.round(solape)} px bajo la navegación` : null;
    });
    if (tapado) tapados.push(tapado);
  }
  return tapados;
}

for (const ancho of [320, 390]) {
  test(`a ${ancho} × 480 px en Túnel el dock nunca tapa el foco al tabular (P1-1)`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 480 });
    await page.goto('/auditar');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Modo Túnel' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    await page.getByRole('button', { name: 'Modo Túnel' }).focus();

    const consultar = page.getByRole('button', { name: 'Consultar noche' });
    for (let intento = 0; intento < 30 && !(await consultar.evaluate((boton) => document.activeElement === boton)); intento++) {
      await page.keyboard.press('Tab');
    }
    await expect(consultar).toBeFocused();
    await page.evaluate(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))));
    // Nueve puntos dentro del botón: todos deben caer en el botón, ninguno en el dock.
    const puntos = await consultar.evaluate((boton) => {
      const caja = boton.getBoundingClientRect();
      const fuera: string[] = [];
      for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.1, 0.5, 0.9]) {
        const x = caja.left + caja.width * fx;
        const y = caja.top + caja.height * fy;
        const arriba = document.elementFromPoint(x, y);
        if (!arriba || !boton.contains(arriba)) fuera.push(`${Math.round(x)},${Math.round(y)}`);
      }
      return fuera;
    });
    expect(puntos, 'Consultar noche visible por completo').toEqual([]);

    // Túnel se conserva al cargar otra página de la pestaña (TMP-52 P2-3): Noche abre ya en Túnel.
    await page.goto('/noche');
    await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    await expect(page.getByRole('button', { name: 'Modo Túnel' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Modo Túnel' }).focus();
    expect(await focosTapados(page, 40), `Noche a ${ancho} px en Túnel`).toEqual([]);
  });
}

test('el movimiento reducido se aplica en vivo al cambiar la preferencia con la pestaña abierta (P1-2)', async ({ page }) => {
  await page.goto('/trabajos');
  await expect(page.getByRole('heading', { name: tituloTrabajos, level: 1 })).toBeVisible();
  await esperarPrecarga(page, 'cumplimiento');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const cumplimiento = navegacion(page).getByRole('link', { name: 'Cumplimiento' });
  const reducido = await muestrear(page, () => cumplimiento.click(), 'Cumplimiento');
  expect(reducido.every((cuadro) => cuadro.x === 0 && cuadro.y === 0), 'nada se desplaza tras activar la reducción').toBe(true);
  expect(reducido.at(-1)).toMatchObject({ opacidad: 1, tipo: 'pantalla', entradaMs: '120' });

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.getByRole('heading', { name: 'Cumplimiento', level: 1 })).toBeVisible();
  const trabajos = navegacion(page).getByRole('link', { name: /^(Mi turno|Trabajos)$/ });
  const normal = await muestrear(page, () => trabajos.click(), tituloTrabajos);
  expect(normal.some((cuadro) => cuadro.y > 0 && cuadro.y <= 6), 'vuelve a subir 6 px al quitarla').toBe(true);
  expect(normal.at(-1)).toMatchObject({ opacidad: 1, tipo: 'pantalla', entradaMs: '160' });
});

async function prepararIntervencion(request: APIRequestContext, id: string, fecha: string) {
  const evento = await request.post('/api/eventos', { data: {
    id,
    tipo: 'intervencion-programada',
    payload: {
      numeroIot: id, empresa: 'Empresa sintética', tipo: 'inspeccion', descripcion: 'Revisión de carcasa sintética',
      sistema: 'bombeo', categoriaRiesgo: 'media', inicio: { fecha },
      zona: { codigo: 'Z-CARCASA', nombre: 'Zona sintética', tipo: 'estacion', ordenLineal: 1 },
      fuente: { documento: 'Plan sintético' },
    },
  } });
  expect(evento.ok()).toBe(true);
}

test('Atrás y Adelante conservan la dirección del detalle y la transición no ensancha la página (P2-3, P2-1)', async ({ page, request }) => {
  const id = 'carcasa-sintetica-historial';
  const fecha = '2031-03-11';
  await prepararIntervencion(request, id, fecha);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/noche');
  // FICHA-MOVIL (TMP-96): /inspeccion/:id abre la ficha del trabajo en su sección; su módulo es `ficha-rutas`.
  await esperarPrecarga(page, 'auditar', 'ficha-rutas');
  await abrirDesdeMas(page, 'Qué revisar primero');
  await expect(page).toHaveURL(/\/auditar$/);
  await escribirFecha(page.getByRole('group', { name: 'Inicio de la noche' }), fecha);
  await page.getByRole('button', { name: 'Consultar noche' }).click();
  const tarjeta = page.getByRole('list', { name: 'Intervenciones', exact: true }).getByRole('listitem').first();
  await expect(tarjeta).toContainText('Revisión de carcasa sintética');

  const abrir = tarjeta.getByRole('link', { name: /^Inspeccionar Revisión de carcasa sintética/ });
  const alDetalle = await muestrear(page, () => abrir.click(), /^Inspección/);
  await expect(page).toHaveURL(new RegExp(`/inspeccion/${id}$`));
  const resumen = (cuadros: { tipo: string | null; x: number }[]) => [...new Set(cuadros.map(({ tipo, x }) => `${tipo}:${Math.round(x)}`))].join(' ');
  expect(alDetalle.some((cuadro) => cuadro.tipo === 'detalle-adelante' && cuadro.x > 0), `entra al detalle desde la derecha (${resumen(alDetalle)})`).toBe(true);
  expect(Math.max(...alDetalle.map((cuadro) => cuadro.ancho)), 'sin desplazamiento horizontal durante la entrada').toBe(390);

  const deVuelta = await muestrear(page, () => page.goBack(), 'Qué revisar primero');
  await expect(page).toHaveURL(/\/auditar$/);
  expect(deVuelta.some((cuadro) => cuadro.tipo === 'detalle-atras' && cuadro.x < 0), `Atrás vuelve desde la izquierda (${resumen(deVuelta)})`).toBe(true);

  const otraVez = await muestrear(page, () => page.goForward(), /^Inspección/);
  await expect(page).toHaveURL(new RegExp(`/inspeccion/${id}$`));
  expect(otraVez.some((cuadro) => cuadro.tipo === 'detalle-adelante' && cuadro.x > 0), `Adelante entra otra vez desde la derecha (${resumen(otraVez)})`).toBe(true);
  expect(otraVez.some((cuadro) => cuadro.tipo === 'pantalla'), 'Adelante no se trata como cambio de sección').toBe(false);
  expect(Math.max(...otraVez.map((cuadro) => cuadro.ancho))).toBe(390);
});

test('a 721 px en Túnel la barra de escritorio cabe entera, sin desplazamiento horizontal (P2-1)', async ({ page }) => {
  await page.setViewportSize({ width: 721, height: 800 });
  await page.goto('/noche');
  await page.getByRole('button', { name: 'Modo Túnel' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
  for (const { nombre } of destinos) await expect(navegacion(page).getByRole('link', { name: nombre, exact: true })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(721);
  // Cabe en una sola fila por el relleno compacto; flex-wrap es solo la red para zoom o texto ampliado.
  await expect(masDestinos(page)).toBeInViewport({ ratio: 1 });
  await expect(navegacion(page).getByRole('link')).toHaveCount(2);
  const filas = await navegacion(page).locator('.navegacion-enlace').evaluateAll((mandos) =>
    new Set(mandos.map((mando) => Math.round(mando.getBoundingClientRect().top))).size);
  expect(filas, 'una sola fila a 721 px').toBe(1);
});

// Dictamen V4-SISTEMA P1-5 (WCAG 2.4.3): un Tab pulsado mientras sale la vista anterior no cae en ella ni salta a los
// créditos del pie; llega al primer control del destino. Se prueba con movimiento normal y reducido, en sección y detalle.
for (const reducido of [false, true]) {
  test(`un Tab temprano durante la salida llega al destino${reducido ? ' (movimiento reducido)' : ''} (P1-5)`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, reducedMotion: reducido ? 'reduce' : 'no-preference' });
    try {
      const page = await context.newPage();
      for (const { desde, enlace, titulo } of [
        { desde: '/sistema', enlace: page.getByRole('main').locator('a.ui-tarjeta-enlace[href="/inspeccion/demo"]'), titulo: /Inspecci/ },
        { desde: '/noche', enlace: navegacion(page).getByRole('link', { name: 'Cumplimiento', exact: true }), titulo: /Cumplimiento/ },
      ]) {
        await page.goto(desde);
        await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
        await page.waitForLoadState('networkidle');
        await enlace.focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('main')).toBeFocused();
        // La vista saliente es inerte desde el primer cuadro de su salida.
        const saliente = page.locator('.transicion-pantalla[data-saliendo]');
        if (await saliente.count()) await expect(saliente).toHaveAttribute('inert', '');
        await page.keyboard.press('Tab');
        await expect(page.getByRole('main').getByRole('heading', { level: 1, name: titulo })).toBeVisible();
        const lugarDelFoco = () => page.evaluate(() => {
          const activo = document.activeElement;
          const vista = document.querySelector('.transicion-pantalla:not([data-saliendo])');
          if (activo === document.querySelector('main')) return 'main';
          return activo && vista?.contains(activo) ? 'destino' : `fuera: ${activo?.textContent?.slice(0, 40)}`;
        });
        await expect.poll(lugarDelFoco, { message: 'el Tab retenido llega al primer control del destino' }).toBe('destino');
        await expect(page.locator('.carcasa-creditos a').first()).not.toBeFocused();
      }
    } finally {
      await context.close();
    }
  });
}

// Dictamen REV2-V4 P1-1 (WCAG 2.4.3): al elegir un destino de la hoja «Más» la hoja devuelve el foco a <main> antes
// de que la ruta nueva se confirme. Un Tab pulsado en ese instante no entra en la pantalla anterior (Cumplimiento,
// «Exportar a Excel»): queda retenido y llega al primer control del destino.
for (const { reducido, movil } of [{ reducido: false, movil: false }, { reducido: true, movil: false }, { reducido: false, movil: true }]) {
  const variante = movil ? ' (390 px en Túnel al 200 %)' : reducido ? ' (movimiento reducido)' : '';
  test(`un Tab temprano tras elegir en «Más» llega al destino${variante} (REV2 P1-1)`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL, reducedMotion: reducido ? 'reduce' : 'no-preference', viewport: movil ? { width: 390, height: 844 } : { width: 1080, height: 800 },
    });
    try {
      const page = await context.newPage();
      const nombreDestino = movil ? 'Qué revisar primero' : 'Plan preventivo';
      const rutaDestino = movil ? '/auditar' : '/preventivo';
      await page.goto('/cumplimiento');
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
      if (movil) {
        await page.getByRole('banner').getByRole('button', { name: 'Modo Túnel' }).click();
        await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
      }
      await page.waitForLoadState('networkidle');
      // Se anota todo foco que caiga en la pantalla de salida desde que se elige el destino.
      await page.evaluate(() => {
        const registro: string[] = [];
        (window as unknown as { focosSalida: string[] }).focosSalida = registro;
        document.addEventListener('focusin', (evento) => {
          if (location.pathname === '/cumplimiento') return;
          const objetivo = evento.target as HTMLElement;
          const vista = objetivo.closest?.('.transicion-pantalla');
          if (vista?.querySelector('h1')?.textContent?.includes('Cumplimiento')) registro.push(objetivo.textContent?.slice(0, 40) ?? '');
        }, true);
      });
      const mas = navegacion(page).getByRole('button', { name: 'Más', exact: true });
      await mas.focus();
      await page.keyboard.press('Enter');
      const destino = page.getByRole('dialog').getByRole('link', { name: nombreDestino });
      await expect(destino).toBeVisible();
      await destino.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('main')).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('main').getByRole('heading', { level: 1, name: nombreDestino })).toBeVisible();
      const lugarDelFoco = () => page.evaluate((ruta) => {
        const activo = document.activeElement;
        const vista = document.querySelector('.transicion-pantalla:not([data-saliendo])');
        if (activo === document.querySelector('main')) return 'main';
        return activo && vista?.contains(activo) && location.pathname === ruta ? 'destino' : `fuera: ${activo?.textContent?.slice(0, 40)}`;
      }, rutaDestino);
      await expect.poll(lugarDelFoco, { message: `el Tab retenido llega al primer control de ${nombreDestino}` }).toBe('destino');
      expect(await page.evaluate(() => (window as unknown as { focosSalida: string[] }).focosSalida), 'ningún foco en Cumplimiento').toEqual([]);
    } finally {
      await context.close();
    }
  });
}

// Ctrl+Intro deja la pestaña original en su sitio. El Tab sigue el orden del panel o de la hoja.
for (const ancho of [390, 1280]) {
  test(`Ctrl+Intro en un destino de «Más» conserva la pestaña original a ${ancho} px (REV3 P2-2)`, async ({ page, context }) => {
    await page.setViewportSize({ width: ancho, height: 800 });
    await page.goto('/cumplimiento');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
    await masDestinos(page).press('Enter');
    const panel = hojaDestinos(page);
    const destino = panel.getByRole('link', { name: ancho === 390 ? /Qué revisar primero/ : 'Avisos', exact: ancho === 1280 });
    await destino.focus();
    const [nueva] = await Promise.all([context.waitForEvent('page'), page.keyboard.press('Control+Enter')]);
    await nueva.close();
    await expect(page).toHaveURL(/\/cumplimiento$/);
    await expect(panel).toBeVisible();
    await expect(destino).toBeFocused();
    await page.keyboard.press('Tab');
    const sincronizacion = panel.getByText('Sincronización', { exact: true });
    if (ancho === 390) {
      await expect(panel.getByRole('link', { name: 'API', exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(sincronizacion).toBeFocused();
      await expect(panel.locator(':focus')).toHaveCount(1);
    } else {
      // UI-0700: sin páginas internas ni créditos en Más.
      await expect(panel.getByRole('link', { name: 'API', exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(sincronizacion).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(panel.getByRole('button', { name: 'Pausar animaciones' })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('banner').getByRole('button', { name: 'Buscar', exact: true })).toBeFocused();
    }
  });
}

// Dictamen V4-SISTEMA P1-2 (WCAG 1.4.4 y 1.4.10): con el texto al 200 % ningún destino del dock ni su foco salen del
// dock ni de la pantalla; el dock crece en filas y su alto real queda reservado al final del contenido.
for (const ancho of [320, 390]) {
  for (const tunel of [false, true]) {
    test(`a ${ancho} px${tunel ? ' en Túnel' : ''} con texto al 200 % el dock conserva todos sus destinos (P1-2)`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 740 });
      await page.goto('/trabajos');
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
      if (tunel) await page.getByRole('button', { name: 'Modo Túnel' }).click();
      for (const raiz of ['16px', '32px']) {
        await page.evaluate((tamano) => { document.documentElement.style.fontSize = tamano; }, raiz);
        await page.evaluate(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))));
        const medida = await page.evaluate(() => {
          const dock = document.querySelector<HTMLElement>('nav.ui-barra-inferior')!;
          const caja = dock.getBoundingClientRect();
          const controles = [...dock.querySelectorAll<HTMLElement>('.navegacion-enlace')].map((control) => {
            const r = control.getBoundingClientRect();
            const texto = control.querySelector<HTMLElement>('.navegacion-texto')!;
            const estilo = getComputedStyle(texto);
            const modoIcono = estilo.clipPath !== 'none';
            return {
              nombre: texto.textContent, izquierda: r.left, derecha: r.right, arriba: r.top, abajo: r.bottom,
              modoIcono, iconoVisible: control.querySelector('.navegacion-icono')?.checkVisibility() ?? false,
              textoDesborda: texto.scrollWidth > texto.clientWidth + 1, letra: parseFloat(estilo.fontSize),
            };
          });
          const relleno = parseFloat(getComputedStyle(document.querySelector('main')!).paddingBlockEnd);
          return { caja: { izquierda: caja.left, derecha: caja.right, arriba: caja.top, abajo: caja.bottom, alto: caja.height }, controles, relleno, ancho: innerWidth };
        });
        expect(medida.controles.map(({ nombre }) => nombre)).toEqual(['Trabajos', 'Cumplimiento', 'Más']);
        for (const control of medida.controles) {
          // El anillo de foco (2 px de contorno y 2 de separación) también cabe en la pantalla.
          expect(control.izquierda, `${control.nombre} empieza dentro del dock`).toBeGreaterThanOrEqual(medida.caja.izquierda - 0.5);
          expect(control.derecha, `${control.nombre} termina dentro del dock`).toBeLessThanOrEqual(medida.caja.derecha + 0.5);
          expect(control.arriba).toBeGreaterThanOrEqual(medida.caja.arriba - 0.5);
          expect(control.abajo).toBeLessThanOrEqual(medida.caja.abajo + 0.5);
          expect(control.izquierda - 4).toBeGreaterThanOrEqual(0);
          expect(control.derecha + 4).toBeLessThanOrEqual(medida.ancho);
          if (control.modoIcono) expect(control.iconoVisible, `${control.nombre} conserva su icono`).toBe(true);
          else expect(control.textoDesborda, `${control.nombre} no recorta su etiqueta`).toBe(false);
          expect(control.letra, 'la etiqueta no baja de 14 px').toBeGreaterThanOrEqual(14);
        }
        expect(medida.relleno, 'el final del contenido queda por encima del dock').toBeGreaterThanOrEqual(medida.caja.alto);
      }
    });
  }
}

// La cabecera móvil conserva los cinco controles, incluida la etiqueta del rol.
for (const ancho of [320, 390]) {
  for (const tunel of [false, true]) {
    test(`a ${ancho} px${tunel ? ' en Túnel' : ''} la cabecera mantiene los controles legibles al 200 %`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 740 });
      await page.goto('/trabajos');
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
      if (tunel) await page.getByRole('button', { name: 'Modo Túnel' }).click();
      const cabecera = page.getByRole('banner');
      const buscar = cabecera.getByRole('button', { name: 'Buscar', exact: true });
      await expect(buscar).toBeVisible();
      await expect(cabecera.getByRole('button', { name: 'Abrir guía', exact: true })).toBeHidden();
      await expect(buscar).toHaveCSS('border-top-style', 'solid');
      await expect(cabecera.locator('svg.pilas-logo')).toBeVisible();
      for (const escala of [100, 200]) {
        await page.evaluate((escala) => { document.documentElement.style.fontSize = `${escala}%`; }, escala);
        // El rótulo visible conserva el tamaño ampliado y da su nombre accesible al menú.
        const nombreRol = escala === 200 ? 'Sup.' : 'Supervisor';
        const rol = cabecera.getByRole('button', { name: nombreRol, exact: true });
        await expect(rol).toHaveText(nombreRol, { useInnerText: true });
        await expect(rol).toHaveAttribute('aria-haspopup', 'menu');
        const cajas = await cabecera.evaluate((banner) => {
          const controles = [...banner.querySelectorAll<HTMLElement>('.barra-controles button')].filter((b) => b.getClientRects().length);
          return controles.map((b) => {
            const r = b.getBoundingClientRect();
            return { izquierda: r.left, arriba: r.top, derecha: r.right, abajo: r.bottom };
          });
        });
        expect(cajas).toHaveLength(5);
        for (const [i, caja] of cajas.entries()) {
          expect(caja.izquierda).toBeGreaterThanOrEqual(0);
          expect(caja.derecha).toBeLessThanOrEqual(ancho);
          for (const otra of cajas.slice(0, i)) {
            expect(caja.izquierda >= otra.derecha || caja.arriba >= otra.abajo, 'los controles no se solapan').toBe(true);
          }
        }
      }
      await buscar.click();
      await page.getByRole('button', { name: 'Abrir guía de Pilas', exact: true }).click();
      const guia = page.getByRole('dialog', { name: 'Guía de la noche' });
      await expect(guia.getByRole('textbox').first()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(buscar).toBeFocused();
    });
  }
}

// Dictamen REV2-V4 P2-4 (DESIGN.md y BRIEF §2): con puntero táctil a 320 y 390 px, Buscar, Abrir guía y el chip de
// rol tienen un área de toque de 44 × 44 como mínimo, y ninguna área de la cabecera pisa a otra.
for (const ancho of [320, 390]) {
  for (const tunel of [false, true]) {
    test(`a ${ancho} px táctil${tunel ? ' en Túnel' : ''} los controles de cabecera dan 44 × 44 sin solaparse (REV2 P2-4)`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ baseURL, viewport: { width: ancho, height: 740 }, hasTouch: true, isMobile: true });
      try {
        const page = await context.newPage();
        await page.goto('/trabajos');
        await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
        if (tunel) await page.getByRole('banner').getByRole('button', { name: 'Modo Túnel' }).tap();
        const areas = await page.getByRole('banner').evaluate((banner) =>
          [...banner.querySelectorAll<HTMLElement>('.barra-controles button')].filter((b) => b.getClientRects().length).map((boton) => {
            const caja = boton.getBoundingClientRect();
            const antes = getComputedStyle(boton, '::before');
            const estilo = getComputedStyle(boton);
            // El inset del ::before parte de la caja interior: lo que asoma fuera de la caja es el inset menos el borde
            // (dictamen REV3-V4 P2-1; antes se sumaba a la caja exterior y daba 44 donde el toque real era 42).
            const extra = (lado: string, borde: string) => (antes.content === 'none' ? 0 : Math.max(0, -parseFloat(lado || '0') - parseFloat(borde || '0')));
            return {
              nombre: boton.getAttribute('aria-label') ?? boton.innerText.trim(),
              izquierda: caja.left - extra(antes.left, estilo.borderLeftWidth), derecha: caja.right + extra(antes.right, estilo.borderRightWidth),
              arriba: caja.top - extra(antes.top, estilo.borderTopWidth), abajo: caja.bottom + extra(antes.bottom, estilo.borderBottomWidth),
            };
          }));
        for (const nombre of [/^Buscar/, /^Modo Túnel/, /^Supervisor$/]) {
          const area = areas.find((a) => nombre.test(a.nombre));
          expect(area, `${nombre} en la cabecera`).toBeTruthy();
          expect(area!.derecha - area!.izquierda, `${area!.nombre}: ancho del área`).toBeGreaterThanOrEqual(44);
          expect(area!.abajo - area!.arriba, `${area!.nombre}: alto del área`).toBeGreaterThanOrEqual(44);
        }
        for (const [i, area] of areas.entries()) {
          expect(area.izquierda, `${area.nombre} dentro de la pantalla`).toBeGreaterThanOrEqual(0);
          expect(area.derecha, `${area.nombre} dentro de la pantalla`).toBeLessThanOrEqual(ancho);
          for (const otra of areas.slice(0, i)) {
            expect(area.izquierda >= otra.derecha - 0.5 || area.arriba >= otra.abajo - 0.5, `${area.nombre} no pisa a ${otra.nombre}`).toBe(true);
          }
        }
      } finally {
        await context.close();
      }
    });
  }
}

test('TMP-145: a 320 × 480 en Túnel al 200 % el dock conserva los nombres y los iconos en una fila', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto('/trabajos');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('banner').getByRole('button', { name: 'Modo Túnel' }).click();
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
  await page.waitForTimeout(300);
  const dock = await navegacion(page).evaluate((nav) => {
    const enlaces = [...nav.querySelectorAll<HTMLElement>('.navegacion-enlace')];
    return {
      alto: nav.getBoundingClientRect().height,
      filas: new Set(enlaces.map((e) => Math.round(e.getBoundingClientRect().top))).size,
      destinos: enlaces.map((e) => {
        const caja = e.getBoundingClientRect();
        const icono = e.querySelector<HTMLElement>('.navegacion-icono')!;
        const r = icono.getBoundingClientRect();
        return { ancho: caja.width, alto: caja.height, dentro: r.left >= caja.left - 0.5 && r.right <= caja.right + 0.5, visible: icono.checkVisibility() };
      }),
      reserva: parseFloat(getComputedStyle(document.querySelector('main')!).paddingBlockEnd),
    };
  });
  expect(dock.destinos.length, 'todos los destinos en el dock').toBeGreaterThanOrEqual(3);
  expect(dock.filas, 'una fila de destinos').toBe(1);
  expect(dock.alto, 'menos del 15 % del alto').toBeLessThanOrEqual(480 * 0.15);
  expect(dock.reserva, 'el final del contenido reserva el alto real del dock').toBeGreaterThanOrEqual(dock.alto);
  for (const destino of dock.destinos) {
    expect(destino.ancho).toBeGreaterThanOrEqual(56);
    expect(destino.alto).toBeGreaterThanOrEqual(56);
    expect(destino.dentro && destino.visible).toBe(true);
  }
  const principal = navegacion(page);
  await expect(principal.getByRole('link', { name: 'Trabajos' })).toBeVisible();
  await expect(principal.getByRole('link', { name: 'Cumplimiento' })).toBeVisible();
  await expect(principal.getByRole('button', { name: 'Más' })).toBeVisible();
});

// Dictamen REV2-V4 P3-2 (WCAG 2.4.3): entre 721 y 999 px las pastillas van en la segunda fila de la cabecera; el Tab
// recorre primero la fila de arriba y después las pastillas, sin volver a subir.
for (const tunel of [false, true]) {
  test(`a 800 px${tunel ? ' en Túnel' : ''} el Tab de la cabecera baja de fila sin volver a subir (REV2 P3-2)`, async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    await page.goto('/trabajos');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
    if (tunel) await page.getByRole('banner').getByRole('button', { name: 'Modo Túnel' }).click();
    const alturas = await page.getByRole('banner').evaluate((banner) =>
      [...banner.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((e) => e.getClientRects().length && e.tabIndex >= 0)
        .map((e) => ({ nombre: e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 20), arriba: Math.round(e.getBoundingClientRect().top) })));
    expect(alturas.length).toBeGreaterThan(5);
    for (const [i, actual] of alturas.entries()) {
      if (i > 0) expect(actual.arriba, `${actual.nombre} después de ${alturas[i - 1]!.nombre}`).toBeGreaterThanOrEqual(alturas[i - 1]!.arriba - 8);
    }
  });
}

test('TMP-107: Más anuncia el diálogo y usa un panel anclado en escritorio', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/cumplimiento');
  const mas = masDestinos(page);
  await expect(mas).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(mas).toHaveAttribute('aria-expanded', 'false');
  await mas.press('Enter');
  const panel = hojaDestinos(page);
  await asentarPopover(page, 'Más destinos');
  await expect(panel).toHaveCSS('width', '320px');
  await expect(panel).toHaveCSS('border-radius', '16px');
  await expect(panel).not.toHaveAttribute('aria-modal', 'true');
  await expect(page.locator('.hoja-velo')).toHaveCount(0);
  await expect(panel.getByRole('link', { name: 'Avisos', exact: true })).toBeVisible();
  const ancla = (await mas.boundingBox())!;
  const caja = (await panel.boundingBox())!;
  expect(caja.y).toBeGreaterThanOrEqual(ancla.y + ancla.height);
  expect(caja.x).toBeLessThan(ancla.x + ancla.width);
  await page.keyboard.press('Escape');
  await expect(mas).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(mas).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(mas).toHaveAttribute('aria-expanded', 'false');
  await mas.press('Enter');
  await expect(panel).toBeVisible();
  await expect(page.locator('.hoja-velo')).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Qué revisar primero Prioridad por riesgo, decidida antes de bajar' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(mas).toBeFocused();

  await page.setViewportSize({ width: 320, height: 480 });
  await page.getByRole('button', { name: 'Modo Túnel' }).click();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await mas.press('Enter');
  const cerrar = panel.getByRole('button', { name: 'Cerrar' });
  await expect(cerrar).toBeVisible();
  await expect.poll(() => cerrar.evaluate((boton) => boton.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
  await cerrar.click();
  await expect(mas).toBeFocused();

  await page.goto('/trabajos?seccion=todos&vista=linea');
  const secciones = page.getByRole('button', { name: /^Secciones/ });
  await expect(secciones).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(secciones).toHaveAttribute('aria-expanded', 'false');
});

test('TMP-107: cabecera compacta, sincronización visible y tren dentro de la pastilla', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/cumplimiento');
  const cabecera = page.getByRole('banner');
  const sincronizacion = cabecera.getByRole('button', { name: 'Sincronización: Sincronizado' });
  await expect(sincronizacion).toHaveCSS('width', /^(?!36px$).+/);
  expect(await sincronizacion.evaluate((boton) => getComputedStyle(boton, '::after').content)).toContain('Sincronizado');
  await expect(cabecera.getByRole('button', { name: 'Supervisor', exact: true })).toBeVisible();
  const tren = cabecera.getByRole('button', { name: 'Modo Túnel' });
  await expect(tren).toHaveCSS('overflow', 'clip');
  for (const tunel of [false, true]) {
    if (tunel) await tren.click();
    await page.setViewportSize({ width: 390, height: 844 });
    const controles = [
      cabecera.getByRole('button', { name: 'Buscar', exact: true }), sincronizacion,
      cabecera.getByRole('button', { name: /^Avisos,/ }),
    ];
    await expect.poll(async () => {
      const formas = await Promise.all(controles.map((boton) => boton.evaluate((nodo) => {
        const { width, height, borderRadius, backgroundColor, border } = getComputedStyle(nodo);
        return { width, height, borderRadius, backgroundColor, border };
      })));
      return formas.every((forma) => JSON.stringify(forma) === JSON.stringify(formas[0]));
    }).toBe(true);
  }
});

test('TMP-107: Avisos vacío alinea la página y la campana conserva el enlace de la bandeja', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/avisos');
  const texto = 'Sin avisos. Aquí llegan los cambios de los trabajos de tu rol.';
  const main = page.getByRole('main');
  await expect(main.getByRole('status')).toHaveText(texto);
  await expect(main.locator('.pilas-mascota')).toHaveAttribute('width', '72');
  const cajaAvisos = (await main.locator('.pantalla').boundingBox())!;
  await page.goto('/cumplimiento');
  await expect(main.getByRole('heading', { name: 'Cumplimiento', level: 1 })).toBeVisible();
  const cajaCumplimiento = (await main.locator('.pantalla').boundingBox())!;
  expect(cajaAvisos.x).toEqual(cajaCumplimiento.x);
  expect(cajaAvisos.width).toEqual(cajaCumplimiento.width);
  await page.getByRole('banner').getByRole('button', { name: 'Avisos, 0 sin leer' }).click();
  const panel = page.getByRole('dialog', { name: 'Avisos', exact: true });
  await expect(panel.getByRole('status')).toHaveText(texto);
  await expect(panel.locator('.pilas-mascota')).toHaveAttribute('width', '48');
  const verTodos = panel.getByRole('link', { name: 'Ver todos los avisos' });
  await expect(verTodos).toHaveCSS('text-decoration-line', 'none');
  await verTodos.click();
  await expect(page).toHaveURL(/\/avisos$/);
});

test('TMP-107: movimiento reducido en sistema y búsqueda, insignia en el nombre', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/sistema');
  await expect(page.getByRole('button', { name: 'Avisos, 2', exact: true })).toBeVisible();
  const barras = page.locator('.estado-sincronizacion__muestra .senal[data-estado="sincronizando"] .senal-barra');
  await expect(barras).toHaveCount(3);
  for (const barra of await barras.all()) await expect(barra).toHaveCSS('animation-name', 'none');
  await page.keyboard.press('Control+k');
  await expect(page.locator('.busqueda-paleta')).toBeVisible();
  await expect(page.locator('.busqueda-paleta')).toHaveCSS('animation-name', 'none');
});
