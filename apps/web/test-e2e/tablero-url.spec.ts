import { test, expect, type Page } from '@playwright/test';

/*
 * Tablero (TMP-82, TABLERO-UI-FIX): una sola fuente de fecha y empresa entre Lista, Tablero, Línea y ficha (P1-5),
 * opciones de Vista que la vista sí dibuja (P2-1) y foco tras la tecla V (P2-2).
 * `GET /v2/tablero` se sirve en memoria con datos sintéticos (como en tablero.spec.ts); la Línea usa `/noche`
 * de la API de pruebas con su fixture sintético.
 */

type Estado = 'planificada' | 'en_curso' | 'entregada' | 'recibida' | 'verificada' | 'aprobada';
const ESTADOS: Estado[] = ['planificada', 'en_curso', 'entregada', 'recibida', 'verificada', 'aprobada'];
const EMPRESAS = ['Empresa Vía', 'Empresa Señales', 'Empresa Energía', 'Empresa Catenaria', 'Empresa Estaciones'];
const NOCHE = '2026-12-10';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function generar(total: number) {
  return Array.from({ length: total }, (_, i) => {
    const inicio = new Date(Date.UTC(2026, 11, 11, 3, 0) + ((i * 17) % 360) * 60_000);
    const fin = new Date(inicio.getTime() + 60 * 60_000);
    const conflicto = i === 0 || i === 1 || i % 11 === 3;
    return {
      id: uuid(i + 1), version: 3, referencia: `IOT-S-${String(i + 1).padStart(4, '0')}`, titulo: `Trabajo sintético ${i + 1}`,
      descripcion: null, estado: ESTADOS[i % ESTADOS.length]!, prioridad: (['critica', 'alta', 'media', 'baja', null] as const)[i % 5]!,
      puntajeRiesgo: null, empresa: EMPRESAS[i % EMPRESAS.length]!, cuadrilla: null, sistema: 'Vía', zona: `Estación ${String.fromCharCode(65 + (i % 12))}`,
      zonaOrden: i % 12, via: '1', fecha: NOCHE, inicio: inicio.toISOString(), fin: fin.toISOString(), horaConsta: true, estimadoMin: 60,
      venceA: '2026-12-11T10:30:00.000Z', etiquetas: conflicto ? ['conflicto'] : [],
      conflictos: conflicto ? [{ codigo: `C-${(i % 4) + 1}`, severidad: 'alerta', regla: 'Regla sintética.', con: uuid(i === 0 ? 2 : 1) }] : [],
      checklistPendiente: null, hallazgosAbiertos: 0, criticosAbiertos: 0, comentarios: 0,
      actualizadoEn: new Date(Date.UTC(2026, 11, 11, 2, 0) + i * 60_000).toISOString(), fuente: null,
      necesitaMiAccion: false,
    };
  });
}

async function montarApi(page: Page) {
  const trabajos = generar(36);
  await page.route('**/api/v2/tablero**', (route) => route.fulfill({
    json: { desde: NOCHE, hasta: '2026-12-11', rol: 'supervisor', generadoEn: '2026-12-11T03:00:00.000Z', trabajos },
  }));
}

const consulta = (page: Page) => new URL(page.url()).searchParams;

for (const ancho of [320, 390]) {
  for (const tunel of [false, true]) {
    test(`TMP-102: la fecha, las empresas y los mandos de Línea caben a ${ancho} px al 200 % en ${tunel ? 'Túnel' : 'claro'}`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 844 });
      if (tunel) await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
      await montarApi(page);
      await page.goto('/trabajos?vista=linea&desde=2026-12-10&hasta=2026-12-12&f.empresa=Empresa%20Se%C3%B1ales,Empresa%20Energ%C3%ADa');
      await expect(page.locator('html')).toHaveAttribute('data-tema', tunel ? 'oscuro' : 'claro');
      await expect(page.getByRole('navigation', { name: 'Elegir noche' })).toBeVisible();
      await page.evaluate(async () => {
        document.documentElement.style.fontSize = '200%';
        await document.fonts.ready;
      });
      await expect(page.getByRole('button', { name: 'Quitar filtro Empresa Señales' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Quitar filtro Empresa Energía' })).toBeVisible();
      await page.getByText(/^Filtros y ventana/).click();
      await expect(page.getByRole('group', { name: 'Filtros de la noche' })).toBeVisible();
      await expect.poll(() => page.locator(
        '.tb-chip-quitable, .noche-selector button, .noche-filtros button, .noche-segmentos [role="radio"]',
      ).evaluateAll((controles) => controles.flatMap((control) => {
        const limite = control.closest('ul.tb-filtros-activos, .noche-selector, .noche-filtros')!.getBoundingClientRect();
        const caja = control.getBoundingClientRect();
        const contenidos = Array.from(control.querySelectorAll('svg'), (svg) => svg.getBoundingClientRect());
        const textos = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
        for (let nodo = textos.nextNode(); nodo; nodo = textos.nextNode()) {
          if (!nodo.textContent?.trim() || nodo.parentElement?.closest('.visualmente-oculto, [aria-hidden="true"]')) continue;
          const rango = document.createRange();
          rango.selectNodeContents(nodo);
          contenidos.push(...rango.getClientRects());
        }
        const fuera = caja.left < limite.left - 1 || caja.right > Math.min(limite.right, innerWidth) + 1;
        const cortado = contenidos.some((parte) => parte.width > 1 && (parte.left < caja.left - 1 || parte.right > caja.right + 1));
        return fuera || cortado ? [control.textContent?.trim()] : [];
      }))).toEqual([]);

      await page.keyboard.press('Escape');
      await expect(page.getByRole('group', { name: 'Filtros de la noche' })).toBeHidden();
      const fecha = page.getByRole('button', { name: /^Quitar filtro Del / });
      await expect(fecha).toContainText('2026-12-12');
      await fecha.locator('svg').click();
      await expect(fecha).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Quitar filtro Empresa Señales' })).toBeVisible();
    });
  }
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => console.error('Error de página:', error));
});

test('un enlace pegado de Línea dibuja su noche y su empresa, y quitar la empresa la borra de la URL', async ({ page }) => {
  await montarApi(page);
  await page.goto('/trabajos?vista=linea&desde=2026-12-11&hasta=2026-12-12&f.critico=1&f.empresa=Empresa%20Se%C3%B1ales');
  await expect.poll(() => consulta(page).get('noche')).toBe('2026-12-11');
  expect(consulta(page).getAll('empresa')).toEqual(['Empresa Señales']);
  await expect(page.getByRole('heading', { level: 1, name: 'Noche del vie 11 al sáb 12 dic' })).toBeVisible();
  // Los filtros que la Línea aplica se ven; el que no (hallazgo crítico) se anuncia para Lista y Tablero.
  await expect(page.getByRole('button', { name: 'Quitar filtro Empresa Señales' })).toBeVisible();
  await expect(page.getByText('En Línea se aplican la fecha y las empresas. Otro filtro', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: 'Quitar filtro Empresa Señales' }).click();
  await expect.poll(() => consulta(page).has('empresa')).toBe(false);
  expect(consulta(page).has('f.empresa')).toBe(false);
  expect(consulta(page).get('noche')).toBe('2026-12-11');
  expect(consulta(page).get('f.critico')).toBe('1');
});

test('de Lista a Línea y vuelta se conservan fecha, empresa y el resto de filtros', async ({ page }) => {
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&f.empresa=Empresa%20Se%C3%B1ales&f.conflicto=1&desde=2026-12-10&hasta=2026-12-11');
  await expect(page.getByRole('status').filter({ hasText: '1 trabajo en Todos, 3 filtros activos.' })).toBeAttached();
  await page.getByRole('radio', { name: 'Línea', exact: true }).check();
  await expect.poll(() => consulta(page).get('noche')).toBe('2026-12-10');
  expect(consulta(page).getAll('empresa')).toEqual(['Empresa Señales']);
  await expect(page.getByRole('heading', { level: 1, name: 'Noche del jue 10 al vie 11 dic' })).toBeVisible();
  await page.getByRole('radio', { name: 'Lista', exact: true }).check();
  await expect(page.getByRole('status').filter({ hasText: '1 trabajo en Todos, 3 filtros activos.' })).toBeAttached();
  const vuelta = consulta(page);
  expect([vuelta.get('desde'), vuelta.get('hasta'), vuelta.get('f.empresa'), vuelta.get('f.conflicto')])
    .toEqual(['2026-12-10', '2026-12-11', 'Empresa Señales', '1']);
});

test('dentro de Línea, otra noche o quitar las empresas de la Noche cambian el filtro del tablero', async ({ page }) => {
  await montarApi(page);
  await page.goto('/noche?noche=2026-12-10&empresa=Empresa%20Se%C3%B1ales');
  await expect.poll(() => consulta(page).get('f.empresa')).toBe('Empresa Señales');
  expect([consulta(page).get('desde'), consulta(page).get('hasta')]).toEqual(['2026-12-10', '2026-12-11']);
  await expect(page.getByRole('heading', { name: 'Conflictos (1)' })).toBeVisible();
  await page.getByRole('button', { name: /^Filtros y ventana/ }).click();
  await page.getByRole('button', { name: 'Quitar filtros', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Conflictos (2)' })).toBeVisible();
  await expect.poll(() => consulta(page).has('f.empresa')).toBe(false);
  expect(consulta(page).has('empresa')).toBe(false);

  await page.keyboard.press('Escape');
  await page.getByRole('navigation', { name: 'Elegir noche' }).getByRole('combobox').click();
  await page.getByRole('option', { name: 'Noche del vie 11 al sáb 12 dic' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Noche del vie 11 al sáb 12 dic' })).toBeVisible();
  await expect.poll(() => [consulta(page).get('desde'), consulta(page).get('hasta')]).toEqual(['2026-12-11', '2026-12-12']);
});

test('«Esta noche» fija su rango en la URL y el enlace a la ficha lleva su noche', async ({ page }) => {
  // Reloj fijo en la noche del fixture: sin él, «Esta noche» depende del día en que corre la prueba.
  await page.clock.setFixedTime(new Date('2026-12-10T23:00:00-05:00'));
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos');
  const fila = page.getByRole('link', { name: /^IOT-S-0001\b/ });
  await expect(fila).toHaveAttribute('href', /desde=2026-12-10&hasta=2026-12-11/);
  await page.getByRole('navigation', { name: 'Secciones del tablero' }).getByRole('link', { name: /^Esta noche/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Esta noche' })).toBeVisible();
  await expect.poll(() => [consulta(page).get('desde'), consulta(page).get('hasta')]).toEqual(['2026-12-10', '2026-12-11']);
  // Elegir «Esta noche» en el filtro no saca de la sección; «Ayer» sí pasa a Todos.
  await page.getByRole('button', { name: /^Filtro/ }).click();
  const menu = page.getByRole('dialog', { name: 'Filtrar trabajos' });
  await expect(menu.getByRole('radio', { name: 'Esta noche' })).toBeChecked();
  await menu.getByRole('radio', { name: 'Ayer' }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { level: 1, name: 'Todos' })).toBeVisible();
  expect([consulta(page).get('desde'), consulta(page).get('hasta')]).toEqual(['2026-12-09', '2026-12-10']);
});

test('V deja el foco en el selector de la vista nueva y el menú Vista solo ofrece lo que esa vista dibuja', async ({ page }) => {
  await montarApi(page);
  // TABLERO-INICIO (TMP-156): V recorre Tablero, Lista y Línea, el orden del selector.
  await page.goto('/trabajos?seccion=todos');
  await page.getByRole('grid', { name: 'Trabajos por estado' }).getByRole('link', { name: /^IOT-S-0001\b/ }).focus();
  await page.keyboard.press('v');
  await expect(page.getByRole('list', { name: 'Trabajos de Todos' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Lista', exact: true })).toBeFocused();
  await page.getByRole('radio', { name: 'Tablero', exact: true }).check();
  await expect(page.getByRole('grid', { name: 'Trabajos por estado' })).toBeVisible();

  await page.getByRole('button', { name: 'Vista' }).click();
  const menu = page.getByRole('dialog', { name: 'Vista' });
  // r2 P2-3: un selector por renglón, como en Dex 20–21.
  const columnas = menu.getByRole('combobox', { name: 'Columnas por', exact: true });
  await expect(columnas).toHaveValue('estado');
  await expect(columnas.getByRole('option', { name: 'Ninguno' })).toHaveCount(0);
  await expect(menu.getByRole('combobox', { name: 'Subagrupar por' })).toHaveCount(0);
  const completados = menu.getByRole('combobox', { name: 'Completados', exact: true });
  await expect(completados).toHaveValue('semana');
  await completados.selectOption({ label: 'Último día' });
  await expect.poll(() => consulta(page).get('completados')).toBe('dia');
  await page.keyboard.press('Escape');

  await page.getByRole('radio', { name: 'Tablero', exact: true }).focus();
  await page.keyboard.press('v');
  await expect(page.getByRole('radio', { name: 'Lista', exact: true })).toBeFocused();
  await expect.poll(() => consulta(page).get('vista')).toBe('lista');
});

for (const [limites, desde, hasta, titulo, vacia] of [
  ['desde=2026-12-10&hasta=2026-12-11', '2026-12-10', '2026-12-11', 'Noche del jue 10 al vie 11 dic', false],
  ['desde=2026-12-10', '2026-12-10', '2026-12-11', 'Noche del jue 10 al vie 11 dic', false],
  ['hasta=2026-12-11', '2026-12-10', '2026-12-11', 'Noche del jue 10 al vie 11 dic', false],
  ['hasta=2026-12-08', '2026-12-07', '2026-12-08', 'Noche del lun 7 al mar 8 dic', true],
] as const) {
  test(`Línea, el tablero y la guía comparten el encuadre con ${limites}`, async ({ page }) => {
    const lectura = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v2/tablero' && r.ok());
    await page.goto(`/trabajos?vista=linea&${limites}`);
    expect(await (await lectura).json()).toMatchObject({ desde, hasta });
    await expect.poll(() => consulta(page).get('noche')).toBe(desde);
    await expect(page.getByRole('heading', { level: 1, name: titulo })).toBeVisible();
    if (vacia) await expect(page.getByText('Aún no hay intervenciones para esta noche')).toBeVisible();
    else await expect(page.locator('.unifilar')).toBeVisible();

    await page.keyboard.press('Control+j');
    const entrada = page.getByRole('dialog', { name: 'Guía de la noche' }).getByRole('textbox', { name: 'Pregunta u orden' });
    const guia = page.waitForRequest((r) => {
      const url = new URL(r.url());
      return url.pathname === '/api/noche' && url.searchParams.get('confianza') === 'baja';
    });
    await entrada.fill('Qué miro esta noche');
    await entrada.press('Enter');
    expect(new URL((await guia).url()).searchParams.get('fecha')).toBe(desde);
  });
}
