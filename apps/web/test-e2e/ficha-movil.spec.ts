import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { RespuestaAvisosSchema } from '../../../packages/dominio/src/avisos/contrato.js';
import { elegirRol } from './fixtures/rol.js';
import { esperarBandeja } from './fixtures/esperar-avisos.js';
import { iniciarServidorVite } from './fixtures/servidor-vite.js';
import { prepararEscenario } from '../../../fixtures/sinteticos/guion-demo/escenario.js';
import { bomba, noche as nocheConConflicto } from '../../../fixtures/sinteticos/guion-demo/libro.js';
import { entornoEntrega, fotosEntrega } from '../../api/test/entrega-fixture.js';

// FICHA-MOVIL (TMP-96): en el teléfono el mantenedor hace todo dentro de la ficha /trabajo/:id, con Inspección y
// Entrega como secciones y UNA acción principal en la barra flotante. Datos sintéticos de apps/api/test/entrega-fixture.
const capturas = process.env.CAPTURAS_FICHA;
const NOCHE = '2026-12-09';
// Rango explícito: con `noche=` el tablero pide la noche operativa en curso, que cambia a mediodía; desde entonces la
// lectura caía al adaptador (sin comentarios) y estas pruebas dependían de la hora (OF-FICHA, TMP-121).
const RANGO = `desde=${NOCHE}&hasta=2026-12-10`;

async function montar(conflicto = false) {
  const escenario = conflicto ? await prepararEscenario() : undefined;
  const entorno = escenario?.entorno ?? entornoEntrega();
  const api = serve({ fetch: entorno.fetch, hostname: '127.0.0.1', port: 0 });
  if (!escenario) await entorno.confirmar('supervisor', entorno.propuesta(0, { tipo: 'intervencion-planificada', datos: { plan: {
    ...entorno.plan, codigoActividad: 'ACT-DEMO', sistema: 'Soportes de prueba',
  } } }));
  if (!api.listening) await new Promise<void>((resolver) => api.once('listening', resolver));
  const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  const web = await iniciarServidorVite([{
    name: 'api-de-la-ficha',
    config: () => ({ server: { proxy: { '/api': { target: apiUrl, rewrite: (ruta) => ruta.replace(/^\/api/, '') } } } }),
  }]);
  return {
    id: escenario?.id ?? entorno.id,
    origen: web.origen,
    cerrar: async () => {
      await web.cerrar();
      if ('closeAllConnections' in api) api.closeAllConnections();
      await new Promise<void>((resolver) => api.close(() => resolver()));
      entorno.cerrar();
    },
  };
}

async function capturar(page: Page, nombre: string) {
  if (!capturas) return;
  await page.waitForFunction(() => document.getAnimations().every((animacion) => animacion.playState !== 'running'));
  await page.screenshot({ path: `${capturas}/${nombre}.png` });
}

async function tunel(page: Page) {
  await page.getByRole('button', { name: 'Modo túnel' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
}

const barraDe = (page: Page) => page.getByRole('group', { name: 'Acción del trabajo' });

/** Solape en píxeles entre el elemento con foco y la barra flotante (0 si no se tocan o el foco está en la barra). */
async function solapeConBarra(page: Page) {
  return page.evaluate(() => {
    const barra = document.querySelector('.fm-barra');
    const foco = document.activeElement;
    if (!barra || !(foco instanceof HTMLElement) || barra.contains(foco) || foco === document.body) return 0;
    const a = foco.getBoundingClientRect();
    const b = barra.getBoundingClientRect();
    if (a.width === 0 && a.height === 0) return 0;
    return Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) * (Math.min(a.right, b.right) > Math.max(a.left, b.left) ? 1 : 0);
  });
}

async function alturaDe(localizador: Locator) {
  return (await localizador.boundingBox())!.height;
}

for (const caso of [
  { ancho: 390, tunel: false, nombre: '390-claro' },
  { ancho: 390, tunel: true, nombre: '390-tunel' },
  { ancho: 320, tunel: false, nombre: '320-claro' },
  { ancho: 320, tunel: true, nombre: '320-tunel' },
]) {
  test(`a ${caso.nombre}: del tablero a la ficha, inspección completa y entrega sin cambiar de ruta`, async ({ page }) => {
    const montaje = await montar();
    try {
      await page.setViewportSize({ width: caso.ancho, height: 844 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos&vista=lista`);
      await elegirRol(page, 'Mantenedor');
      if (caso.tunel) await tunel(page);
      await page.getByRole('list', { name: 'Trabajos de Todos' }).getByRole('link', { name: /^IOT-DEMO-07\b/ }).click();
      await expect(page).toHaveURL(new RegExp(`/trabajo/${montaje.id}\\?`));
      const ruta = new URL(page.url()).pathname;
      await expect(page.getByRole('heading', { level: 1, name: 'Inspección del soporte de prueba' })).toBeVisible();

      // Cabecera DePaso: estado en pastilla, minilínea con su tramo y la acción principal en la barra flotante.
      await expect(page.locator('.tb-ficha-esenciales .tb-chip-estado')).toHaveText('Planificada');
      await expect(page.getByRole('list', { name: 'Zonas con trabajo esta noche, en el orden de la línea' })).toContainText('Tramo de prueba');
      const barra = barraDe(page);
      await expect(barra).toHaveCSS('position', 'fixed');
      const principal = barra.getByRole('button', { name: 'Empezar inspección', exact: true });
      await expect(principal).toHaveAccessibleDescription('Falta 1 punto de la lista');
      expect(await alturaDe(principal)).toBeGreaterThanOrEqual(caso.tunel ? 64 : 48);
      // La barra nunca se sale de la pantalla ni la ficha desborda a lo ancho.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(caso.ancho);
      if (caso.ancho === 390) await capturar(page, `ficha-${caso.nombre}`);

      // La acción lleva a la sección y deja el foco en el punto que toca, sin cambiar de pantalla.
      await principal.click();
      const inspeccion = page.getByRole('region', { name: 'Inspección', exact: true });
      await expect(inspeccion.getByRole('heading', { level: 3, name: 'Soporte fijo' })).toBeFocused();
      await expect.poll(() => solapeConBarra(page)).toBe(0);
      const cumple = inspeccion.getByRole('button', { name: /^Cumple/ });
      if (caso.tunel) {
        expect.soft(await alturaDe(inspeccion.getByRole('button', { name: /Abrir la cola/ }))).toBeGreaterThanOrEqual(56);
        for (const selector of ['.tb-volver', '.tb-hora', '.tb-prioridad', '.tb-actividad-linea', '.tb-propiedades dt', '.tb-propiedades dd']) {
          const fuente = await page.locator(`.fm-ficha ${selector}`).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
          expect.soft(fuente, selector).toBeGreaterThanOrEqual(16);
        }
      }
      // ADR 0010: teclas de campo de 56 en Túnel; la principal (barra) de 64.
      if (caso.tunel) expect(await alturaDe(cumple)).toBeGreaterThanOrEqual(56);
      await cumple.click();
      await expect(inspeccion.getByText('Guardado en este teléfono').or(inspeccion.getByText('Recibido en el servidor'))).toBeVisible();
      await inspeccion.getByRole('button', { name: /^Terminar inspección/ }).click();
      await expect(inspeccion.getByRole('heading', { level: 3, name: 'Inspección guardada' })).toBeFocused();
      // P2-1 de FICHA-FIX: también las teclas secundarias sin consecuencia miden 56 en Túnel.
      if (caso.tunel) expect(await alturaDe(inspeccion.getByRole('button', { name: 'Revisar puntos' }))).toBeGreaterThanOrEqual(56);
      if (caso.ancho === 390) await capturar(page, `inspeccion-${caso.nombre}`);

      // Con la lista completa, la acción principal pasa a «Entregar» en vivo (el tablero sigue al registro).
      const entregar = barra.getByRole('button', { name: 'Entregar', exact: true });
      await expect(entregar).toBeVisible({ timeout: 15_000 });
      await entregar.click();
      const entrega = page.getByRole('region', { name: 'Entrega de vía', exact: true });
      await expect(entrega.locator('#titulo-compuerta')).toBeFocused();
      await expect.poll(() => solapeConBarra(page)).toBe(0);
      const evidencia = entrega.getByLabel('Evidencia de la entrega');
      for (const foto of [[], fileURLToPath(fotosEntrega.antes)]) {
        await evidencia.setInputFiles(foto);
        for (const selector of ['#condiciones-compuerta', '.entrega-compuerta li', '.entrega-campo', '.entrega-campo input', '.entrega-etapa-accion button']) {
          const recortes = await entrega.locator(selector).evaluateAll((elementos) => elementos.flatMap((el) => {
            const caja = el.getBoundingClientRect();
            return caja.left < 0 || caja.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1 ? [el.textContent] : [];
          }));
          expect.soft(recortes, selector).toEqual([]);
        }
      }
      // Con teclado: al firmar desaparece el botón y el foco pasa al encabezado de la compuerta, no a <body>.
      // La foto se valida antes de habilitar la firma (puede tardar con la máquina cargada): `click` esperaba solo.
      await expect(entrega.getByRole('button', { name: 'Entregar trabajo' })).toBeEnabled({ timeout: 30_000 });
      await entrega.getByRole('button', { name: 'Entregar trabajo' }).press('Enter');
      await expect(entrega.getByRole('status').filter({ hasText: 'Acción confirmada por el servidor.' })).toBeVisible();
      await expect(entrega.getByRole('button', { name: 'Entregar trabajo' })).toHaveCount(0);
      await expect(entrega.locator('#titulo-compuerta')).toBeFocused();
      await expect(barra.getByRole('button', { name: 'Ver la entrega', exact: true })).toHaveAccessibleDescription('Le toca al operador', { timeout: 15_000 });
      await expect(page.locator('.fm-cadena [aria-current="step"]')).toHaveText(/Entregada/);
      if (caso.ancho === 390) await capturar(page, `entrega-${caso.nombre}`);

      // Todo pasó en la misma ruta de página.
      expect(new URL(page.url()).pathname).toBe(ruta);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(caso.ancho);
    } finally {
      await montaje.cerrar();
    }
  });
}

// PULIDO-PANTALLAS (TMP-166, feedback v7 punto 6): en la lista de bombeo, el punto del nivel del agua dice qué se mide,
// su unidad y lo que se espera, con la unidad dentro del campo. Las respuestas sí/no son un segmentado: al elegir, la
// marca queda dentro de su botón. Antes, dentro de la ficha, un anillo absoluto de ~1000 px se salía del grupo y dejaba
// una raya negra bajo «Cumple». En el escritorio en Túnel nada pasa de 44 px; en el teléfono, teclas de campo de 56.
for (const caso of [
  { ancho: 1280, tunel: true },
  { ancho: 1280, tunel: false },
  { ancho: 390, tunel: true },
] as const) {
  test(`a ${caso.ancho}${caso.tunel ? ' en Túnel' : ' en claro'}, el nivel del agua se entiende y elegir una respuesta no pinta fuera del grupo`, async ({ page }) => {
    const montaje = await montar(true);
    try {
      await page.setViewportSize({ width: caso.ancho, height: 900 });
      await page.goto(`${montaje.origen}/inspeccion/${montaje.id}`);
      await elegirRol(page, 'Mantenedor');
      if (caso.tunel) await tunel(page);
      const inspeccion = page.getByRole('region', { name: 'Inspección', exact: true });
      const punto = inspeccion.getByRole('article');
      await expect(punto.getByRole('heading', { name: 'Nivel del agua en el pozo (cm)', exact: true })).toBeVisible();
      expect(bomba.control).toBe('Nivel del agua en el pozo (cm)');
      await expect(punto.locator('.criterio')).toHaveText(/^Se espera\s*entre 30 y 50 cm$/);
      const campo = punto.getByRole('textbox', { name: 'Medida en cm' });
      const unidad = punto.locator('.campo-medida-unidad');
      await expect(unidad).toHaveText('cm');
      const [cajaCampo, cajaUnidad] = [(await campo.boundingBox())!, (await unidad.boundingBox())!];
      expect(cajaUnidad.x).toBeGreaterThan(cajaCampo.x + cajaCampo.width / 2);
      expect(cajaUnidad.x + cajaUnidad.width).toBeLessThanOrEqual(cajaCampo.x + cajaCampo.width);
      await campo.fill('42');
      await expect(punto.getByText('Dentro del rango del plan.')).toBeVisible();
      if (caso.ancho > 720) {
        expect(cajaCampo.height).toBeLessThanOrEqual(44.5);
        expect(await alturaDe(punto.getByRole('button', { name: /^Guardar medida/ }))).toBeLessThanOrEqual(44.5);
      }

      await inspeccion.getByRole('button', { name: /^Siguiente punto/ }).click();
      await expect(punto.getByRole('heading', { name: bomba.valvula, exact: true })).toBeVisible();
      const grupo = punto.getByRole('group', { name: 'Respuesta al punto 2' });
      const respuestas = grupo.getByRole('button');
      await expect(respuestas).toHaveCount(3);
      const cumple = grupo.getByRole('button', { name: /^Cumple/ });
      await cumple.click();
      await expect(cumple).toHaveAttribute('aria-pressed', 'true');
      await expect(grupo.getByRole('button', { name: /^No cumple/ })).toHaveAttribute('aria-pressed', 'false');
      await expect(inspeccion.getByText('Guardado en este teléfono').or(inspeccion.getByText('Recibido en el servidor'))).toBeVisible();
      // Nada de lo que pinta el grupo se sale de su caja.
      const fuera = await grupo.evaluate((nodo) => {
        const g = nodo.getBoundingClientRect();
        return [...nodo.querySelectorAll('*')].map((hijo) => {
          const r = hijo.getBoundingClientRect();
          const visible = r.width > 1 && r.height > 1 && getComputedStyle(hijo).visibility !== 'hidden';
          const sale = r.top < g.top - 1 || r.bottom > g.bottom + 1 || r.left < g.left - 1 || r.right > g.right + 1;
          return visible && sale ? `${hijo.className} ${Math.round(r.height)} px` : null;
        }).filter(Boolean);
      });
      expect(fuera).toEqual([]);
      const cajas = await respuestas.evaluateAll((botones) => botones.map((boton) => {
        const r = boton.getBoundingClientRect();
        return { arriba: Math.round(r.top), alto: r.height };
      }));
      if (caso.ancho > 720) {
        // Segmentado en una fila; en Túnel, de 44 px como mucho.
        expect(new Set(cajas.map(({ arriba }) => arriba)).size).toBe(1);
        for (const { alto } of cajas) expect(alto).toBeLessThanOrEqual(caso.tunel ? 44.5 : 56);
      } else {
        expect(new Set(cajas.map(({ arriba }) => arriba)).size).toBe(3);
        for (const { alto } of cajas) expect(alto).toBeGreaterThanOrEqual(56);
      }
      // P2-1 de la revisión: en colores forzados, con el foco fuera del grupo, la elegida se sigue distinguiendo.
      await page.emulateMedia({ forcedColors: 'active' });
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const fondos = await respuestas.evaluateAll((botones) => botones.map((boton) => ({
        pulsado: boton.getAttribute('aria-pressed') === 'true',
        fondo: getComputedStyle(boton).backgroundColor,
      })));
      const elegida = fondos.find(({ pulsado }) => pulsado)!;
      for (const otra of fondos.filter(({ pulsado }) => !pulsado)) expect(otra.fondo).not.toBe(elegida.fondo);
      await page.emulateMedia({ forcedColors: 'none' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(caso.ancho);
    } finally {
      await montaje.cerrar();
    }
  });
}

test('/inspeccion/:id y /entrega/:id abren la ficha en su sección con el foco en su encabezado', async ({ page }) => {
  const montaje = await montar();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
    await elegirRol(page, 'Mantenedor');

    await page.goto(`${montaje.origen}/inspeccion/${montaje.id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Inspección del soporte de prueba' })).toBeAttached();
    await expect(page.getByRole('heading', { level: 2, name: 'Inspección', exact: true })).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`/inspeccion/${montaje.id}$`));
    expect(await solapeConBarra(page)).toBe(0);

    await page.goto(`${montaje.origen}/entrega/${montaje.id}`);
    await expect(page.getByRole('heading', { level: 2, name: 'Entrega de vía', exact: true })).toBeFocused();
    await expect(page.getByRole('region', { name: 'Cadena de custodia' })).toBeVisible();
    await expect(barraDe(page).getByRole('button', { name: 'Empezar inspección', exact: true })).toBeVisible();
  } finally {
    await montaje.cerrar();
  }
});

for (const modo of ['claro', 'tunel'] as const) {
  test(`la barra flotante nunca tapa el foco al tabular por la ficha (390, ${modo})`, async ({ page }) => {
    const montaje = await montar();
    try {
      await page.setViewportSize({ width: 390, height: 700 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Mantenedor');
      if (modo === 'tunel') await tunel(page);
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}`);
      await expect(barraDe(page)).toBeVisible();
      await expect(page.getByRole('heading', { level: 3, name: 'Soporte fijo' })).toBeVisible();
      await page.getByRole('heading', { level: 1 }).focus();
      const vistos = new Set<string>();
      for (let paso = 0; paso < 70; paso++) {
        await page.keyboard.press('Tab');
        const nombre = await page.evaluate(() => {
          const foco = document.activeElement as HTMLElement | null;
          return foco ? `${foco.tagName}#${foco.id}.${foco.className}:${foco.textContent?.slice(0, 30)}` : '';
        });
        vistos.add(nombre);
        expect(await solapeConBarra(page), `foco tapado por la barra en ${nombre}`).toBe(0);
        if (await page.evaluate(() => document.activeElement?.closest('footer, .navegacion'))) break;
      }
      expect(vistos.size).toBeGreaterThan(10);
    } finally {
      await montaje.cerrar();
    }
  });
}

test('sin red, la respuesta de la inspección y el comentario quedan en cola y se ven pendientes', async ({ page, context }) => {
  const montaje = await montar();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
    await elegirRol(page, 'Mantenedor');
    await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}`);
    const inspeccion = page.getByRole('region', { name: 'Inspección', exact: true });
    await expect(inspeccion.getByRole('heading', { level: 3, name: 'Soporte fijo' })).toBeVisible();

    await context.setOffline(true);
    await inspeccion.getByRole('button', { name: /^Cumple/ }).click();
    await expect(inspeccion.getByText('Guardado en este teléfono')).toBeVisible();
    await expect(inspeccion.getByRole('button', { name: /^Sin red · 1 en cola\./ })).toBeVisible();

    const actividad = page.getByRole('region', { name: 'Actividad', exact: true });
    const campo = actividad.getByRole('textbox', { name: 'Comentario como mantenedor' });
    await campo.fill('Soporte revisado sin señal en el túnel.');
    const comentar = actividad.getByRole('button', { name: 'Comentar' });
    await comentar.press('Enter');
    await expect(comentar).toBeFocused();
    await expect(actividad.locator('#tb-comentario-estado')).toHaveText('Sin red: comentario guardado en este dispositivo. Se enviará al volver la conexión.');
    await expect(actividad.getByText('En cola en este dispositivo, sin enviar')).toBeVisible();

    // Al volver la red, la cola compartida (respuesta y comentario) se vacía sin otra acción de la persona.
    await context.setOffline(false);
    await expect(actividad.getByText('En cola en este dispositivo, sin enviar')).toHaveCount(0, { timeout: 30_000 });
    await expect(actividad).toContainText('Soporte revisado sin señal en el túnel.');
    await expect(actividad.locator('#tb-comentario-estado')).toHaveText('Se sincronizaron cambios de la cola.');
  } finally {
    await montaje.cerrar();
  }
});

for (const caso of [
  { ancho: 768, tunel: false, texto: '100%' },
  { ancho: 390, tunel: false, texto: '200%' },
  { ancho: 320, tunel: true, texto: '200%' },
]) {
  test(`reflujo a ${caso.ancho}${caso.tunel ? ' en Túnel' : ''} con el texto al ${caso.texto}: sin desborde y la barra no tapa el foco`, async ({ page }) => {
    const montaje = await montar();
    try {
      await page.setViewportSize({ width: caso.ancho, height: 800 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Mantenedor');
      if (caso.tunel) await tunel(page);
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}`);
      await expect(page.getByRole('heading', { level: 3, name: 'Soporte fijo' })).toBeVisible();
      await page.evaluate((tamano) => { document.documentElement.style.fontSize = tamano; }, caso.texto);
      const barra = barraDe(page);
      const barraFlotante = await barra.evaluate((nodo) => nodo.getBoundingClientRect().height <= innerHeight * 0.15);
      if (!barraFlotante) await expect(barra).toHaveCSS('position', 'static');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(caso.ancho);
      const caja = (await barra.boundingBox())!;
      expect(caja.x).toBeGreaterThanOrEqual(0);
      expect(caja.x + caja.width).toBeLessThanOrEqual(caso.ancho);
      const mas = barra.getByRole('button', { name: 'Más acciones del trabajo' });
      await mas.press('Enter');
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      const menuCaja = (await menu.boundingBox())!;
      expect.soft(menuCaja.x).toBeGreaterThanOrEqual(0);
      expect.soft(menuCaja.x + menuCaja.width).toBeLessThanOrEqual(caso.ancho);
      expect.soft(await menu.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await page.keyboard.press('Escape');
      await expect(mas).toBeFocused();
      await mas.press('Enter');
      await page.getByRole('menuitem', { name: 'Ir a Actividad' }).press('Enter');
      await expect(page.getByRole('heading', { name: 'Actividad', exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('textbox', { name: 'Comentario como mantenedor' })).toBeFocused();
      await barra.getByRole('button').first().click();
      await expect(page.getByRole('heading', { level: 3, name: 'Soporte fijo' })).toBeFocused();
      await expect.poll(() => solapeConBarra(page)).toBe(0);
      for (let paso = 0; paso < 12; paso++) {
        await page.keyboard.press('Tab');
        expect(await solapeConBarra(page)).toBe(0);
      }
    } finally {
      await montaje.cerrar();
    }
  });
}

for (const modo of ['claro', 'tunel'] as const) {
  test(`a 1280 (${modo}) la ficha conserva el patrón Dex: columna principal y panel de propiedades`, async ({ page }) => {
    const montaje = await montar();
    try {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Mantenedor');
      if (modo === 'tunel') await tunel(page);
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}`);
      const propiedades = page.getByRole('complementary', { name: 'Propiedades' });
      await expect(propiedades).toBeVisible();
      const principal = (await page.locator('.tb-ficha-principal').boundingBox())!;
      const panel = (await propiedades.boundingBox())!;
      expect(panel.x).toBeGreaterThan(principal.x + principal.width);
      await expect(barraDe(page)).toHaveCSS('position', 'static');
      await expect(page.getByRole('region', { name: 'Inspección', exact: true }).getByRole('heading', { level: 3, name: 'Soporte fijo' })).toBeVisible();
      await capturar(page, `ficha-1280-${modo}`);
    } finally {
      await montaje.cerrar();
    }
  });
}

/**
 * Prueba de 9 puntos (3 × 3 sobre la parte del control dentro de la ventana) del control con foco: cuántos puntos son
 * suyos y cuántos caen en una capa flotante (pila de avisos, barra de acción, dock o pastilla «en curso»). WCAG 2.4.11 y 2.4.12.
 */
async function puntosDelFoco(page: Page) {
  return page.evaluate(async () => {
    const cuadro = () => new Promise((resolver) => requestAnimationFrame(resolver));
    await cuadro();
    await cuadro();
    const foco = document.activeElement;
    if (!(foco instanceof HTMLElement) || !foco.closest('.fm-ficha')) return null;
    // Un relayout tardío (lectura en vivo del tablero) puede mover el control justo después del desplazamiento del
    // foco: se espera hasta 20 cuadros a que entre en la ventana antes de juzgarlo. Si no entra, falla como «fuera».
    const dentro = () => {
      const { top, bottom, left, right } = foco.getBoundingClientRect();
      return bottom > 0 && top < innerHeight && right > 0 && left < innerWidth;
    };
    for (let intento = 0; intento < 20 && !dentro(); intento++) await cuadro();
    const caja = foco.getBoundingClientRect();
    const izquierda = Math.max(caja.left, 0) + 1;
    const derecha = Math.min(caja.right, innerWidth) - 1;
    const arriba = Math.max(caja.top, 0) + 1;
    const abajo = Math.min(caja.bottom, innerHeight) - 1;
    const nombre = (foco.getAttribute('aria-label') || foco.textContent || foco.tagName).trim().slice(0, 40);
    if (derecha <= izquierda || abajo <= arriba) return { nombre, propios: 0, tapados: 0, fuera: true };
    let propios = 0;
    let tapados = 0;
    for (const x of [izquierda, (izquierda + derecha) / 2, derecha]) {
      for (const y of [arriba, (arriba + abajo) / 2, abajo]) {
        const encima = document.elementFromPoint(x, y);
        if (encima && (encima === foco || foco.contains(encima))) propios++;
        else {
          const capa: Element | null | undefined = encima?.closest('.avisos-pila, .fm-barra, .navegacion, .en-curso');
          if (capa && !capa.contains(foco)) tapados++;
        }
      }
    }
    const centro = document.elementFromPoint((izquierda + derecha) / 2, (arriba + abajo) / 2);
    const encima = centro && !foco.contains(centro) ? `${centro.tagName}.${centro.className}` : '';
    return { nombre, propios, tapados, fuera: false, encima, caja: [Math.round(caja.top), Math.round(caja.bottom)] };
  });
}

for (const caso of [
  { ancho: 768, tunel: false, texto: '100%' },
  { ancho: 390, tunel: false, texto: '200%' },
  { ancho: 390, tunel: true, texto: '200%' },
  { ancho: 320, tunel: false, texto: '200%' },
  { ancho: 320, tunel: true, texto: '200%' },
]) {
  const modo = caso.tunel ? 'Túnel' : 'claro';
  test(`a ${caso.ancho} en ${modo} con el texto al ${caso.texto}, el aviso de conflicto no tapa ningún control enfocado`, async ({ page }) => {
    const montaje = await montar(true);
    try {
      await page.setViewportSize({ width: caso.ancho, height: 700 });
      let publicarCritico = false;
      let trabajoDelAviso: string | undefined;
      await page.route('**/api/v2/avisos?*', async (ruta) => {
        const respuesta = await ruta.fetch();
        const { avisos } = RespuestaAvisosSchema.parse(await respuesta.json());
        trabajoDelAviso = avisos.find(({ tipo, severidad }) =>
          tipo === 'conflicto-nuevo' && severidad === 'critica')?.intervencion.id;
        await ruta.fulfill({ response: respuesta, json: {
          avisos: publicarCritico ? avisos : avisos.filter(({ severidad }) => severidad !== 'critica'),
        } });
      });
      await page.goto(`${montaje.origen}/trabajos?desde=${nocheConConflicto}&hasta=2026-12-11&seccion=todos&vista=lista`);
      if (caso.tunel) await tunel(page);
      const filas = page.locator('a.tb-fila');
      await expect(filas).toHaveCount(2);
      await expect.poll(() => trabajoDelAviso).toBeTruthy();
      const trabajos = await filas.evaluateAll((enlaces) => enlaces.map((enlace) => enlace.getAttribute('href')!));
      const trabajo = trabajos.find((enlace) => enlace.split('?')[0] !== '/trabajo/' + trabajoDelAviso);
      expect(trabajo).toBeTruthy();
      // El aviso solo emerge si llega en una consulta posterior a la primera; se espera esa primera respuesta.
      const primeraConsulta = page.waitForResponse((respuesta) => respuesta.url().includes('/api/v2/avisos?'));
      await page.goto(`${montaje.origen}${trabajo}`);
      await primeraConsulta;
      await esperarBandeja(page);
      publicarCritico = true;
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      const pila = page.getByRole('region', { name: 'Avisos emergentes' });
      await expect(page.locator('[aria-live="assertive"]')).toContainText('Conflicto entre trabajos. Revisa la planificación.');
      // Se verifica la cesión con un aviso de la otra intervención, sobre la ficha que ya está abierta.
      await expect(pila.getByRole('link', { name: 'Ver aviso', exact: true })).toBeVisible();
      // Cambio del tamaño de letra SIN evento resize (ajuste de texto del sistema): el dock crece y empuja la pila.
      if (caso.texto !== '100%') await page.evaluate((tamano) => { document.documentElement.style.fontSize = tamano; }, caso.texto);
      await page.getByRole('heading', { level: 1 }).focus();

      const visitados = new Set<string>();
      for (let paso = 0; paso < 70; paso++) {
        await page.keyboard.press('Tab');
        const control = await puntosDelFoco(page);
        if (!control) continue;
        visitados.add(control.nombre);
        expect.soft(control.tapados, `«${control.nombre}» tapado por una capa flotante en ${control.tapados} de 9 puntos (propios: ${control.propios})`).toBe(0);
        expect.soft(control.propios, `«${control.nombre}» sin puntos propios visibles (${JSON.stringify(control)})`).toBeGreaterThan(0);
        if (control.nombre === 'Comentar' || control.nombre.startsWith('Guardar medida')) {
          await capturar(page, `aviso-foco-${caso.ancho}-${caso.tunel ? 'tunel' : 'claro'}-${caso.texto.replace('%', '')}-${control.nombre.split(' ')[0]!.toLowerCase()}`);
        }
      }
      expect([...visitados].some((nombre) => nombre.startsWith('Más acciones del trabajo'))).toBe(true);
      expect(visitados).toContain('Comentar');
      await expect(page.getByRole('button', { name: /^Avisos, [1-9]/ })).toBeVisible();
    } finally {
      await montaje.cerrar();
    }
  });
}

// P1-2 de la revisión de PULIDO-PANTALLAS (TMP-166): entre 721 y 960 px, la acción y «Más acciones del trabajo» miden
// 44 px en Túnel, con 44 × 44 de toque; el detalle queda a la vista en su propia línea y sigue en la descripción.
for (const ancho of [768, 960]) {
  test(`a ${ancho} en Túnel la barra flotante mide 44 px y conserva el detalle`, async ({ page }) => {
    const montaje = await montar();
    try {
      await page.setViewportSize({ width: ancho, height: 900 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos&vista=lista`);
      await elegirRol(page, 'Mantenedor');
      await tunel(page);
      await page.getByRole('list', { name: 'Trabajos de Todos' }).getByRole('link', { name: /^IOT-DEMO-07\b/ }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Inspección del soporte de prueba' })).toBeVisible();
      const barra = barraDe(page);
      const principal = barra.getByRole('button', { name: 'Empezar inspección', exact: true });
      const mas = barra.getByRole('button', { name: 'Más acciones del trabajo' });
      await expect(principal).toHaveAccessibleDescription('Falta 1 punto de la lista');
      for (const control of [principal, mas]) {
        const caja = (await control.boundingBox())!;
        expect(caja.height).toBeGreaterThanOrEqual(43.5);
        expect(caja.height).toBeLessThanOrEqual(44.5);
        expect(caja.width).toBeGreaterThanOrEqual(43.5);
      }
      await expect(barra.locator('.fm-barra-nota')).toBeVisible();
      await expect(barra.locator('.fm-barra-nota')).toHaveText('Falta 1 punto de la lista');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(ancho);
    } finally {
      await montaje.cerrar();
    }
  });
}
