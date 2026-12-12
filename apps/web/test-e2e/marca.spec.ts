import { expect, test, type Page } from '@playwright/test';

// Marca Pilas v3 (TMP-73): galería /marca, contrato del tren-toggle y regresiones del dictamen de la v2.

const panel = (page: Page, nombre: 'Claro' | 'Túnel') => page.getByRole('region', { name: nombre, exact: true });
const trenToggle = (page: Page) => panel(page, 'Claro').getByRole('button', { name: 'Modo Túnel', exact: true }).first();
/** El interruptor de la carcasa vive en la cabecera (banner), fuera de la galería. */
const tunelCarcasa = (page: Page) => page.getByRole('banner').getByRole('button', { name: /modo túnel/i });
const DESCRIPTOR = 'Pilas · supervisión del mantenimiento del Metro';

test('la galería muestra el logo, los siete estados de la mascota y el tren-toggle en claro y en Túnel', async ({ page }) => {
  await page.goto('/marca');
  await expect(page.getByRole('heading', { level: 1, name: 'Marca Pilas' })).toBeVisible();
  for (const nombre of ['Claro', 'Túnel'] as const) {
    const region = panel(page, nombre);
    await expect(region.getByRole('img', { name: 'Pilas', exact: true })).toBeVisible();
    const estados = await region.locator('.galeria-marca__estados .pilas-mascota').evaluateAll((svgs) => svgs.map((svg) => svg.getAttribute('data-estado')));
    expect(estados).toEqual(['reposo', 'trabajando', 'alerta', 'exito', 'sin-senal', 'en-camino', 'sincronizando']);
    await expect(region.getByRole('button', { name: 'Modo Túnel', exact: true })).toHaveCount(2);
  }
  // Los temas se resuelven por panel: la tinta de Túnel es clara aunque la página esté en claro.
  const fondos = await page.locator('.galeria-marca__panel').evaluateAll((paneles) => paneles.map((p) => getComputedStyle(p).getPropertyValue('--marca-tinta').trim().toUpperCase()));
  expect(fondos).toEqual(['#1F211F', '#F5F5F7']);
});

test('tren-toggle: nombre estable, aria-pressed y se maneja con Espacio, Enter y clic', async ({ page }) => {
  await page.goto('/marca');
  const toggle = trenToggle(page);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toHaveAccessibleName('Modo Túnel');
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  // El foco se ve (anillo de 3 px) y la pastilla mide 36 px de alto.
  await toggle.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  // El ancho del anillo es el del token de foco (3 px en v3, 2 px en la escala v4 de TMP-72).
  const medidas = await toggle.evaluate((boton) => ({
    foco: getComputedStyle(boton).outlineWidth,
    token: getComputedStyle(document.documentElement).getPropertyValue('--borde-foco').trim(),
    pastilla: Number.parseFloat(getComputedStyle(boton, '::before').height),
  }));
  expect(medidas.foco).toBe(medidas.token);
  expect(Number.parseFloat(medidas.foco)).toBeGreaterThanOrEqual(2);
  expect(medidas.pastilla).toBe(36);
});

for (const ancho of [390, 1280]) {
  test(`a ${ancho} px el tren-toggle (las cuatro variantes) y la pausa reciben el toque en 44 px reales sin pisarse (dictamen MARCA-V3, P2-4)`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await page.goto('/marca');
    // all() no espera: primero, que la galería diferida pinte sus cuatro toggles.
    await expect(page.locator('.galeria-marca .pilas-tren-toggle')).toHaveCount(4);
    const controles = [
      ...await page.locator('.galeria-marca .pilas-tren-toggle').all(),
      page.getByRole('button', { name: 'Pausar animaciones' }),
    ];
    expect(controles).toHaveLength(5);
    const cajas: { x: number; y: number; width: number; height: number }[] = [];
    for (const control of controles) {
      await control.scrollIntoViewIfNeeded();
      // Se muestrea con elementFromPoint: cuenta lo que de verdad recibe el toque, no lo que declara el CSS.
      const { alto, ancho: anchoUtil } = await control.evaluate((el) => {
        const caja = el.getBoundingClientRect();
        const x = caja.left + caja.width / 2;
        const y = caja.top + caja.height / 2;
        const recibe = (px: number, py: number) => { const e = document.elementFromPoint(px, py); return !!e && el.contains(e); };
        let arriba = y; while (recibe(x, arriba - 0.5)) arriba -= 0.5;
        let abajo = y; while (recibe(x, abajo + 0.5)) abajo += 0.5;
        let izquierda = x; while (recibe(izquierda - 0.5, y)) izquierda -= 0.5;
        let derecha = x; while (recibe(derecha + 0.5, y)) derecha += 0.5;
        return { alto: abajo - arriba + 0.5, ancho: derecha - izquierda + 0.5 };
      });
      expect(alto).toBeGreaterThanOrEqual(44);
      expect(anchoUtil).toBeGreaterThanOrEqual(44);
      cajas.push(await control.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; }));
    }
    // Separación: ninguna caja de toque se monta sobre otra.
    for (let i = 0; i < cajas.length; i++) {
      for (let j = i + 1; j < cajas.length; j++) {
        const [p, q] = [cajas[i]!, cajas[j]!];
        const solapan = p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
        expect(solapan, `${i} y ${j}`).toBe(false);
      }
    }
  });
}

test('el vapor de carga sale escalonado: 0, 450 y 900 ms, y la última nube se apaga antes de 5 s (dictamen MARCA-V3, P3-1)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/marca');
  const toggle = trenToggle(page);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  const vapor = await toggle.evaluate((el) => {
    const v = getComputedStyle(el).getPropertyValue('--mov-marca-vapor').trim();
    return v.endsWith('ms') ? Number.parseFloat(v) / 1000 : Number.parseFloat(v);
  });
  const tiempos = await toggle.locator('.t-vapor circle').evaluateAll((nubes) => nubes.map((nube) => {
    const estilo = getComputedStyle(nube);
    const s = (v: string) => (v.endsWith('ms') ? Number.parseFloat(v) / 1000 : Number.parseFloat(v));
    return { retraso: s(estilo.animationDelay), fin: s(estilo.animationDelay) + s(estilo.animationDuration) * Number(estilo.animationIterationCount) };
  }));
  // Escalonado a cuartos del token de vapor (0, 450 y 900 ms con 1,8 s).
  expect(tiempos.map(({ retraso }) => retraso)).toEqual([0, vapor / 4, vapor / 2]);
  expect(Math.max(...tiempos.map(({ fin }) => fin))).toBeLessThanOrEqual(5);
});

for (const carcasa of ['claro', 'Túnel'] as const) {
  test(`a 320 px con el texto al 200 % y la carcasa en ${carcasa} nada de la marca rebasa la pantalla (v2 P1-1, v3 P1-1)`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/marca');
    await expect(page.locator('.galeria-marca')).toBeVisible();
    // El Túnel de la app sube el tamaño de texto y destapó el desborde de «En uso» (dictamen MARCA-V3, P1-1).
    if (carcasa === 'Túnel') {
      await tunelCarcasa(page).click();
      await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    }
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    // Se mide la galería, que es la zona de la marca; la cabecera de la carcasa la rehace V4-SISTEMA.
    await expect.poll(() => page.locator('.galeria-marca').evaluate((galeria) =>
      [...galeria.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > 320.5).map((e) => e.getAttribute('class') ?? e.tagName),
    )).toEqual([]);
    expect(await page.locator('.galeria-marca').evaluate((g) => g.scrollWidth <= g.clientWidth)).toBe(true);
    const etiquetas = page.locator('.pilas-tren-toggle__texto');
    await expect(etiquetas).toHaveCount(2);
    for (const derecha of await etiquetas.evaluateAll((spans) => spans.map((s) => s.getBoundingClientRect().right))) expect(derecha).toBeLessThanOrEqual(320);
    // La etiqueta envuelve en vez de cortarse y el botón sigue entero en pantalla.
    const boton = await page.locator('.pilas-tren-toggle[data-con-etiqueta]').first().boundingBox();
    expect(boton!.x + boton!.width).toBeLessThanOrEqual(320);
  });
}

for (const [ancho, texto] of [[320, '200%'], [1280, '100%']] as const) {
  for (const carcasa of ['claro', 'Túnel'] as const) {
    test(`a ${ancho} px con el texto al ${texto} y la carcasa en ${carcasa} cada etapa del progreso se lee en un renglón (dictamen MARCA-V3, P2-1)`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 800 });
      await page.goto('/marca');
      await expect(page.locator('.galeria-marca__paso').first()).toBeVisible();
      if (carcasa === 'Túnel') await tunelCarcasa(page).click();
      await page.evaluate((tamano) => { document.documentElement.style.fontSize = tamano; }, texto);
      for (const figura of await page.locator('.galeria-marca__progreso').all()) {
        const medir = () => figura.evaluate((f) =>
          [...f.querySelectorAll('.galeria-marca__paso')].map((paso) => {
            const rango = document.createRange();
            rango.selectNodeContents(paso);
            return { texto: paso.textContent, renglones: rango.getClientRects().length, arriba: Math.round(paso.getBoundingClientRect().top) };
          }));
        await expect.poll(async () => (await medir()).filter(({ renglones }) => renglones !== 1).map(({ texto }) => texto)).toEqual([]);
        const pasos = await medir();
        expect(pasos.map(({ texto }) => texto)).toEqual(['Planificada', 'En curso', 'Entregada', 'Recibida', 'Verificada', 'Aprobada']);
        // A 320 px van apiladas: cada etapa empieza más abajo que la anterior, sin rótulos vecinos en la misma línea.
        if (ancho === 320) for (let i = 1; i < pasos.length; i++) expect(pasos[i]!.arriba).toBeGreaterThan(pasos[i - 1]!.arriba);
      }
    });
  }
}

test('con movimiento reducido la mascota y el toggle quedan en su pose, sin animar', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/marca');
  await trenToggle(page).click();
  const animando = await page.evaluate(() =>
    document.getAnimations().filter((a) => {
      const objetivo = (a.effect as KeyframeEffect | null)?.target;
      return objetivo instanceof Element && objetivo.closest('.pilas-mascota, .pilas-tren-toggle');
    }).length,
  );
  expect(animando).toBe(0);
});

test('con movimiento, la mascota anima y el botón de pausa es una acción que la deja quieta (dictamen v2, P3-1)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/marca');
  const animandoMascota = () => page.evaluate(() =>
    document.getAnimations().filter((a) => {
      const objetivo = (a.effect as KeyframeEffect | null)?.target;
      return objetivo instanceof Element && objetivo.closest('.pilas-mascota') && a.playState === 'running';
    }).length,
  );
  await expect.poll(animandoMascota).toBeGreaterThan(0);
  const pausa = page.getByRole('button', { name: 'Pausar animaciones' });
  await expect(pausa).not.toHaveAttribute('aria-pressed');
  await pausa.click();
  await expect(page.getByRole('button', { name: 'Reanudar animaciones' })).toBeFocused();
  await expect(page.locator('.galeria-marca__estados .pilas-mascota[data-movimiento="quieto"]')).toHaveCount(14);
  await expect.poll(animandoMascota).toBe(0);
});

test('los identificadores SVG de la galería son únicos y cada recorte apunta a uno que existe (dictamen v2, P2-2)', async ({ page }) => {
  await page.goto('/marca');
  const { repetidos, rotos } = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
    const repetidos = ids.filter((id, i) => ids.indexOf(id) !== i);
    const rotos = [...document.querySelectorAll('[clip-path]')]
      .map((e) => e.getAttribute('clip-path')!.match(/url\(#(.+)\)/)?.[1])
      .filter((id) => !id || !document.getElementById(id));
    return { repetidos, rotos };
  });
  expect(repetidos).toEqual([]);
  expect(rotos).toEqual([]);
});

test('hover nuevo del toggle: sin desplazar el tren, enciende el haz y repite la bocanada; las ventanas tienen transición válida', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/marca');
  const toggle = trenToggle(page);
  const tren = toggle.locator('.t-tren');
  const antes = await tren.evaluate((g) => getComputedStyle(g).transform);
  await toggle.hover();
  await expect.poll(() => toggle.locator('.t-haz').evaluate((haz) => Number(getComputedStyle(haz).opacity))).toBeGreaterThan(0.5);
  expect(await tren.evaluate((g) => getComputedStyle(g).transform)).toBe(antes);
  const soplos = await toggle.locator('.t-vapor-2').evaluate((nube) =>
    nube.getAnimations().map((a) => (a as CSSAnimation).animationName).filter((nombre) => nombre === 'pilas-vapor-soplo').length,
  );
  expect(soplos).toBe(1);
  const transicion = await toggle.locator('.t-ventana').first().evaluate((v) => getComputedStyle(v).transitionProperty);
  expect(transicion).toContain('fill');
});

for (const ancho of [390, 768, 1280]) {
  test(`instantánea de la galería a ${ancho} px: nada se sale de la pantalla`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await page.goto('/marca');
    await page.getByRole('button', { name: 'Pausar animaciones' }).click();
    const fuera = await page.locator('.galeria-marca').evaluate((galeria, limite) =>
      [...galeria.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > limite + 0.5).map((e) => e.getAttribute('class') ?? e.tagName),
    ancho);
    expect(fuera).toEqual([]);
    const capturas = process.env.MARCA_CAPTURAS;
    if (capturas) await page.screenshot({ path: `${capturas}/galeria-${ancho}.png`, fullPage: true });
  });
}

test('la pestaña dice «Marca Pilas · Pilas · supervisión…» en /marca, cambia al salir y /marca no entra en la navegación (dictamen MARCA-V3, P2-2)', async ({ page }) => {
  await page.goto('/marca');
  await expect(page.getByRole('heading', { level: 1, name: 'Marca Pilas' })).toBeVisible();
  await expect(page).toHaveTitle(`Marca Pilas · ${DESCRIPTOR}`);
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: /Marca/ })).toHaveCount(0);
  // ADR 0011: el destino principal es Trabajos (Mi turno vive en su sección «Míos»).
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Trabajos' }).click();
  await expect(page).toHaveTitle(`Trabajos · ${DESCRIPTOR}`);
});

test('index.html y el manifiesto PWA se llaman Pilas, con el descriptor del ADR 0009, y sus iconos existen', async ({ page, request }) => {
  await page.goto('/marca');
  const enlaces = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]').evaluateAll((links) =>
    links.map((l) => ({ rel: l.getAttribute('rel'), href: l.getAttribute('href') })));
  expect(enlaces).toEqual(expect.arrayContaining([
    { rel: 'icon', href: '/favicon-32.png' },
    { rel: 'icon', href: '/favicon.svg' },
    { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
  ]));
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', DESCRIPTOR);
  const manifiesto = enlaces.find(({ rel }) => rel === 'manifest')!.href!;
  const datos = await (await request.get(manifiesto)).json() as { name: string; short_name: string; description: string; lang: string; icons: { src: string; sizes: string; purpose: string }[] };
  expect(datos.name).toBe(DESCRIPTOR);
  expect(datos.description).toBe(DESCRIPTOR);
  expect(datos.short_name).toBe('Pilas');
  expect(datos.lang).toBe('es-EC');
  expect(datos.icons.map(({ src, sizes, purpose }) => `${src} ${sizes} ${purpose}`)).toEqual([
    '/icon.svg any any',
    '/pilas-icono-192.png 192x192 any',
    '/pilas-icono-512.png 512x512 any',
    '/pilas-icono-maskable-512.png 512x512 maskable',
  ]);
  for (const ruta of [...enlaces.filter(({ rel }) => rel !== 'manifest').map(({ href }) => href!), ...datos.icons.map(({ src }) => src)]) {
    const respuesta = await request.get(ruta);
    expect(respuesta.status(), ruta).toBe(200);
    expect(respuesta.headers()['content-type'], ruta).toMatch(/^image\//);
  }
});

test('en una fila de lista la mascota mide 16, 20 y 24 px, el título no se parte y nada se sale a 320 px con el texto al 200 % y Túnel', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/marca');
  const filas = panel(page, 'Claro').locator('.galeria-marca__lista li');
  await expect(filas).toHaveCount(3);
  await tunelCarcasa(page).click();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  // El título de cada fila corta entre palabras, nunca dentro de una: «Cambio de balasto» en 3 renglones como mucho.
  await expect.poll(() => filas.locator('strong').evaluateAll((titulos) => titulos.filter((t) => {
    const rango = document.createRange();
    rango.selectNodeContents(t);
    return rango.getClientRects().length > t.textContent!.split(' ').length;
  }).map((t) => t.textContent))).toEqual([]);
  const medidas = await filas.evaluateAll((lis) => lis.map((li) => {
    const svg = li.querySelector('.pilas-mascota')!.getBoundingClientRect();
    const fila = li.getBoundingClientRect();
    return { lado: [svg.width, svg.height], dentro: svg.top >= fila.top && svg.bottom <= fila.bottom && fila.right <= 320.5 };
  }));
  expect(medidas.map(({ lado }) => lado)).toEqual([[16, 16], [20, 20], [24, 24]]);
  expect(medidas.every(({ dentro }) => dentro)).toBe(true);
});
