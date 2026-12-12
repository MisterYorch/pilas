import { test, expect, request as solicitudes, type Page } from '@playwright/test';
import { elegirRol } from './fixtures/rol.js';
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { NocheApi } from '../src/pantallas/noche/datos.js';

// El servidor de pruebas siembra el fixture sintético (TMP-30, «Datos inventados»); aquí se añade el catálogo de zonas
// como lo traería la importación, para que la línea muestre las 30 zonas.
const catalogo = JSON.parse(readFileSync(new URL('../../../fixtures/sinteticos/zonas.json', import.meta.url), 'utf8')) as { marca: string; zonas: Array<Record<string, unknown>> };

test.beforeAll(async ({ baseURL }) => {
  const api = await solicitudes.newContext({ baseURL });
  const respuesta = await api.post('/api/eventos', {
    data: { id: 'evt-catalogo-zonas-sintetico', tipo: 'catalogo-zonas', creadoEn: '2026-12-09T19:00:00.000Z', payload: { version: 1, marca: catalogo.marca, zonas: catalogo.zonas } },
  });
  expect([200, 201]).toContain(respuesta.status());
  await api.dispose();
});
const C1 = 'IOT-S-001 pide corte de tracción mientras IOT-S-002 necesita energía en Interestación N-R durante 25 min (23:30–23:55).';

test('TMP-144 · Línea abre en el primer bloqueo, ordena los trabajos y conserva los nombres de zona', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const respuesta = page.waitForResponse((respuesta) =>
    respuesta.ok() && new URL(respuesta.url()).pathname === '/api/noche'
    && new URL(respuesta.url()).search === '?fecha=2026-12-10&confianza=baja');
  await page.goto('/trabajos?vista=linea&noche=2026-12-10');
  const noche: NocheApi = await (await respuesta).json();
  const visor = lineaPorNombre(page);
  const zonasConTrabajo = new Set(noche.trabajos.map(({ zona }) => zona));
  const zonas = new Map(noche.zonas.map((zona) => [zona.codigo, zona]));
  const ordenadas = [...noche.trabajos].sort((a, b) =>
    zonas.get(a.zona)!.ordenLineal - zonas.get(b.zona)!.ordenLineal
    || a.inicio.localeCompare(b.inicio) || a.id.localeCompare(b.id));
  await expect(visor.locator('.unifilar-orden')).toHaveText(ordenadas.map(({ orden }) => orden));
  const soloOcupadas = page.getByRole('switch', { name: 'Solo zonas con trabajos' });
  await expect(soloOcupadas).toBeChecked();
  await expect(visor.locator('.unifilar-zona')).toHaveCount(zonasConTrabajo.size);
  await expect(visor.locator('.unifilar-zona[data-tipo="interestacion"] .unifilar-nombre > [aria-hidden]').first()).not.toHaveText(/^Tramo Tramo/);
  const primerBloqueo = noche.conflictos.find(({ decision, severidad }) => decision === 'conflicto' && severidad === 'bloquea')!;
  const marcador = visor.getByRole('button', { name: new RegExp(`^${primerBloqueo.codigo}:`) });
  await expect.poll(() => marcador.evaluate((elemento) => {
    const caja = elemento.getBoundingClientRect();
    const marco = elemento.closest('.unifilar-desplazable')!.getBoundingClientRect();
    const eje = elemento.closest('.unifilar-rejilla')!.querySelector('.unifilar-eje')!.getBoundingClientRect();
    return caja.top >= eje.bottom && caja.bottom <= marco.bottom;
  })).toBe(true);
  await expect(page).not.toHaveURL(/conflicto=/);
  await expect(visor).not.toHaveAttribute('data-linterna', '');
  await soloOcupadas.press('Space');
  await expect(soloOcupadas).not.toBeChecked();
  await expect(soloOcupadas).toBeFocused();
  await expect(visor.locator('.unifilar-zona')).toHaveCount(noche.zonas.length);
  const vias = page.getByText('Vía 1 · Vía 2 · Ambas vías · Vía no consta', { exact: true });
  await expect(vias).toBeHidden();
  await page.getByRole('button', { name: 'Acercar', exact: true }).click();
  await expect(vias).toBeVisible();
  await expect(page.locator('.noche-pareja-codigo').first()).toHaveText(/^C-1 · R\d\d/);
});

test('TMP-144 · al ampliar se conserva el comienzo del código al desplazar el lienzo', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/trabajos?vista=linea&noche=2026-12-10');
  const visor = lineaPorNombre(page);
  for (let paso = 0; paso < 4; paso++) await page.getByRole('button', { name: 'Acercar' }).click();
  const medir = () => visor.evaluate(async (elemento) => {
    const zonas = elemento.querySelector('.unifilar-zonas')!;
    const borde = zonas.getBoundingClientRect().right;
    const barra = [...elemento.querySelectorAll('.unifilar-trabajo')].find((candidata) => {
      const caja = candidata.getBoundingClientRect();
      const objetivo = elemento.scrollLeft + caja.left - borde + 28;
      return caja.width > 100 && objetivo > 0 && objetivo < elemento.scrollWidth - elemento.clientWidth;
    });
    if (!barra) throw new Error('Se necesita una barra ancha en el lienzo sintético.');
    elemento.scrollLeft += barra.getBoundingClientRect().left - borde + 28;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const rotulo = barra.querySelector('.unifilar-orden')!;
    return {
      inicio: rotulo.getBoundingClientRect().left,
      borde: zonas.getBoundingClientRect().right,
      elipsis: getComputedStyle(rotulo).textOverflow,
    };
  });
  const medida = await medir();
  expect(medida.inicio).toBeGreaterThanOrEqual(medida.borde);
  expect(medida.elipsis).toBe('ellipsis');
});

async function capturar(page: Page, variable: string) {
  const ruta = process.env[variable];
  if (!ruta) return;
  await mkdir(dirname(ruta), { recursive: true });
  await page.screenshot({ path: ruta });
}

test('Noche explica C-1 en una frase y el haz de linterna deja solo el choque iluminado', async ({ page }) => {
  page.on('pageerror', (error) => console.error('Error de página:', error));
  await page.goto('/noche?noche=2026-12-10');
  await expect(page.getByRole('heading', { level: 1, name: 'Noche del jue 10 al vie 11 dic' })).toBeVisible();
  await expect(page.getByText('12 trabajos de 5 empresas', { exact: true })).toBeVisible();
  const panel = page.getByRole('region', { name: /^Conflictos/ });
  await expect(panel.getByText('2', { exact: true })).toBeVisible();
  await expect(panel.getByText('bloquean la autorización')).toBeVisible();
  await expect(page.getByText('Datos inventados', { exact: true })).toBeVisible();
  await expect(page.getByText(C1)).toBeVisible();
  await capturar(page, 'NOCHE_CAPTURA_INICIO');

  await page.getByRole('button', { name: 'Ver C-1 en la línea' }).click();
  await expect(page).toHaveURL(/conflicto=C-1/);
  const linea = page.locator('.unifilar');
  await expect(linea).toHaveAttribute('data-linterna', '');
  await expect(page.getByRole('button', { name: /^IOT-S-001\b.*Empresa Energía/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /^IOT-S-002\b.*Empresa Señales/ })).toHaveAttribute('aria-pressed', 'true');
  const apagado = page.getByRole('button', { name: /^IOT-S-006\b.*Empresa Vía/ });
  await expect(apagado).toHaveAttribute('aria-pressed', 'false');
  // Atenuado sin opacidad: pasa a tinta suave y sigue legible (UX-FLUJOS §13).
  const tintaSuave = await page.locator('.noche-suave').first().evaluate((elemento) => getComputedStyle(elemento).color);
  await expect.poll(() => apagado.evaluate((elemento) => getComputedStyle(elemento).color)).toBe(tintaSuave);
  await expect.poll(() => apagado.evaluate((elemento) => getComputedStyle(elemento).opacity)).toBe('1');
  await expect(page.locator('.unifilar-lente')).toBeVisible();
  await expect(page.getByText('Regla configurable · validar con el Metro · catálogo v1').first()).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Resaltado C-1' })).toBeAttached();
  await capturar(page, 'NOCHE_CAPTURA_LINTERNA');

  await page.keyboard.press('Escape');
  await expect(linea).not.toHaveAttribute('data-linterna', '');
  await page.getByRole('button', { name: /^C-1:/ }).click();
  await page.getByRole('region', { name: /^Conflictos/ }).getByRole('link', { name: 'Ver la intervención IOT-S-001' }).click();
  await expect(page).toHaveURL(/\/inspeccion\/evt-plan-IOT-S-001$/);
});

test('la lista equivalente y los conflictos se operan solo con teclado', async ({ page }) => {
  await page.goto('/noche?noche=2026-12-10');
  const verC2 = page.getByRole('button', { name: 'Ver C-2 en la línea' });
  await verC2.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/conflicto=C-2/);
  await expect(page.getByRole('region', { name: /^Conflictos/ }).getByRole('link', { name: 'Ver la intervención IOT-S-003' })).toBeVisible();

  const tabla = page.getByRole('table');
  await expect(tabla.getByRole('row')).toHaveCount(13);
  const enLista = tabla.getByRole('row', { name: /IOT-S-002/ }).getByRole('button', { name: 'C-1' });
  await enLista.focus();
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/conflicto=C-1/);
  await page.getByRole('link', { name: 'Saltar a la lista de intervenciones' }).focus();
  await expect(page.getByRole('link', { name: 'Saltar a la lista de intervenciones' })).toBeVisible();
});

test('P2-2 conserva el color de selección de C-1 al pasar el ratón', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/noche?noche=2026-12-10');
  const boton = page.getByRole('group', { name: 'Explorar C-1 y C-2' }).getByRole('button', { name: /C-1 / });
  await boton.click();
  await expect(boton).toHaveAttribute('aria-pressed', 'true');
  await boton.hover();
  const colores = () => boton.evaluate((el) => {
    const muestra = document.createElement('span');
    muestra.style.backgroundColor = 'var(--color-superficie-hundida)';
    muestra.style.borderColor = 'var(--color-foco)';
    el.append(muestra);
    const estilo = getComputedStyle(el);
    const esperado = getComputedStyle(muestra);
    const coincide = estilo.backgroundColor === esperado.backgroundColor && estilo.borderColor === esperado.borderColor;
    muestra.remove();
    return coincide;
  });
  await expect.poll(colores).toBe(true);
  await page.mouse.move(0, 0);
  await expect.poll(colores).toBe(true);
});

test('P3-1 vuelve a pulsar C-1 para apagar la linterna sin perder el foco', async ({ page }) => {
  await page.goto('/noche?noche=2026-12-10');
  const boton = page.getByRole('group', { name: 'Explorar C-1 y C-2' }).getByRole('button', { name: /C-1 / });
  await boton.focus();
  await page.keyboard.press('Enter');
  await expect(boton).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/conflicto=C-1/);
  await page.keyboard.press('Space');
  await expect(boton).toHaveAttribute('aria-pressed', 'false');
  await expect(page).not.toHaveURL(/conflicto=/);
  await expect(page.locator('.unifilar')).not.toHaveAttribute('data-linterna', '');
  await expect(boton).toBeFocused();
});

test('filtros por empresa y confianza, ventana configurable y cambio de noche con el riel', async ({ page }) => {
  await page.goto('/noche?noche=2026-12-10&empresa=Empresa%20Se%C3%B1ales');
  await expect(page.getByRole('heading', { name: 'Conflictos (1)' })).toBeVisible();
  await expect(page.getByText(C1)).toBeVisible();
  await page.getByRole('button', { name: /^Filtros y ventana/ }).click();
  await page.getByRole('button', { name: 'Quitar filtros' }).click();
  await expect(page.getByRole('heading', { name: 'Conflictos (2)' })).toBeVisible();

  await page.locator('summary', { hasText: 'Ventana 23:00–05:30' }).click();
  await page.getByLabel('Apertura comercial').fill('05:00');
  const aplicarVentana = page.getByRole('button', { name: 'Aplicar ventana' });
  await aplicarVentana.click();
  await expect(page).toHaveURL(/apertura=05%3A00/);
  await expect(page.getByText('IOT-S-005 termina a las 05:10 en Estación Lago, después del límite para la apertura de las 05:00.')).toBeVisible();
  await expect(aplicarVentana).toBeFocused();
  await page.getByRole('button', { name: 'Volver a la configuración' }).click();
  await expect(page.getByRole('heading', { name: 'Conflictos (2)' })).toBeVisible();
  await expect(page.getByLabel('Apertura comercial')).toHaveValue('05:30');

  await page.keyboard.press('Escape');
  await page.getByRole('navigation', { name: 'Elegir noche' }).getByRole('combobox').click();
  await page.getByRole('option', { name: 'Noche del vie 11 al sáb 12 dic' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Noche del vie 11 al sáb 12 dic' })).toBeVisible();
  await expect(page.locator('.unifilar-lienzo')).toHaveAttribute('data-entrada', 'siguiente');
  await expect(page.getByText('IOT-S-013 e IOT-S-014 coinciden 15 min en Estación Faro (23:30–23:45), vía 2.')).toBeVisible();

  // REAL-FIX: por defecto Línea muestra todas las confianzas; el aviso sale al elegir «Alta».
  await page.goto('/noche?noche=2026-12-14&confianza=alta');
  await expect(page.getByText('1 conflicto con datos supuestos o por confirmar queda fuera del filtro de confianza alta.')).toBeVisible();
  await page.getByRole('button', { name: 'Mostrar todos' }).click();
  await page.getByRole('button', { name: /^Filtros y ventana/ }).click();
  await expect(page.getByRole('radio', { name: 'Todas' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: /^C-1 · R\d\d · Por confirmar · No consta la hora de fin/ })).toBeVisible();
  await page.getByRole('button', { name: 'Ver C-1 en la línea' }).click();
  await expect(page.getByText('Faltan 2 datos: la hora de inicio de IOT-S-037 · la hora de fin de IOT-S-037.')).toBeVisible();
});

test('Línea guarda y recupera solo los trabajos de la empresa del mantenedor', async ({ page, request, context }) => {
  const fecha = '2026-11-25';
  for (const [referencia, empresa] of [['SINT-PROPIO', 'Empresa Ficticia'], ['SINT-AJENO', 'Empresa Otra']]) {
    const respuesta = await request.post('/api/eventos', { data: {
      id: `evt-linea-sesion-${referencia}`, tipo: 'intervencion-programada', creadoEn: '2026-11-25T22:00:00.000Z',
      payload: {
        numeroIot: referencia, empresa, tipo: 'mantenimiento', descripcion: 'Prueba sintética de alcance',
        inicio: { fecha, hora: '23:00' }, fin: { fecha, hora: '23:30' },
        zona: { codigo: 'EST-R', nombre: 'Estación Río', tipo: 'estacion', ordenLineal: 4 },
        confianza: 'alta', via: '1',
      },
    } });
    expect([200, 201]).toContain(respuesta.status());
  }

  await page.goto(`/noche?noche=${fecha}`);
  const propio = page.getByRole('button', { name: /^SINT-PROPIO\b.*Empresa Ficticia/ });
  const ajeno = page.getByRole('button', { name: /^SINT-AJENO\b.*Empresa Otra/ });
  await expect(propio).toBeVisible();
  await expect(ajeno).toBeVisible();
  await elegirRol(page, 'Mantenedor');
  await expect(page.getByText(/Solo lectura · rol Mantenedor \(simulado\)/)).toBeVisible();
  await expect(propio).toBeVisible();
  await expect(ajeno).toHaveCount(0);

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // Conserva el rol de esta pestaña al recargar y simula que la laptop ya no responde.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/Mostrando la noche guardada/)).toBeVisible();
  await expect(propio).toBeVisible();
  await expect(ajeno).toHaveCount(0);
  await context.setOffline(false);
});

test('sin red recarga la última noche guardada y lo dice', async ({ page, context }) => {
  await page.goto('/noche?noche=2026-12-10');
  await expect(page.getByText(C1)).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Noche del jue 10 al vie 11 dic' })).toBeVisible();
  await expect(page.getByText(/Sin conexión con el servidor. Mostrando la noche guardada en este dispositivo/)).toBeVisible();
  await expect(page.getByText(C1)).toBeVisible();
  await context.setOffline(false);
});

const lineaPorNombre = (page: Page) => page.getByRole('region', { name: /^Línea unifilar de/ });
const miniPorNombre = (page: Page) => page.getByRole('region', { name: 'Minimapa de la noche' });
const nivelZoom = (page: Page) => page.locator('.unifilar-porcentaje');
const desplazamiento = (page: Page) => lineaPorNombre(page).evaluate((el) => ({ x: el.scrollLeft, y: el.scrollTop }));

test('TMP-157 oculta el minimapa al 100 % aun con desborde y devuelve el foco al encajar', async ({ page }) => {
  await page.route('**/api/noche?*', async (ruta) => {
    const respuesta = await ruta.fetch();
    const noche = await respuesta.json() as NocheApi;
    const trabajo = noche.trabajos[0]!;
    await ruta.fulfill({ response: respuesta, json: {
      ...noche, zonas: noche.zonas.filter(({ codigo }) => codigo === trabajo.zona),
      trabajos: [trabajo], conflictos: [], empresas: [trabajo.empresa],
      resumen: { ...noche.resumen, trabajos: 1, conflictos: 0, bloquean: 0, empresas: 1 },
    } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/noche?noche=2026-12-10');
  const linea = lineaPorNombre(page);
  const mini = miniPorNombre(page);
  await expect(nivelZoom(page)).toHaveText('100 %');
  const desborde = () => linea.evaluate((el) => ({ x: el.scrollWidth - el.clientWidth, y: el.scrollHeight - el.clientHeight }));
  expect(await desborde()).toMatchObject({ y: 0 });
  expect((await desborde()).x).toBeGreaterThan(0);
  await expect(mini).toBeHidden();
  await linea.press('+');
  await expect(mini).toBeVisible();
  await mini.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await desplazamiento(page)).x).toBeGreaterThan(0);
  await mini.press('0');
  await expect(nivelZoom(page)).toHaveText('100 %');
  expect((await desborde()).x).toBeGreaterThan(0);
  await expect(mini).toBeHidden();
  await expect(linea).toBeFocused();
});

test('botones, Ctrl/Cmd con rueda, arrastre y minimapa mueven el mismo encuadre', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/noche?noche=2026-12-10');
  const linea = lineaPorNombre(page);
  const mini = miniPorNombre(page);
  await expect(mini).toBeHidden();
  expect(await linea.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Acercar', exact: true }).click();
  await expect(nivelZoom(page)).toHaveText('141 %');
  await expect(mini).toBeVisible();

  await linea.scrollIntoViewIfNeeded();
  const caja = (await linea.boundingBox())!;
  const punto = { x: caja.x + caja.width * 0.65, y: caja.y + 130 };
  const coordenadaBajoPuntero = () => page.evaluate(({ x, y }) => {
    const lienzo = document.querySelector<HTMLElement>('.unifilar-lienzo')!;
    const caja = lienzo.getBoundingClientRect();
    return { x: (x - caja.left) / caja.width, y: (y - caja.top) / caja.height };
  }, punto);

  await page.mouse.move(punto.x, punto.y);
  const ancla = await coordenadaBajoPuntero();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect(nivelZoom(page)).not.toHaveText('141 %');
  const resultado = await coordenadaBajoPuntero();
  expect(resultado.x).toBeCloseTo(ancla.x, 2);
  expect(resultado.y).toBeCloseTo(ancla.y, 2);

  const antesCmd = await nivelZoom(page).textContent();
  await page.keyboard.down('Meta');
  await page.mouse.wheel(0, -60);
  await page.keyboard.up('Meta');
  await expect(nivelZoom(page)).not.toHaveText(antesCmd!);

  const previo = await desplazamiento(page);
  await page.mouse.down();
  await page.mouse.move(punto.x - 85, punto.y - 55, { steps: 6 });
  await page.mouse.up();
  expect(await desplazamiento(page)).toMatchObject({ x: previo.x + 85, y: previo.y + 55 });
  await expect(page).not.toHaveURL(/(?:conflicto|trabajo)=/);

  const pista = mini.locator('.unifilar-mini-pista');
  await pista.scrollIntoViewIfNeeded();
  const mapa = (await pista.boundingBox())!;
  const límite = await linea.evaluate((el) => el.scrollWidth - el.clientWidth);
  await pista.click({ position: { x: mapa.width - 2, y: mapa.height / 2 } });
  await expect.poll(() => desplazamiento(page)).toEqual({ x: límite, y: previo.y + 55 });
  const resumen = mini.locator('.unifilar-mini-resumen');
  await expect(resumen).toHaveText(/^Vista general · \d{2}:\d{2}–\d{2}:\d{2} · .+/);
  const alFinal = await resumen.textContent();
  const posiciónResumen = (await resumen.boundingBox())!.y;
  await expect(mini.getByRole('status')).toHaveText(alFinal!);
  const marco = mini.locator('.unifilar-encuadre');
  const bordeAntes = (await marco.boundingBox())!;
  await page.mouse.move(bordeAntes.x + 8, bordeAntes.y + bordeAntes.height / 2);
  await page.mouse.down();
  await page.mouse.move(mapa.x + 2, mapa.y + 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await desplazamiento(page)).x).toBeLessThan(límite);
  await expect.poll(async () => (await marco.boundingBox())!.x).toBeLessThan(bordeAntes.x);
  expect(await desplazamiento(page)).toMatchObject({ y: previo.y + 55 });
  await expect(resumen).not.toHaveText(alFinal!);
  expect((await resumen.boundingBox())!.y).toBe(posiciónResumen);
  await expect(mini.getByRole('status')).toHaveText((await resumen.textContent())!);
  await expect(mini.getByText('Cierre 23:00')).toBeVisible();
  await expect(mini.getByText('Apertura 05:30')).toBeVisible();

  await page.getByRole('button', { name: 'Alejar', exact: true }).click();
  await expect(mini).toBeVisible();
  await page.getByRole('button', { name: 'Encajar la noche' }).click();
  await expect(nivelZoom(page)).toHaveText('100 %');
  await expect.poll(() => desplazamiento(page)).toEqual({ x: 0, y: 0 });
  await expect(mini).toBeHidden();
});

test('las flechas, más y menos, Tab y la pareja de conflictos conservan el foco', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/noche?noche=2026-12-10');
  const linea = lineaPorNombre(page);
  await linea.focus();
  await page.keyboard.press('+');
  await expect(nivelZoom(page)).toHaveText('141 %');
  const antes = await desplazamiento(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  expect((await desplazamiento(page)).x).toBeGreaterThan(antes.x);
  expect((await desplazamiento(page)).y).toBeGreaterThan(antes.y);
  await expect(linea).toBeFocused();

  const mini = miniPorNombre(page);
  await mini.focus();
  const antesMini = await desplazamiento(page);
  await page.keyboard.press('ArrowLeft');
  expect((await desplazamiento(page)).x).toBeLessThan(antesMini.x);
  await expect(mini).toBeFocused();
  await page.keyboard.press('-');
  await expect(nivelZoom(page)).toHaveText('100 %');
  await expect(mini).toBeHidden();
  await expect(linea).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(linea.getByRole('button', { name: /^IOT-/ }).first()).toBeFocused();

  await linea.focus();
  for (let paso = 0; paso < 4; paso++) await page.keyboard.press('+');
  const pista = mini.locator('.unifilar-mini-pista');
  const minimapa = (await pista.boundingBox())!;
  await pista.click({ position: { x: minimapa.width - 2, y: minimapa.height / 2 } });
  const enEncuadre = (codigo: string) => linea.getByRole('button', { name: new RegExp(`^${codigo}:`) }).evaluate((marcador) => {
    const vista = marcador.closest('.unifilar-desplazable')!.getBoundingClientRect();
    const eje = marcador.closest('.unifilar-rejilla')!.querySelector('.unifilar-eje')!.getBoundingClientRect();
    const zonas = marcador.closest('.unifilar-rejilla')!.querySelector('.unifilar-zonas')!.getBoundingClientRect();
    const caja = marcador.getBoundingClientRect();
    return caja.left >= zonas.right && caja.right <= vista.right && caja.top >= eje.bottom && caja.bottom <= vista.bottom;
  });
  await expect.poll(() => enEncuadre('C-1')).toBe(false);

  await mini.getByRole('button', { name: /^C-1:/ }).click();
  await expect(linea).toBeFocused();
  await expect.poll(() => enEncuadre('C-1')).toBe(true);
  await pista.click({ position: { x: minimapa.width - 2, y: minimapa.height / 2 } });
  await expect.poll(() => enEncuadre('C-1')).toBe(false);
  await mini.getByRole('button', { name: /^C-1:/ }).press('Enter');
  await expect.poll(() => enEncuadre('C-1')).toBe(true);

  const pareja = page.getByRole('group', { name: 'Explorar C-1 y C-2' });
  const c1 = pareja.getByRole('button', { name: /^C-1 · .*Corte de tracción/ });
  const c2 = pareja.getByRole('button', { name: /^C-2 · .*Dos intervenciones/ });
  await c1.focus();
  await page.keyboard.press('Enter');
  await expect(c1).toBeFocused();
  await expect(c1).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await expect(c1).toBeFocused();
  await expect(c1).toHaveAttribute('aria-pressed', 'true');
  await expect(linea.locator('.unifilar-marcador[aria-pressed="true"]')).toHaveText('C-1');
  await expect.poll(() => enEncuadre('C-1')).toBe(true);
  await page.keyboard.press('Tab');
  await expect(c2).toBeFocused();
  await page.keyboard.press('Space');
  await expect(c2).toBeFocused();
  await expect(c2).toHaveAttribute('aria-pressed', 'true');
  await expect(c1).toHaveAttribute('aria-pressed', 'false');
  await expect(linea.locator('.unifilar-marcador[aria-pressed="true"]')).toHaveText('C-2');
  await expect.poll(() => enEncuadre('C-2')).toBe(true);
  await expect(page.getByRole('status').filter({ hasText: 'Resaltado C-2' })).toBeVisible();
});

test('P3-2 centra el conflicto sin pedir un desplazamiento fuera del lienzo', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/noche?noche=2026-12-10');
  const linea = lineaPorNombre(page);
  await linea.evaluate((el) => {
    const desplazar = el.scrollTo.bind(el);
    el.scrollTo = (x?: number | ScrollToOptions, y?: number) => {
      if (typeof x === 'number' && typeof y === 'number') {
        el.dataset.destinoX = String(x);
        desplazar(x, y);
      } else {
        desplazar(typeof x === 'object' ? x : undefined);
      }
    };
  });
  await page.getByRole('group', { name: 'Explorar C-1 y C-2' }).getByRole('button', { name: /C-1 / }).click();
  await expect(linea).toHaveAttribute('data-destino-x', '0');
});

test('P2-5 agrupa el anuncio de rueda y bloquea los botones de zoom en sus límites', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.clock.install();
  await page.goto('/noche?noche=2026-12-10');
  const nivel = nivelZoom(page);
  const anuncio = page.getByRole('status', { name: 'Nivel de zoom' });
  const acercar = page.getByRole('button', { name: 'Acercar', exact: true });
  const alejar = page.getByRole('button', { name: 'Alejar', exact: true });
  const linea = lineaPorNombre(page);
  await expect(anuncio).toHaveText('100 %');
  expect((await nivel.boundingBox())!.width).toBe(1);
  await page.clock.pauseAt(new Date(Date.now() + 500));

  await expect(alejar).toBeDisabled();
  await alejar.focus();
  await expect(alejar).toBeFocused();
  // La primitiva bloquea el evento nativo antes de llamar al controlador.
  const pulsar = (el: HTMLElement) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  expect(await alejar.evaluate(pulsar)).toBe(false);
  await expect(nivel).toHaveText('100 %');

  for (let paso = 0; paso < 4; paso++) {
    await linea.dispatchEvent('wheel', { ctrlKey: true, cancelable: true, deltaY: -80 });
    await page.clock.runFor(100);
    await expect(anuncio).toHaveText('100 %');
  }
  await expect(nivel).toHaveText('379 %');
  await page.clock.runFor(149);
  await expect(anuncio).toHaveText('100 %');
  await page.clock.runFor(1);
  await expect(anuncio).toHaveText('379 %');

  await acercar.focus();
  await page.keyboard.press('Enter');
  await expect(anuncio).toHaveText('400 %');
  await expect(acercar).toBeDisabled();
  await expect(acercar).toBeFocused();
  expect(await acercar.evaluate(pulsar)).toBe(false);
});

test('un pellizco táctil amplía la unifilar sin ampliar la página', async ({ browser, baseURL }) => {
  const contexto = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await contexto.newPage();
    await page.goto('/noche?noche=2026-12-10');
    const linea = lineaPorNombre(page);
    await linea.scrollIntoViewIfNeeded();
    const caja = (await linea.boundingBox())!;
    const x = caja.x + caja.width * 0.68;
    const y = caja.y + 100;
    const tiempoBajoElCentro = () => linea.locator('.unifilar-lienzo').evaluate((elemento, x) => {
      const caja = elemento.getBoundingClientRect();
      return (x - caja.left) / caja.width;
    }, x);
    const tiempoInicial = await tiempoBajoElCentro();
    const cdp = await contexto.newCDPSession(page);
    const dedos = (separacion: number) => [{ x: x - separacion, y: y - separacion / 2, id: 0 }, { x: x + separacion, y: y + separacion / 2, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: dedos(18) });
    for (const paso of [24, 32, 40]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: dedos(paso) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(miniPorNombre(page)).toBeVisible();
    expect(Number.parseInt((await nivelZoom(page).textContent())!, 10)).toBeGreaterThan(160);
    expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
    expect(await tiempoBajoElCentro()).toBeCloseTo(tiempoInicial, 2);

    const previo = await desplazamiento(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 72, y: y - 48, id: 0 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(async () => (await desplazamiento(page)).x).toBeGreaterThan(previo.x);
    await expect.poll(async () => (await desplazamiento(page)).y).toBeGreaterThan(previo.y);
  } finally {
    await contexto.close();
  }
});

test('TMP-117 · un deslizamiento vertical al 100 % recorre las zonas y sigue hacia la lista', async ({ browser, baseURL }) => {
  const contexto = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await contexto.newPage();
    await page.goto('/noche?noche=2026-12-10');
    const linea = lineaPorNombre(page);
    await linea.scrollIntoViewIfNeeded();
    const cdp = await contexto.newCDPSession(page);
    const deslizar = async () => {
      const caja = (await linea.boundingBox())!;
      const x = caja.x + caja.width * 0.7;
      const y = caja.y + caja.height - 20;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (const avance of [20, 45, 80, 120]) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - avance }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await deslizar();
    await expect.poll(async () => (await desplazamiento(page)).y).toBeGreaterThan(0);
    await linea.evaluate((elemento) => { elemento.scrollTop = elemento.scrollHeight; });
    const previa = await page.evaluate(() => scrollY);
    await deslizar();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(previa);
    await expect(nivelZoom(page)).toHaveText('100 %');
  } finally {
    await contexto.close();
  }
});

test('TMP-144 identifica la empresa por su forma y nombre completo, sin placa', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/noche?noche=2026-12-10');
  const visor = lineaPorNombre(page);
  const trabajo = visor.getByRole('button', { name: /^IOT-S-006\b.*Empresa Vía/ });
  const leyenda = page.getByRole('list', { name: 'Empresas de la línea' }).getByRole('listitem').filter({ hasText: 'Empresa Vía' });
  await expect(leyenda).toBeVisible();
  expect(await trabajo.locator('.noche-forma').innerHTML()).toBe(await leyenda.locator('.noche-forma').innerHTML());
  await expect(visor.locator('.noche-placa')).toHaveCount(0);
  await expect(leyenda.locator('.noche-placa')).toHaveCount(0);
  await page.getByRole('button', { name: 'Leyenda', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Leyenda de Línea' })).toContainText('servicio comercial');
});

test('reflujo a 320, 390, 640 (zoom 200 %), 768 y 1280 px, también en Túnel', async ({ page }) => {
  for (const width of [320, 390, 640, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/noche?noche=2026-12-10');
    await expect(lineaPorNombre(page)).toBeVisible();
    const medir = () => page.evaluate(() => {
      const linea = document.querySelector('.unifilar-desplazable')!;
      const etiquetas = document.querySelector('.unifilar-zonas')!;
      const lista = document.querySelector('.noche-tabla-marco')!;
      const medianoche = document.querySelector('.unifilar-hora[data-medianoche] b')!.getBoundingClientRect();
      const limite = document.querySelector('.unifilar-limite')!.getBoundingClientRect();
      return {
        margenDelEje: medianoche.top - limite.bottom,
        pagina: document.documentElement.scrollWidth - window.innerWidth,
        lista: lista.scrollWidth - lista.clientWidth,
        linea: linea.scrollWidth - linea.clientWidth,
        util: linea.clientWidth - etiquetas.clientWidth,
      };
    });
    const claro = await medir();
    expect(claro.pagina, `desbordamiento a ${width}px`).toBeLessThanOrEqual(0);
    if (width === 390) await capturar(page, 'NOCHE_CAPTURA_390');
    if (width > 390) continue;

    const tunel = page.getByRole('button', { name: 'Modo túnel' });
    await tunel.click();
    await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    for (const medida of [claro, await medir()]) {
      expect(medida.pagina).toBeLessThanOrEqual(0);
      expect(medida.lista).toBe(0);
      expect(medida.linea).toBeGreaterThan(150);
      expect(medida.util).toBeGreaterThanOrEqual(160);
      expect(medida.margenDelEje).toBeGreaterThanOrEqual(0);
    }
    await tunel.click();
  }
});

test('TMP-117 · minimapa, controles y leyenda caben a 320 px con texto al 200 % en Túnel', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
  await page.goto('/noche?noche=2026-12-10');
  await page.locator('html').evaluate((elemento) => { elemento.style.fontSize = '200%'; });
  await expect(miniPorNombre(page)).toBeHidden();
  await page.getByRole('button', { name: 'Acercar', exact: true }).click();
  await page.getByRole('button', { name: 'Acercar', exact: true }).click();
  await expect(miniPorNombre(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const recortados = await page.locator('.unifilar-visor').evaluate((visor) => {
    const interior = visor.getBoundingClientRect();
    return [...visor.querySelectorAll('.unifilar-minimapa, .unifilar-mandos, .unifilar-zoom button')]
      .filter((elemento) => {
        const { left, right } = elemento.getBoundingClientRect();
        return left < interior.left || right > interior.right;
      }).map((elemento) => elemento.className || elemento.getAttribute('aria-label'));
  });
  expect(recortados).toEqual([]);
  const leyenda = page.getByRole('button', { name: 'Leyenda', exact: true });
  expect(await leyenda.evaluate((elemento) => elemento.scrollWidth - elemento.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole('button', { name: /^Conflictos \(/ }).click();
  await expect(page.getByRole('dialog', { name: 'Conflictos de la noche' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

/** Rótulos recortados por su bloque, rótulos que pisan otro bloque y marcadores que pisan un rótulo. */
async function medirRotulos(page: Page) {
  return page.evaluate(() => {
    const dentro = (a: DOMRect, b: DOMRect) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5;
    const cruzan = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
    const bloques = [...document.querySelectorAll<HTMLElement>('.unifilar-trabajo')];
    const rotulos = bloques.flatMap((bloque) => {
      const rotulo = bloque.querySelector<HTMLElement>('.unifilar-orden');
      if (!rotulo || getComputedStyle(rotulo).display === 'none') return [];
      return [{ bloque, rotulo, caja: rotulo.getBoundingClientRect(), cajaBloque: bloque.getBoundingClientRect() }];
    });
    const recortados = rotulos
      .filter(({ bloque, caja, cajaBloque, rotulo }) => (getComputedStyle(bloque).overflow !== 'visible' && !dentro(caja, cajaBloque)) || rotulo.scrollWidth > rotulo.clientWidth + 0.5)
      .map(({ rotulo }) => rotulo.textContent);
    const pisanBloque = rotulos
      .filter(({ bloque, caja }) => bloques.some((otro) => otro !== bloque && cruzan(caja, otro.getBoundingClientRect())))
      .map(({ rotulo }) => rotulo.textContent);
    const marcadores = [...document.querySelectorAll<HTMLElement>('.unifilar-marcador')];
    const pisanMarcador = marcadores
      .filter((marcador) => rotulos.some(({ caja }) => cruzan(marcador.getBoundingClientRect(), caja)))
      .map((marcador) => marcador.textContent);
    return { total: rotulos.length, recortados, pisanBloque, pisanMarcador };
  });
}

test('P1-5: a 1280 px ningún número de IOT se recorta ni pisa otro bloque o marcador', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const fecha of ['2026-12-10', '2026-12-11', '2026-12-14']) {
    await page.goto(`/noche?noche=${fecha}`);
    await expect(page.locator('.unifilar-trabajo').first()).toBeVisible();
    const medida = await medirRotulos(page);
    expect(medida.total, `rótulos visibles la noche ${fecha}`).toBeGreaterThan(0);
    expect(medida.recortados, `rótulos recortados la noche ${fecha}`).toEqual([]);
    expect(medida.pisanBloque, `rótulos sobre otro bloque la noche ${fecha}`).toEqual([]);
    expect(medida.pisanMarcador, `marcadores sobre un rótulo la noche ${fecha}`).toEqual([]);
  }
});

// Feedback v7 (PULIDO-PANTALLAS, TMP-166): en el escritorio, Túnel no agranda los controles más allá de 44 px (antes, 56).
test('P2-4 y P2-3: en Modo Túnel de escritorio cada trabajo mide 44 px y el trazo de Línea 1 se distingue del fondo', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/noche?noche=2026-12-10');
  await page.getByRole('button', { name: 'Modo túnel' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
  // /noche abre la vista Línea del tablero (ADR 0011): espera a que la unifilar esté dibujada antes de medir.
  await expect(page.locator('.unifilar-trabajo').first()).toBeVisible();
  const altos = await page.locator('.unifilar-trabajo').evaluateAll((bloques) => bloques.map((bloque) => bloque.getBoundingClientRect().height));
  expect(altos.length).toBeGreaterThan(0);
  expect(Math.min(...altos)).toBeGreaterThanOrEqual(44);
  expect(Math.max(...altos)).toBeLessThanOrEqual(44.5);
  // P1-1 de la revisión de TMP-166: cada conflicto de la pareja tiene su selector de 44 px; el resumen es texto aparte.
  const pareja = page.getByRole('group', { name: 'Explorar C-1 y C-2' });
  const selectores = pareja.getByRole('button');
  await expect(selectores).toHaveCount(2);
  for (const alto of await selectores.evaluateAll((botones) => botones.map((boton) => boton.getBoundingClientRect().height))) {
    expect(alto).toBeGreaterThanOrEqual(43.5);
    expect(alto).toBeLessThanOrEqual(44.5);
  }
  await expect(pareja.locator('.noche-pareja-resumen')).toHaveCount(2);
  const medida = await medirRotulos(page);
  expect(medida.recortados).toEqual([]);
  expect(medida.pisanBloque).toEqual([]);
  // El trazo usa el token de Línea 1 si existe y nunca queda por debajo de 3:1 frente a la superficie de la columna de zonas.
  const contraste = await page.evaluate(() => {
    const canal = (valor: number) => { const c = valor / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const luminancia = (color: string) => {
      const [r, g, b] = (color.match(/[\d.]+/g) ?? []).map(Number);
      return 0.2126 * canal(r!) + 0.7152 * canal(g!) + 0.0722 * canal(b!);
    };
    const trazo = getComputedStyle(document.querySelector('.unifilar-trazo line')!).stroke;
    const fondo = getComputedStyle(document.querySelector('.unifilar-zonas')!).backgroundColor;
    const [claro, oscuro] = [luminancia(trazo), luminancia(fondo)].sort((a, b) => b - a);
    return (claro! + 0.05) / (oscuro! + 0.05);
  });
  expect(contraste).toBeGreaterThanOrEqual(3);
});

test('P2-6: abrir y cerrar el detalle con teclado no pierde el foco', async ({ page }) => {
  // Otras suites siembran trabajos en paralelo y los códigos C-n pueden correrse: se localiza la tarjeta por su frase.
  await page.goto('/noche?noche=2026-12-10');
  const tarjeta = page.locator('.noche-conflicto').filter({ hasText: C1 });
  const ver = tarjeta.getByRole('button', { name: /^Ver C-\d+ en la línea$/ });
  await ver.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/conflicto=C-\d+/);
  await expect(tarjeta.locator('.noche-conflicto-titulo')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(tarjeta.getByRole('link', { name: 'Ver la intervención IOT-S-001' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/conflicto=C-\d+/);
  await expect(ver).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(tarjeta.locator('.noche-conflicto-titulo')).toBeFocused();
  await tarjeta.getByRole('button', { name: 'Quitar el resaltado' }).focus();
  await page.keyboard.press('Enter');
  await expect(ver).toBeFocused();
});

test('P1-3 y P1-4: confianza por tarjeta, regla por confirmar sin afirmar horas y trabajo con choque oculto', async ({ page }) => {
  await page.goto('/noche?noche=2026-12-10');
  await expect(page.locator('.noche-conflicto').filter({ hasText: C1 }).locator('.noche-confianza')).toHaveText('Confianza del cruce alta');

  await page.goto('/noche?noche=2026-12-14&confianza=alta');
  await page.getByRole('button', { name: /^IOT-S-037\b/ }).click();
  await expect(page.getByText('Sin conflictos visibles con este filtro', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Mostrar todos' }).click();
  const tarjeta = page.locator('.noche-conflicto').filter({ hasText: 'IOT-S-037' }).filter({ hasText: 'No consta la hora de fin' });
  await expect(tarjeta.locator('.noche-confianza')).toHaveText('Confianza de la alerta baja');
  await tarjeta.getByRole('button', { name: /^Ver C-\d+ en la línea$/ }).click();
  const regla = tarjeta.locator('.noche-regla').filter({ hasText: 'R04' });
  await expect(regla).toContainText('por confirmar');
  await expect(regla).not.toContainText(/termina a hora no consta/);
  await expect(regla).toContainText('No constan la hora de inicio ni la de fin de IOT-S-037');
  await expect(tarjeta.locator('.noche-pendiente')).toHaveText('Faltan 2 datos: la hora de inicio de IOT-S-037 · la hora de fin de IOT-S-037.');
});

test('3 000 trabajos en una noche se agregan y la lista se virtualiza sin congelar la página', async ({ page, request }) => {
  test.setTimeout(120_000);
  const zonas = catalogo.zonas;
  const eventos = Array.from({ length: 3000 }, (_, posicion) => {
    const zona = zonas[posicion % zonas.length]!;
    const turno = Math.floor(posicion / zonas.length);
    // Una de cada diez va en ambas vías y choca con su pareja de la misma franja: 300 conflictos R01 reales.
    const via = turno % 10 === 0 ? 'ambas' : turno % 2 === 0 ? '1' : '2';
    const minuto = 22 * 60 + 30 + Math.floor(turno / 2) * 8;
    const reloj = (total: number) => `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    const fecha = (total: number) => (total >= 24 * 60 ? '2027-01-16' : '2027-01-15');
    return {
      id: `evt-carga-${posicion}`, tipo: 'intervencion-programada', creadoEn: '2026-12-09T20:00:00.000Z',
      payload: {
        numeroIot: `CARGA-${posicion}`, empresa: `Empresa Carga ${posicion % 5}`, tipo: 'inspeccion', descripcion: 'Carga sintética',
        inicio: { fecha: fecha(minuto), hora: reloj(minuto) }, fin: { fecha: fecha(minuto + 6), hora: reloj(minuto + 6) },
        zona: { ...zona, adyacentes: [] }, via, confianza: 'alta',
      },
    };
  });
  for (let desde = 0; desde < eventos.length; desde += 200) {
    await Promise.all(eventos.slice(desde, desde + 200).map((evento) => request.post('/api/eventos', { data: evento })));
  }

  await page.addInitScript(() => {
    (window as unknown as { tareasLargas: number[] }).tareasLargas = [];
    new PerformanceObserver((lista) => {
      for (const entrada of lista.getEntries()) (window as unknown as { tareasLargas: number[] }).tareasLargas.push(entrada.duration);
    }).observe({ type: 'longtask', buffered: true });
  });
  await page.goto('/noche?noche=2027-01-15');
  await expect(page.getByText('3000 trabajos de 5 empresas', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Vista agregada: 3000 intervenciones/)).toBeVisible();
  await expect(page.locator('.unifilar-trabajo')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Conflictos (300)' })).toBeVisible();
  expect(await page.locator('.noche-conflicto').count()).toBeLessThan(40);
  expect(await page.getByRole('table').getByRole('row').count()).toBeLessThan(80);
  await page.getByRole('button', { name: 'Acercar', exact: true }).click();
  const mini = miniPorNombre(page);
  await expect(mini).toBeVisible();
  const fotogramas = await lineaPorNombre(page).evaluate(async (el) => {
    const intervalos: number[] = [];
    let anterior = await new Promise<number>(requestAnimationFrame);
    for (let paso = 0; paso < 36; paso++) {
      if (paso < 12) {
        const caja = el.getBoundingClientRect();
        el.dispatchEvent(new WheelEvent('wheel', {
          ctrlKey: true, cancelable: true, deltaY: paso < 6 ? -18 : 18,
          clientX: caja.left + caja.width * 0.7, clientY: caja.top + 130,
        }));
      } else {
        el.scrollBy(paso < 24 ? 12 : -12, paso < 24 ? 18 : -18);
      }
      const actual = await new Promise<number>(requestAnimationFrame);
      intervalos.push(actual - anterior);
      anterior = actual;
    }
    return intervalos.sort((a, b) => a - b);
  });
  const p95 = fotogramas[Math.ceil(fotogramas.length * 0.95) - 1]!;
  console.log(`3000 intervenciones: p95 de fotograma al ampliar y desplazar ${p95.toFixed(1)} ms`);
  expect(p95, 'p95 en ms durante zoom y desplazamiento con 3000 trabajos').toBeLessThan(100);
  await page.getByRole('button', { name: 'Encajar la noche' }).click();
  const maxima = await page.evaluate(() => Math.max(0, ...(window as unknown as { tareasLargas: number[] }).tareasLargas));
  console.log(`Tarea larga máxima con 3000 intervenciones: ${Math.round(maxima)} ms`);
  expect(maxima, 'tarea larga máxima en ms').toBeLessThan(1500);

  await page.getByRole('button', { name: 'Ver C-1 en la línea' }).click();
  await expect(page.locator('.unifilar-trabajo')).toHaveCount(2);
  await expect(page.locator('.unifilar-lente')).toBeVisible();
  await expect(page.locator('.unifilar-trabajo[aria-pressed="true"]')).toHaveCount(2);
  // P2-5: fuera del tramo elegido, la ocupación pasa a la gama neutra de la linterna; dentro conserva su tinte.
  await expect(page.locator('.unifilar-franja[data-iluminada]').first()).toBeAttached();
  const tintes = await page.evaluate(() => {
    const tono = (elemento: Element | null) => getComputedStyle(elemento!).getPropertyValue('--tono-ocupacion').trim();
    return {
      fuera: tono(document.querySelector('.unifilar-franja:not([data-iluminada])[data-nivel="4"]') ?? document.querySelector('.unifilar-franja:not([data-iluminada])')),
      dentro: tono(document.querySelector('.unifilar-franja[data-iluminada]')),
    };
  });
  expect(tintes.fuera, 'franja atenuada sin el tinte de ocupación').not.toBe(tintes.dentro);
  await expect(page.locator('.unifilar-franja').count()).resolves.toBeLessThanOrEqual(8);

  await page.getByRole('button', { name: /^Filtros y ventana/ }).click();
  await page.getByRole('combobox', { name: 'Zona' }).click();
  await page.getByRole('option', { name: 'Estación Río' }).click();
  await expect(page.locator('.unifilar-trabajo')).toHaveCount(100);
  await page.keyboard.press('Escape');

  // P3-3: al cambiar la altura de fila, la ventana vuelve al inicio incluso si scroll aún no llega.
  const tabla = page.getByRole('table');
  const marcoLista = page.locator('.noche-tabla-marco');
  const primeraFila = tabla.getByRole('row', { name: /CARGA-/ }).first();
  await expect(primeraFila).toHaveAttribute('aria-rowindex', '2');
  await marcoLista.evaluate((el) => { el.scrollTop = 1800; });
  await expect(primeraFila).not.toHaveAttribute('aria-rowindex', '2');
  await marcoLista.evaluate((el) => el.addEventListener('scroll', (evento) => evento.stopImmediatePropagation(), { capture: true }));
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => marcoLista.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(primeraFila).toHaveAttribute('aria-rowindex', '2');
});

test('TMP-77 P2-2 abre directamente los pendientes y distingue las dos confianzas', async ({ page, request }) => {
  const fecha = '2031-04-12';
  const varios = [
    ['SINT-PEND-A', 1, undefined, undefined],
    ['SINT-PEND-B', 1, undefined, '2'],
    ['SINT-CONF-A', 3, '23:10', '1'],
    ['SINT-CONF-B', 3, '23:10', '1'],
  ] as const;
  for (const [id, ordenLineal, hora, via] of varios) {
    const respuesta = await request.post('/api/eventos', { data: {
      id,
      tipo: 'intervencion-programada',
      payload: {
        numeroIot: id, empresa: 'Empresa ficticia TMP-77', tipo: 'prueba', descripcion: 'Ensayo sintético',
        inicio: { fecha, hora }, fin: { fecha, hora: '23:30' }, via, confianza: 'alta',
        zona: { codigo: `Z-FIC-${ordenLineal}`, nombre: `Zona de prueba ${ordenLineal}`, tipo: 'estacion', ordenLineal },
      },
    } });
    expect(respuesta.ok()).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/noche?noche=${fecha}&confianza=alta`);
  const conflictos = page.getByRole('button', { name: /^Conflictos \(/ });
  await conflictos.click();
  const control = page.getByRole('button', { name: 'Ver pendientes (1)' });
  const tarjetas = page.locator('.noche-conflicto');
  await expect(tarjetas).toHaveCount(1);
  await control.focus({ timeout: 5_000 });
  await page.keyboard.press('Enter');
  await expect(control).toHaveAttribute('aria-pressed', 'true');
  await expect(tarjetas).toHaveCount(1);
  const pendiente = tarjetas.filter({ hasText: 'Cruce potencial en la misma zona' });
  await expect(pendiente.getByText('Confianza del cruce baja', { exact: true })).toBeVisible();
  await pendiente.getByRole('button', { name: /^Ver C-\d+ en la línea$/ }).click();
  await conflictos.click();
  await expect(pendiente.getByText('Confianza de transcripción alta', { exact: false })).toHaveCount(2);
  await control.click();
  await expect(control).toHaveAttribute('aria-pressed', 'false');
  await expect(tarjetas).toContainText(['SINT-CONF-A']);
});

test.describe('TMP-77 r2 · pendientes de Noche', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/noche?noche=2026-12-14&confianza=alta');
    await page.getByRole('button', { name: /^Conflictos \(/ }).click();
  });

  test('P2-1 reserva la acción principal para la intervención abierta', async ({ page }) => {
    const panel = page.getByRole('region', { name: /^Conflictos/ });
    await panel.getByRole('button', { name: 'Ver pendientes (1)' }).click();
    await panel.getByRole('button', { name: 'Ver C-1 en la línea' }).click();
    await page.getByRole('button', { name: /^Conflictos \(/ }).click();
    const accion = panel.getByRole('link', { name: /^Ver la intervención/ }).first();
    await expect(accion).toBeVisible();
    await expect(accion).toHaveAttribute('data-principal', '');
    await expect(page.locator('[data-principal]:visible')).toHaveCount(1);
  });

  test('P2-2 deja al menos 8 px debajo del botón en ambos estados', async ({ page }) => {
    const pendientes = page.getByRole('button', { name: 'Ver pendientes (1)' });
    const separacion = () => pendientes.evaluate((boton) =>
      boton.nextElementSibling!.getBoundingClientRect().top - boton.getBoundingClientRect().bottom,
    );
    await expect(page.locator('.noche-aviso-confianza')).toBeVisible();
    expect(await separacion()).toBeGreaterThanOrEqual(8);

    await pendientes.click();
    await expect(page.getByRole('button', { name: 'Ver C-1 en la línea' })).toBeVisible();
    expect(await separacion()).toBeGreaterThanOrEqual(8);
  });

  test('P2-3 muestra el filtro efectivo y permite volver a Alta', async ({ page }) => {
    await page.getByRole('button', { name: 'Ver pendientes (1)' }).click();
    await expect(page.getByText('Confianza de la alerta baja', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await page.getByRole('button', { name: /^Filtros y ventana/ }).click();
    const filtro = page.getByRole('radiogroup', { name: 'Confianza del cruce' });
    const alta = filtro.getByRole('radio', { name: 'Alta', exact: true });
    await expect(filtro.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(filtro).toHaveAccessibleDescription('Mientras ves los pendientes, el filtro de confianza está en pausa.');

    await alta.focus();
    await page.keyboard.press('Space');
    await expect(alta).toBeChecked();
    await expect(page).not.toHaveURL(/pendientes=1/);
    await expect(page.getByText('Confianza de la alerta baja', { exact: true })).toHaveCount(0);
  });
});

test('REAL-FIX P1-1: por defecto Línea cuenta los choques de confianza media, como el Tablero', async ({ page, request }) => {
  const fecha = '2031-05-20';
  for (const id of ['SINT-MEDIA-A', 'SINT-MEDIA-B']) {
    const respuesta = await request.post('/api/eventos', { data: {
      id, tipo: 'intervencion-programada',
      payload: {
        numeroIot: id, empresa: 'Empresa ficticia REAL-FIX', tipo: 'prueba', descripcion: 'Hora y vía completadas por el equipo',
        inicio: { fecha, hora: '23:10' }, fin: { fecha, hora: '23:40' }, via: '1', confianza: 'media',
        zona: { codigo: 'Z-FIC-MEDIA', nombre: 'Zona de prueba media', tipo: 'estacion', ordenLineal: 4 },
      },
    } });
    expect(respuesta.ok()).toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/noche?noche=${fecha}`);
  await expect(page.getByRole('heading', { name: 'Conflictos (1)' })).toBeVisible();
  await expect(page.locator('.noche-estado').first()).toHaveText(/1 bloquea/);
  const abrirFiltros = page.getByRole('button', { name: /^Filtros y ventana/ });
  await expect(abrirFiltros).toHaveAccessibleName('Filtros y ventana');
  await abrirFiltros.click();
  await expect(page.getByRole('radio', { name: 'Todas' })).toBeChecked();
  await page.getByRole('radio', { name: 'Alta', exact: true }).click();
  await expect(page).toHaveURL(/confianza=alta/);
  await expect(page.locator('.noche-estado').first()).toHaveText(/0 bloquean/);
  await page.getByRole('radio', { name: 'Todas' }).click();
  await expect(page).not.toHaveURL(/confianza=/);
  await expect(page.locator('.noche-estado').first()).toHaveText(/1 bloquea/);
});
