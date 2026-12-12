import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { NocheApi } from '../src/pantallas/noche/datos.js';

const fecha = '2026-12-10';
const rango = `desde=${fecha}&hasta=2026-12-11&seccion=todos&props=referencia`;
const linea = `/trabajos?vista=linea&noche=${fecha}`;

test('P2-10 · el tablero v2 vacío recupera las mismas intervenciones que Línea', async ({ page }) => {
  const respuestaV2 = page.waitForResponse((respuesta) =>
    respuesta.ok() && new URL(respuesta.url()).pathname === '/api/v2/tablero');
  await page.goto(`/trabajos?${rango}&vista=lista`);
  expect((await (await respuestaV2).json()).trabajos).toEqual([]);
  await expect(page.locator('.tb-origen')).toContainText('Armado en este dispositivo');
  const idsLista = await page.locator('a.tb-fila').evaluateAll((filas) =>
    filas.map((fila) => new URL((fila as HTMLAnchorElement).href).pathname.split('/').at(-1)).sort(),
  );
  expect(idsLista).toHaveLength(12);

  await page.getByRole('radio', { name: 'Tablero', exact: true }).check();
  await expect(page.locator('a.tb-tarjeta')).toHaveCount(idsLista.length);
  const idsTablero = await page.locator('a.tb-tarjeta').evaluateAll((tarjetas) =>
    tarjetas.map((tarjeta) => new URL((tarjeta as HTMLAnchorElement).href).pathname.split('/').at(-1)).sort(),
  );
  expect(idsTablero).toEqual(idsLista);
  await expect(page.locator('.tb-origen')).toContainText('Armado en este dispositivo');

  await page.getByRole('radio', { name: 'Línea', exact: true }).check();
  const tabla = page.getByRole('table');
  await expect(tabla.getByRole('row')).toHaveCount(idsLista.length + 1);
  const idsLinea = await tabla.locator('a[href^="/inspeccion/"]').evaluateAll((enlaces) =>
    enlaces.map((enlace) => new URL((enlace as HTMLAnchorElement).href).pathname.split('/').at(-1)).sort(),
  );
  expect(idsLinea).toEqual(idsLista);

  await page.goto('/trabajos?desde=2031-01-01&hasta=2031-01-02');
  await expect(page.getByText('Ningún trabajo cumple estos filtros.')).toBeVisible();
  await expect(page.locator('.tb-origen')).toHaveCount(0);
});

test('P2-9 · Línea empieza dentro de los primeros 260 px y conserva los controles', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(linea);
  const diagrama = page.locator('.unifilar');
  await expect(diagrama).toBeVisible();
  await expect(page.locator('.noche-meta')).toContainText('Armado en este dispositivo');
  await expect(page.locator('.tb-origen')).toHaveCount(0);
  await expect.poll(async () => (await diagrama.boundingBox())!.y).toBeLessThanOrEqual(260);
  await expect(page.getByText('Datos inventados', { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Elegir noche' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Filtros de la noche' })).toBeHidden();
  const filtros = page.getByRole('button', { name: 'Filtros y ventana' });
  await filtros.press('Enter');
  await expect(page.getByRole('group', { name: 'Filtros de la noche' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(filtros).toBeFocused();
  await expect(page.getByRole('link', { name: 'Ver qué revisar primero' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver qué revisar primero' })).toHaveAttribute('href', `/auditar?noche=${fecha}`);
});

test('P2-14 · el eje de Línea conserva Cierre y Apertura y deja espacio entre rótulos', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
  await page.goto(`${linea}&cierre=18:15&apertura=10:15`);
  const eje = page.locator('.unifilar-eje');
  await expect(eje.getByText('Cierre 18:15')).toBeVisible();
  await expect(eje.getByText('Apertura 10:15')).toBeVisible();
  await expect(eje.getByText('00:00', { exact: false })).toBeVisible();
  await expect(eje.getByText('23:00', { exact: true })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const cajas = await eje.locator('.unifilar-hora').evaluateAll((rotulos) =>
    rotulos.map((rotulo) => {
      const { left, right } = rotulo.getBoundingClientRect();
      return { left, right, texto: rotulo.textContent };
    }));
  expect(cajas.length).toBeGreaterThan(5);
  for (const [indice, caja] of cajas.entries()) {
    if (indice > 0) expect(caja.left, caja.texto ?? '').toBeGreaterThanOrEqual(cajas[indice - 1]!.right);
  }
  const ejeAntes = cajas.length;
  await page.getByRole('button', { name: 'Acercar' }).click();
  await page.getByRole('button', { name: 'Acercar' }).click();
  await expect.poll(() => eje.locator('.unifilar-hora').count()).toBeGreaterThan(ejeAntes);
});

test('P1-4 · el nombre de un trabajo empieza por el texto visible de su botón', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(linea);
  const bloques = page.locator('button.unifilar-trabajo');
  await expect(bloques.first()).toBeVisible();
  for (let paso = 0; paso < 3; paso++) await page.getByRole('button', { name: 'Acercar' }).click();
  for (const bloque of await bloques.all()) {
    const orden = await bloque.locator('.unifilar-orden').innerText();
    const prefijo = orden.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await expect(bloque).toHaveAccessibleName(new RegExp(`^${prefijo} · .+ · .+ · .+ · (?:vía|ambas vías)`));
  }
});

for (const width of [320, 390, 1280]) {
  test(`P2-5 · el texto visible de Línea en Túnel mide al menos 16 px a ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
    await page.goto(linea);
    await expect(page.locator('.unifilar-hora').first()).toBeVisible();
    const lineaRaiz = page.locator('.tb[data-vista="linea"]');
    const pequenos = () => lineaRaiz.evaluate((raiz) =>
      Array.from(raiz.querySelectorAll<HTMLElement>('*')).filter((elemento) =>
        elemento.getClientRects().length > 0
          && !elemento.closest('.visualmente-oculto, textarea[aria-hidden="true"]')
          && Array.from(elemento.childNodes).some((nodo) => nodo.nodeType === Node.TEXT_NODE && nodo.textContent?.trim())
          && Number.parseFloat(getComputedStyle(elemento).fontSize) < 16,
      ).map((elemento) => elemento.className || elemento.tagName),
    );
    await expect.poll(pequenos).toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('TMP-157 · Ctrl con rueda amplía solo el tiempo bajo el puntero y Mayús desplaza', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(linea);
  const gráfico = page.getByRole('region', { name: /^Línea unifilar de/ });
  await expect(gráfico).toBeVisible();
  const caja = (await gráfico.boundingBox())!;
  const x = caja.x + caja.width * 0.63;
  const y = caja.y + 128;
  const posición = () => gráfico.locator('.unifilar-lienzo').evaluate((elemento, x) => {
    const caja = elemento.getBoundingClientRect();
    return { tiempo: (x - caja.left) / caja.width, alto: caja.height, ancho: caja.width };
  }, x);
  await page.mouse.move(x, y);
  const inicial = await posición();
  const páginaInicial = await page.evaluate(() => scrollY);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await posición()).ancho).toBeGreaterThan(inicial.ancho);
  expect((await posición()).tiempo).toBeCloseTo(inicial.tiempo, 2);
  expect((await posición()).alto).toBe(inicial.alto);
  expect(await page.evaluate(() => scrollY)).toBe(páginaInicial);

  const desplazamiento = () => gráfico.evaluate((elemento) => elemento.scrollLeft);
  const previo = await desplazamiento();
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 80);
  await page.keyboard.up('Shift');
  await expect.poll(desplazamiento).toBeGreaterThan(previo);
  await gráfico.press('0');
  await expect(page.locator('.unifilar-porcentaje')).toHaveText('100 %');

  const cabecera = (await page.locator('.noche-cabecera').boundingBox())!;
  await page.mouse.move(cabecera.x + 10, cabecera.y + 10);
  await page.mouse.wheel(0, 180);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(páginaInicial);
});

test('TMP-157 · arriba del gráfico, la rueda sola sube la página al 100 % y al 200 %', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(linea);
  const gráfico = page.getByRole('region', { name: /^Línea unifilar de/ });
  await expect(gráfico).toBeVisible();
  const acercar = page.getByRole('button', { name: 'Acercar', exact: true });

  for (const zoom of [100, 200]) {
    if (zoom === 200) {
      await acercar.click();
      await acercar.click();
    }
    await gráfico.evaluate((elemento) => {
      elemento.scrollTop = 0;
      window.scrollBy(0, elemento.getBoundingClientRect().top - 120);
    });
    const caja = (await gráfico.boundingBox())!;
    const antes = await page.evaluate(() => scrollY);
    expect(antes).toBeGreaterThan(0);
    await page.mouse.move(caja.x + caja.width * 0.6, caja.y + 120);
    await page.mouse.wheel(0, -100);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(antes);
    await expect(page.locator('.unifilar-porcentaje')).toHaveText(`${zoom} %`);
    expect(await gráfico.evaluate((elemento) => elemento.scrollTop)).toBe(0);
  }
});

test('TMP-117 · Auditar permanece fijo y Ventana abre sin desplazar el gráfico', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(linea);
  const auditar = page.getByRole('link', { name: 'Ver qué revisar primero' });
  const gráfico = page.locator('.unifilar');
  const cabecera = page.locator('.noche-cabecera');
  const posiciónAuditar = () => auditar.evaluate((enlace) => {
    const { x, y } = enlace.getBoundingClientRect();
    return { x, y: y + scrollY, yEnCabecera: y - enlace.closest('.noche-cabecera')!.getBoundingClientRect().y };
  });
  await expect(auditar).toBeVisible();
  await expect(gráfico).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const yGráfico = (await gráfico.boundingBox())!.y;
  const filtros = page.getByRole('button', { name: 'Filtros y ventana' });
  await filtros.click();
  await page.locator('summary', { hasText: 'Ventana 23:00–05:30' }).click();
  await expect(page.getByLabel('Cierre del servicio')).toBeVisible();
  expect((await gráfico.boundingBox())!.y).toBe(yGráfico);
  await page.keyboard.press('Escape');
  await expect(filtros).toBeFocused();

  const comprobarFecha = async (fecha: string, posición: Awaited<ReturnType<typeof posiciónAuditar>>) => {
    await expect(auditar).toHaveAttribute('href', `/auditar?noche=${fecha}`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(await posiciónAuditar()).toEqual(posición);
  };
  const cambiarConSelector = async (nombre: string) => {
    await cabecera.getByRole('combobox', { name: 'Noche' }).click();
    await page.getByRole('option', { name: nombre }).click();
  };

  const enClaro = await posiciónAuditar();
  await page.getByRole('button', { name: 'Noche siguiente' }).click();
  await comprobarFecha('2026-12-11', enClaro);
  await page.getByRole('button', { name: 'Noche anterior' }).click();
  await comprobarFecha(fecha, enClaro);
  await cambiarConSelector('Noche del vie 11 al sáb 12 dic');
  await comprobarFecha('2026-12-11', enClaro);

  await page.getByRole('button', { name: 'Modo túnel' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const enTunel = await posiciónAuditar();
  await page.getByRole('button', { name: 'Noche anterior' }).click();
  await comprobarFecha(fecha, enTunel);
  await page.getByRole('button', { name: 'Noche siguiente' }).click();
  await comprobarFecha('2026-12-11', enTunel);
  await cambiarConSelector('Noche del jue 10 al vie 11 dic');
  await comprobarFecha(fecha, enTunel);
});

for (const modo of ['claro', 'tunel'] as const) {
  test(`TMP-117 · Auditar permanece fijo a 390 × 844 con cambio de procedencia en ${modo}`, async ({ page }) => {
    const siguiente = '2026-12-11';
    await page.setViewportSize({ width: 390, height: 844 });
    if (modo === 'tunel') {
      await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
    }
    // La API v2 publica el tablero de una noche. Para la otra, Línea activa el adaptador real.
    await page.route('**/api/v2/tablero?*', (ruta) => {
      const desde = new URL(ruta.request().url()).searchParams.get('desde');
      const trabajos = desde === siguiente ? [{
        id: 'evt-plan-IOT-S-013', version: 1, referencia: 'IOT-S-013', titulo: 'Inspección ficticia',
        estado: 'planificada', prioridad: null, empresa: 'Empresa de prueba', zona: 'Zona de prueba',
        fecha: siguiente, inicio: null, fin: null, etiquetas: [], conflictos: [],
        actualizadoEn: '2026-12-09T20:00:00Z', criticosAbiertos: 0, necesitaMiAccion: false,
      }] : [];
      return ruta.fulfill({ json: { desde, hasta: desde === siguiente ? '2026-12-12' : siguiente, trabajos } });
    });

    await page.goto(`/trabajos?vista=linea&noche=${siguiente}`);
    if (modo === 'tunel') await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    const auditar = page.getByRole('link', { name: 'Ver qué revisar primero' });
    const aviso = page.getByText('Armado en este dispositivo');
    const posición = () => auditar.evaluate((enlace) => {
      const { x, y } = enlace.getBoundingClientRect();
      return { x, y: y + scrollY };
    });
    await expect(auditar).toHaveAttribute('href', `/auditar?noche=${siguiente}`);
    await expect(aviso).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const inicial = await posición();

    await page.getByRole('button', { name: 'Noche anterior' }).click();
    await expect(auditar).toHaveAttribute('href', `/auditar?noche=${fecha}`);
    await expect(aviso).toBeVisible();
    expect(await posición()).toEqual(inicial);
    await expect(page.locator('.noche-meta')).toContainText('Armado en este dispositivo');

    await page.getByRole('button', { name: 'Noche siguiente' }).click();
    await expect(auditar).toHaveAttribute('href', `/auditar?noche=${siguiente}`);
    await expect(aviso).toHaveCount(0);
    expect(await posición()).toEqual(inicial);
  });
}

test('TMP-117 · al 100 %, la rueda sobre el gráfico permite bajar a la lista', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(linea);
  const gráfico = page.getByRole('region', { name: /^Línea unifilar de/ });
  await expect(gráfico).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const alturas = await gráfico.evaluate((elemento) => ({
    desplazable: elemento.scrollHeight,
    rejilla: elemento.querySelector<HTMLElement>('.unifilar-rejilla')!.offsetHeight,
  }));
  expect.soft(alturas.desplazable).toBe(alturas.rejilla);
  // Al final de las zonas, el desplazamiento vertical debe continuar en la página.
  await gráfico.evaluate((elemento) => { elemento.scrollTop = elemento.scrollHeight; });
  const caja = (await gráfico.boundingBox())!;
  const previa = await page.evaluate(() => scrollY);
  await page.mouse.move(caja.x + caja.width / 2, caja.y + 120);
  await page.mouse.wheel(0, 150);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(previa);
  await expect(page.locator('.unifilar-porcentaje')).toHaveText('100 %');
});

for (const modo of ['claro', 'tunel'] as const) {
  test(`TMP-144 · el rótulo de una zona ocupada muestra líneas enteras y conserva su nombre en ${modo}`, async ({ page }) => {
    const nombre = 'Patio de Pruebas · Datos inventados';
    if (modo === 'tunel') {
      await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(linea);
    if (modo === 'tunel') await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    const zona = page.locator('.unifilar-zona[data-ocupada]').filter({ has: page.getByTitle(nombre, { exact: true }) });
    const rótulo = zona.getByTitle(nombre, { exact: true });
    await expect(rótulo).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    const comprobar = async (esperadas: number) => {
      const medida = await rótulo.evaluate((elemento) => {
        const estilo = getComputedStyle(elemento);
        return {
          líneas: elemento.getBoundingClientRect().height / Number.parseFloat(estilo.lineHeight),
          elipsis: estilo.whiteSpace === 'nowrap' ? estilo.textOverflow === 'ellipsis' : estilo.webkitLineClamp === '2',
        };
      });
      expect(medida.líneas).toBeCloseTo(esperadas, 2);
      expect(medida.elipsis).toBe(true);
      expect(await zona.ariaSnapshot()).toContain(nombre);
    };

    await comprobar(2);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('html').evaluate((html) => { html.style.fontSize = '200%'; });
    await comprobar(1);
  });
}

for (const modo of ['claro', 'tunel'] as const) {
  test(`TMP-157 · tramos sin trabajos con líneas enteras y código legible en ${modo}`, async ({ page }) => {
    if (modo === 'tunel') await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
    const { zonas } = JSON.parse(readFileSync(new URL('../../../fixtures/sinteticos/zonas.json', import.meta.url), 'utf8')) as Pick<NocheApi, 'zonas'>;
    await page.route('**/api/noche?*', async (ruta) => {
      const response = await ruta.fetch();
      const noche = await response.json() as NocheApi;
      await ruta.fulfill({ response, json: { ...noche, zonas } });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(linea);
    await page.getByRole('switch', { name: 'Solo zonas con trabajos' }).click();
    const vacíos = page.locator('.unifilar-zona[data-tipo="interestacion"]:not([data-ocupada]) .unifilar-nombre');
    await expect(vacíos.first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const escala of [100, 200]) {
        await page.locator('html').evaluate((html, valor) => { html.style.fontSize = `${valor}%`; }, escala);
        const medidas = await vacíos.evaluateAll((rótulos) => rótulos.map((rótulo) => ({
          nombre: rótulo.getAttribute('title'),
          líneas: rótulo.getBoundingClientRect().height / parseFloat(getComputedStyle(rótulo).lineHeight),
        })));
        for (const { nombre, líneas } of medidas) {
          expect(líneas, `${nombre} a ${width}px al ${escala} %`).toBeCloseTo(Math.max(1, Math.round(líneas)), 2);
        }
        if (escala !== 200) continue;
        const tramos = page.locator('.unifilar-zona[data-tipo="interestacion"]');
        for (const tramo of await tramos.all()) {
          const nombre = tramo.locator('.unifilar-nombre');
          const visible = nombre.locator('[aria-hidden="true"]');
          const completo = (await nombre.getAttribute('title'))!;
          expect(await visible.innerText()).not.toMatch(/tramo/i);
          const código = completo.match(/\b[A-Z]+-[A-Z]+\b/)?.[0];
          if (código) {
            await expect(visible).toContainText(código);
            expect(await nombre.evaluate((el) => el.scrollWidth - el.clientWidth), completo).toBeLessThanOrEqual(1);
          }
          expect(await tramo.ariaSnapshot()).toContain(completo);
        }
      }
    }
  });
}

for (const { width, height } of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`TMP-117 · minimapa integrado y lista sin huecos a ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(linea);
    const visor = page.locator('.unifilar-visor');
    const minimapa = page.getByRole('region', { name: 'Minimapa de la noche' });
    await expect(minimapa).toBeHidden();
    await page.getByRole('button', { name: 'Acercar', exact: true }).click();
    await expect(minimapa).toBeVisible();
    expect((await visor.boundingBox())!.width - (await minimapa.boundingBox())!.width).toBeLessThan(40);
    const caja = (await visor.boundingBox())!;
    const lista = (await page.getByRole('heading', { name: 'Intervenciones de la noche en lista' }).boundingBox())!;
    expect(lista.y - caja.y - caja.height).toBeLessThanOrEqual(160);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('TMP-117 · el trabajo muestra su tarjeta con foco', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(linea);
  const trabajo = page.getByRole('button', { name: /^IOT-S-001\b.*Empresa Energía/ });
  await trabajo.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(trabajo).toBeFocused();
  const tarjeta = page.getByRole('tooltip').filter({ hasText: 'Empresa Energía' });
  await expect(tarjeta).toContainText('23:10–23:55');
  await expect(tarjeta).toContainText('C-1');
  await page.keyboard.press('Escape');
  await expect(tarjeta).toBeHidden();
  await expect(trabajo).toBeFocused();
});

test.describe(() => {
  test.use({ hasTouch: true });

  test('TMP-117 · tocar un conflicto abre su detalle en la hoja', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(linea);
    const conflictos = page.getByRole('button', { name: /^Conflictos \(2\)/ });
    const marcador = page.getByRole('button', { name: /^C-1:/ });
    await marcador.tap();
    const hoja = page.getByRole('dialog', { name: 'Conflictos de la noche' });
    await expect(hoja.getByRole('article', { name: /^C-1 ·/ })).toContainText('R01');
    expect(await page.locator('.unifilar-lente').evaluate((elemento) => elemento.getAnimations().length)).toBe(0);
    await hoja.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(hoja).toBeHidden();
    await expect(marcador).toHaveAttribute('aria-pressed', 'true');

    await conflictos.click();
    await hoja.getByRole('button', { name: 'Quitar el resaltado' }).click();
    await hoja.getByRole('button', { name: 'Ver C-1 en la línea' }).click();
    await expect(hoja).toBeHidden();
    await expect(conflictos).toBeFocused();
    await page.reload();
    await expect(marcador).toHaveAttribute('aria-pressed', 'true');
    await expect(hoja).toBeHidden();
    await expect(conflictos).toHaveAccessibleName('Conflictos (2) · 2 bloquean');
  });
});

test('TMP-117 · rotula el servicio y el corte y marca la hora local de la noche', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.clock.setFixedTime(new Date('2026-12-11T04:40:00Z'));
  await page.goto(linea);
  const gráfico = page.getByRole('region', { name: /^Línea unifilar de/ });
  await expect(gráfico.getByText('Corte de servicio', { exact: true })).toBeVisible();
  await expect(gráfico.getByText('Servicio', { exact: true })).toHaveCount(2);
  await expect(gráfico.getByText('Ahora 23:40')).toBeVisible();
  const trabajo = gráfico.getByRole('button', { name: /^IOT-S-001\b/ });
  await trabajo.hover();
  await expect(page.getByRole('tooltip').filter({ hasText: 'IOT-S-001' })).toContainText('C-1');
});

test('TMP-117 · un enlace a un conflicto abre su detalle en la hoja móvil', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${linea}&conflicto=C-1`);
  const hoja = page.getByRole('dialog', { name: 'Conflictos de la noche' });
  await expect(hoja.getByRole('article', { name: /^C-1 ·/ })).toContainText('R01');
  await hoja.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(page.locator('.unifilar-marcador[aria-pressed="true"]')).toHaveText('C-1');
});

test('TMP-117 · un conflicto abierto en escritorio no abre la hoja al estrechar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${linea}&conflicto=C-1`);
  const marcador = page.locator('.unifilar-marcador[aria-pressed="true"]');
  await expect(marcador).toHaveText('C-1');
  await page.setViewportSize({ width: 768, height: 844 });
  await expect(page.getByRole('button', { name: /^Conflictos \(2\)/ })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Conflictos de la noche' })).toBeHidden();
  await expect(marcador).toHaveText('C-1');
});

async function filasDeMeta(page: Page) {
  return page.locator('.noche-meta > span').evaluateAll((spans) => spans.map((span) => ({
    clase: span.className,
    y: Math.round(span.getBoundingClientRect().y),
    before: getComputedStyle(span, '::before').content,
  })));
}

function comprobarSinSeparadorEnLineaNueva(filas: Awaited<ReturnType<typeof filasDeMeta>>) {
  for (const [indice, fila] of filas.entries()) {
    if (indice > 0 && fila.y > filas[indice - 1]!.y) {
      expect(fila.before, `span ${fila.clase || indice} en nueva línea no debe empezar por «·»`).toBe('none');
    }
  }
}

for (const ancho of [1024, 1280] as const) {
  for (const modo of ['claro', 'tunel'] as const) for (const escala of [100, 200] as const) {
    test(`TMP-133 · a ${ancho} en ${modo} al ${escala} % el gráfico no se mueve con el aviso`, async ({ page }) => {
      const siguiente = '2026-12-11';
      await page.setViewportSize({ width: ancho, height: 900 });
      await page.addInitScript(({ modo, escala }) => {
        if (modo === 'tunel') sessionStorage.setItem('ventana-segura:modo-tunel', 'si');
        if (escala === 200) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; });
      }, { modo, escala });
      await page.route('**/api/v2/tablero?*', (ruta) => {
        const desde = new URL(ruta.request().url()).searchParams.get('desde');
        const trabajos = desde === siguiente ? [{
          id: 'evt-plan-IOT-S-013', version: 1, referencia: 'IOT-S-013', titulo: 'Inspección ficticia',
          estado: 'planificada', prioridad: null, empresa: 'Empresa de prueba', zona: 'Zona de prueba',
          fecha: siguiente, inicio: null, fin: null, etiquetas: [], conflictos: [],
          actualizadoEn: '2026-12-09T20:00:00Z', criticosAbiertos: 0, necesitaMiAccion: false,
        }] : [];
        return ruta.fulfill({ json: { desde, hasta: desde === siguiente ? '2026-12-12' : siguiente, trabajos } });
      });

      await page.goto(`/trabajos?vista=linea&noche=${siguiente}`);
      if (modo === 'tunel') await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
      const gráfico = page.locator('.unifilar');
      const auditar = page.getByRole('link', { name: 'Ver qué revisar primero' });
      const origen = page.locator('.noche-meta .noche-origen');
      await expect(gráfico).toBeVisible();
      await expect(auditar).toHaveAttribute('href', `/auditar?noche=${siguiente}`);
      await expect(origen).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const medir = () => page.locator('.noche-cabecera').evaluate((cabecera) => {
        const grafico = document.querySelector('.unifilar')!.getBoundingClientRect();
        const meta = cabecera.querySelector('.noche-meta')!;
        const mandos = cabecera.querySelector('.noche-mandos')!;
        const ultimo = Math.max(...Array.from(
          [...meta.children, ...mandos.children], (elemento) => elemento.getBoundingClientRect().bottom,
        ));
        const enlace = mandos.querySelector('.noche-auditar')!.getBoundingClientRect();
        return {
          yGrafico: Math.round(grafico.top + scrollY),
          hueco: Math.round(grafico.top - ultimo),
          anchoMetaEm: Math.floor(meta.getBoundingClientRect().width / parseFloat(getComputedStyle(meta).fontSize)),
          auditar: { x: Math.round(enlace.left), y: Math.round(enlace.top + scrollY) },
          mandosDentro: Array.from(mandos.children).every((mando) => {
            const caja = mando.getBoundingClientRect();
            return caja.left >= 0 && caja.right <= innerWidth + 1;
          }),
        };
      });
      const sinAviso = await medir();
      expect(sinAviso.hueco).toBeLessThanOrEqual(160);
      expect(sinAviso.mandosDentro).toBe(true);
      if (ancho === 1280 && escala === 100) expect(sinAviso.yGrafico).toBeLessThan(260);

      await page.getByRole('button', { name: 'Noche anterior' }).click();
      await expect(auditar).toHaveAttribute('href', `/auditar?noche=${fecha}`);
      await expect(origen).toBeVisible();
      await expect(origen).toContainText('Armado en este dispositivo');

      const conAviso = await medir();
      expect(conAviso.anchoMetaEm).toBeGreaterThanOrEqual(24);
      expect(conAviso.hueco).toBeLessThanOrEqual(160);
      expect(conAviso.yGrafico).toBe(sinAviso.yGrafico);
      expect(conAviso.auditar).toEqual(sinAviso.auditar);
      expect(conAviso.mandosDentro).toBe(true);

      const filasMeta = await filasDeMeta(page);
      const filaOrigen = filasMeta.find((fila) => fila.clase.includes('noche-origen'))!;
      expect(filaOrigen.y).toBeGreaterThan(filasMeta[0]!.y);
      expect(filaOrigen.before).toBe('none');
      comprobarSinSeparadorEnLineaNueva(filasMeta);

      await page.getByRole('button', { name: 'Noche siguiente' }).click();
      await expect(auditar).toHaveAttribute('href', `/auditar?noche=${siguiente}`);
      await expect(origen).toHaveCount(0);
      expect(await medir()).toEqual(sinAviso);
    });
  }
}

test('TMP-133 · a 390 en Túnel ninguna línea partida de la meta empieza por «·»', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
  await page.goto(linea);
  await expect(page.locator('.noche-meta .noche-origen')).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const filasMeta = await filasDeMeta(page);
  expect(filasMeta.length).toBeGreaterThanOrEqual(3);
  comprobarSinSeparadorEnLineaNueva(filasMeta);
});

const COPIA_TABLERO = '2026-12-11T03:10:00.000Z';
const COPIA_NOCHE = '2026-12-11T03:40:00.000Z';

function copiasPreparadas(page: Page, fechar = false) {
  return page.evaluate(({ noche, tablero, fechar }) => new Promise<string[]>((resolver, rechazar) => {
    const apertura = indexedDB.open('ventana-segura');
    apertura.onerror = () => rechazar(apertura.error);
    apertura.onsuccess = () => {
      const db = apertura.result;
      const tx = db.transaction('offline', fechar ? 'readwrite' : 'readonly');
      const cursor = tx.objectStore('offline').openCursor();
      const fechadas = new Set<string>();
      cursor.onsuccess = () => {
        const fila = cursor.result;
        if (!fila) return;
        const registro = fila.value as { valor?: { ejeDesde?: unknown; trabajos?: unknown }; guardadaEn?: string };
        const tipo = typeof registro.valor?.ejeDesde === 'string' ? 'noche' : Array.isArray(registro.valor?.trabajos) ? 'tablero' : undefined;
        if (tipo && registro.guardadaEn) {
          if (fechar) fila.update({ ...registro, guardadaEn: tipo === 'noche' ? noche : tablero });
          fechadas.add(tipo);
        }
        fila.continue();
      };
      tx.oncomplete = () => { db.close(); resolver([...fechadas].sort()); };
      tx.onabort = () => { db.close(); rechazar(tx.error); };
    };
  }), { noche: COPIA_NOCHE, tablero: COPIA_TABLERO, fechar });
}

test.describe('TMP-133 · copia guardada en Línea', () => {
  // `page.route` no ve lo que atiende el service worker: aquí la red del navegador sigue viva y solo cae la API.
  test.use({ serviceWorkers: 'block' });

  test('con la API caída, un solo aviso con las dos horas y «Volver a cargar la noche» la recupera con teclado', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript(() => {
      const estado = Object.assign(window, { eventosOnline: 0 });
      window.addEventListener('online', () => { estado.eventosOnline += 1; });
    });
    const canonica = `${linea}&desde=${fecha}&hasta=2026-12-11`;
    await page.goto(canonica);
    await expect(page).toHaveURL(canonica);
    await expect(page.locator('.unifilar')).toBeVisible();
    await expect.poll(() => copiasPreparadas(page)).toEqual(['noche', 'tablero']);

    // Cerrar la app antes de fechar las copias evita que una escritura tardía del tablero las sobrescriba.
    await page.route('**/preparar-copias-e2e', (ruta) =>
      ruta.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Preparar copias</title>' }));
    await page.goto('/preparar-copias-e2e');
    expect(await copiasPreparadas(page, true)).toEqual(['noche', 'tablero']);

    await page.route('**/api/**', (ruta) => ruta.abort('connectionrefused'));
    const caida = page.waitForEvent('requestfailed', (peticion) => new URL(peticion.url()).pathname === '/api/v2/sesion');
    await page.goto(canonica);
    expect((await caida).failure()?.errorText).toBe('net::ERR_CONNECTION_REFUSED');
    await expect(page.locator('.unifilar')).toBeVisible();

    const pantalla = page.locator('.pantalla.noche');
    const aviso = pantalla.locator('.noche-banda', { hasText: 'Sin conexión' });
    await expect(pantalla.getByText(/Sin conexión/)).toHaveCount(1);
    await expect(aviso).toContainText('Mostrando la noche guardada en este dispositivo a las 22:40');
    await expect(aviso).toContainText('22:10');
    const reintento = aviso.getByRole('button', { name: 'Volver a cargar la noche' });
    await expect(reintento).toBeVisible();

    await page.unroute('**/api/**');
    let alcanzado = false;
    for (let pulsaciones = 0; pulsaciones < 60 && !alcanzado; pulsaciones++) {
      await page.keyboard.press('Tab');
      alcanzado = await reintento.evaluate((boton) => boton === document.activeElement);
    }
    expect(alcanzado).toBe(true);
    const recuperada = page.waitForResponse((respuesta) =>
      respuesta.ok() && new URL(respuesta.url()).pathname === '/api/noche');
    await page.keyboard.press('Enter');

    await recuperada;
    await expect(page.getByText(/Mostrando la noche guardada/)).toHaveCount(0);
    await expect(pantalla.getByText(/Sin conexión/)).toHaveCount(0);
    await expect(page.locator('.unifilar')).toBeVisible();
    // El botón se va con el aviso: el foco pasa al título de la noche, no se pierde.
    await expect(page.getByRole('heading', { level: 1, name: /^Noche del/ })).toBeFocused();
    expect(await page.evaluate(() => (window as unknown as { eventosOnline: number }).eventosOnline)).toBe(0);
  });
});
