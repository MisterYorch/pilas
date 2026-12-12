import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { expect, test, type Page } from '@playwright/test';
import { elegirRol } from './fixtures/rol.js';
import { iniciarServidorVite } from './fixtures/servidor-vite.js';
import { entornoEntrega, fotosEntrega } from '../../api/test/entrega-fixture.js';

// OF-FICHA (TMP-121): cadena de entrega sobre rieles con la mascota, propiedades tipo Dex en una línea, recorrido
// anterior/siguiente que conserva el encuadre y «Subir evidencia» donde se pide, también sin red. Datos sintéticos.
const NOCHE = '2026-12-09';
// Rango explícito: con `noche=` la ficha pide la noche operativa en curso, que cambia a mediodía (lectura distinta).
const RANGO = `desde=${NOCHE}&hasta=2026-12-10`;
const capturas = process.env.CAPTURAS_OF_FICHA;

async function montar() {
  const entorno = entornoEntrega();
  const api = serve({ fetch: entorno.fetch, hostname: '127.0.0.1', port: 0 });
  // A: el trabajo de la fixture, con un hallazgo crítico abierto y su evidencia «después» pendiente.
  await entorno.iniciar(true);
  // B y C: dos trabajos más del mismo tramo para recorrer; C es de otra empresa (queda fuera del filtro por empresa).
  const otros = [
    { id: randomUUID(), numeroIot: 'IOT-DEMO-08', descripcion: 'Revisión del carril de prueba', empresa: 'Empresa Ficticia', hora: '04:40', fin: '04:55' },
    { id: randomUUID(), numeroIot: 'IOT-DEMO-09', descripcion: 'Limpieza del drenaje de prueba', empresa: 'Empresa Inventada', hora: '05:10', fin: '05:25' },
  ];
  for (const otro of otros) {
    await entorno.confirmar('supervisor', entorno.propuesta(0, { tipo: 'intervencion-planificada', datos: { plan: {
      ...entorno.plan, numeroIot: otro.numeroIot, descripcion: otro.descripcion, empresa: otro.empresa,
      inicio: { fecha: '2026-12-10', hora: otro.hora }, fin: { fecha: '2026-12-10', hora: otro.fin },
    } } }, otro.id));
  }
  if (!api.listening) await new Promise<void>((resolver) => api.once('listening', resolver));
  const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  const web = await iniciarServidorVite([{
    name: 'api-de-la-ficha',
    config: () => ({ server: { proxy: { '/api': { target: apiUrl, rewrite: (ruta) => ruta.replace(/^\/api/, '') } } } }),
  }]);
  return {
    entorno,
    id: entorno.id,
    otro: otros[0]!.id,
    origen: web.origen,
    async comentar(actor: string, texto: string) {
      const respuesta = await entorno.request('/v2/eventos', {
        method: 'POST', headers: { ...await entorno.cabeceras(actor), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: randomUUID(), dispositivoId: randomUUID(), versionBase: 2, capturadoEnDispositivo: new Date().toISOString(),
          tipo: 'comentario-agregado', payload: { intervencionId: entorno.id, texto },
        }),
      });
      if (!respuesta.ok) throw new Error(`Comentario sintético: ${respuesta.status} ${await respuesta.text()}`);
    },
    cerrar: async () => {
      await web.cerrar();
      if ('closeAllConnections' in api) api.closeAllConnections();
      await new Promise<void>((resolver) => api.close(() => resolver()));
      entorno.cerrar();
    },
  };
}

/** Estado del trabajo tal como lo dice el panel de propiedades (A ya está en curso: tiene un hallazgo registrado). */
async function estadoDelPanel(page: Page) {
  return (await page.locator('.fm-propiedades [data-propiedad="estado"] .tb-chip-estado').textContent())?.trim();
}

async function tunel(page: Page) {
  await page.getByRole('button', { name: 'Modo túnel' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
}

async function capturar(page: Page, nombre: string) {
  if (!capturas) return;
  await page.screenshot({ path: `${capturas}/${nombre}.png`, fullPage: true });
}

/** Geometría de los rieles: centro de la mascota frente al de la estación actual y solapes con los rótulos. */
async function medirRieles(page: Page) {
  return page.locator('.fm-cadena').evaluate((cadena) => {
    const caja = (el: Element) => el.getBoundingClientRect();
    const cruza = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5
      && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const tren = caja(cadena.querySelector('.pilas-rieles__tren .pilas-animada')!);
    const actual = cadena.querySelector('li[aria-current="step"]')!;
    const estacion = caja(actual.querySelector('.pilas-rieles__estacion')!);
    const rotulos = [...cadena.querySelectorAll('.pilas-rieles__texto')].map(caja);
    const solapesTren = rotulos.filter((rotulo) => cruza(rotulo, tren)).length;
    let solapesRotulos = 0;
    rotulos.forEach((a, i) => rotulos.slice(i + 1).forEach((b) => { if (cruza(a, b)) solapesRotulos++; }));
    const vertical = getComputedStyle(cadena.querySelector('.pilas-rieles__pasos')!).gridTemplateColumns.split(' ').length === 1;
    return {
      paso: actual.textContent,
      vertical,
      desvio: vertical
        ? Math.abs((tren.top + tren.bottom) / 2 - (estacion.top + estacion.bottom) / 2)
        : Math.abs((tren.left + tren.right) / 2 - (estacion.left + estacion.right) / 2),
      solapesTren,
      solapesRotulos,
      mascota: cadena.querySelector('.pilas-animada')!.getAttribute('data-estado'),
      // La vía puede ocupar el relleno de la tarjeta, nunca salirse de ella.
      fuera: (() => {
        const tarjeta = caja(cadena.closest('.tb-ficha-seccion')!);
        const via = caja(cadena.querySelector('.pilas-rieles')!);
        return via.left < tarjeta.left - 0.5 || via.right > tarjeta.right + 0.5;
      })(),
    };
  });
}

test.describe('cadena de entrega sobre rieles', () => {
  test('la mascota va sobre el paso del estado, en alerta con el crítico abierto, y avanza en marcha cuando cambia', async ({ page }) => {
    const montaje = await montar();
    try {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Mantenedor');
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
      const cadena = page.locator('.fm-cadena');
      await expect(cadena.getByRole('list', { name: 'Cadena de entrega' })).toBeVisible();
      await expect(page.locator('.tb-cadena-pista')).toHaveCount(0);
      const critico = await medirRieles(page);
      expect(critico).toMatchObject({ mascota: 'alerta', solapesTren: 0, solapesRotulos: 0, fuera: false, vertical: false });
      expect(critico.paso).toBe(await estadoDelPanel(page));
      expect(critico.desvio).toBeLessThanOrEqual(2);
      await expect(cadena.getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.')).toBeVisible();
      await capturar(page, 'rieles-1280-alerta');

      // Otro trabajo, sin hallazgos: en reposo antes de empezar; al iniciarse (registro en vivo) rueda en marcha.
      await page.goto(`${montaje.origen}/trabajo/${montaje.otro}?${RANGO}&seccion=todos`);
      await expect.poll(async () => (await medirRieles(page)).mascota).toBe('reposo');
      await montaje.entorno.confirmar('mantenedor', montaje.entorno.propuesta(1, { tipo: 'intervencion-iniciada', datos: {} }, montaje.otro));
      await expect(cadena.locator('li[aria-current="step"]')).toHaveText('En curso', { timeout: 20_000 });
      await expect.poll(async () => {
        const medida = await medirRieles(page);
        return medida.mascota === 'marcha' && medida.desvio <= 2 && medida.solapesTren === 0;
      }, { timeout: 5_000 }).toBe(true);
      // El tren rueda con el token del tren (≤ 400 ms) y la marcha deja humo y chispas en la capa propia.
      const duracion = await cadena.locator('.pilas-rieles__tren').evaluate((el) => getComputedStyle(el).transitionDuration);
      expect(duracion.split(',').every((valor) => parseFloat(valor) > 0 && parseFloat(valor) <= 0.4)).toBe(true);
      await expect(cadena.locator('.pa-humo')).toHaveCount(1);
      await capturar(page, 'rieles-1280-marcha');
    } finally {
      await montaje.cerrar();
    }
  });

  // OF-FICHA r2 (P1-1): sin /v2/tablero la ficha se lee por el adaptador (noche + registro); el crítico del registro
  // también pone el tren en alerta con su motivo, igual que la compuerta.
  test('leída por el respaldo, un hallazgo crítico del registro pone el tren en alerta con su motivo', async ({ page }) => {
    const montaje = await montar();
    try {
      await page.route('**/api/v2/tablero**', (ruta) => ruta.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Supervisor');
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
      const cadena = page.locator('.fm-cadena');
      await expect(cadena.getByRole('list', { name: 'Cadena de entrega' })).toBeVisible();
      // La compuerta lo dice desde la entrega; la cadena, desde el tablero leído por el adaptador.
      await expect(page.getByRole('region', { name: 'Entrega de vía', exact: true })
        .getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.').first()).toBeVisible();
      await expect.poll(async () => (await medirRieles(page)).mascota).toBe('alerta');
      await expect(cadena.getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Ver hallazgo crítico n.º 1' }).first()).toBeVisible();
      await page.locator('.entrega-compuerta').scrollIntoViewIfNeeded();
      await capturar(page, 'compuerta-1280-formula-unica');
    } finally {
      await montaje.cerrar();
    }
  });

  for (const caso of [
    { ancho: 390, tunel: false, texto: '100%' },
    { ancho: 390, tunel: true, texto: '200%' },
    { ancho: 320, tunel: false, texto: '200%' },
    { ancho: 320, tunel: true, texto: '200%' },
  ]) {
    test(`a ${caso.ancho} ${caso.tunel ? 'en Túnel' : 'en claro'} con el texto al ${caso.texto}, ningún rótulo queda tapado`, async ({ page }) => {
      const montaje = await montar();
      try {
        await page.setViewportSize({ width: caso.ancho, height: 800 });
        await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
        await elegirRol(page, 'Mantenedor');
        if (caso.tunel) await tunel(page);
        await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
        await expect(page.locator('.fm-cadena li[aria-current="step"]')).toHaveText((await estadoDelPanel(page))!);
        await page.evaluate((tamano) => { document.documentElement.style.fontSize = tamano; }, caso.texto);
        await page.locator('.fm-cadena').scrollIntoViewIfNeeded();
        const medida = await medirRieles(page);
        expect(medida).toMatchObject({ solapesTren: 0, solapesRotulos: 0, fuera: false });
        expect(medida.desvio).toBeLessThanOrEqual(2);
        // Los seis rótulos se leen enteros (ninguno escondido ni recortado).
        const rotulos = await page.locator('.fm-cadena .pilas-rieles__rotulo').evaluateAll((elementos) => elementos.map((el) => ({
          texto: el.textContent, visible: el.getBoundingClientRect().width > 0, recortado: el.scrollWidth > el.clientWidth + 1,
        })));
        expect(rotulos.map(({ texto }) => texto)).toEqual(['Planificada', 'En curso', 'Entregada', 'Recibida', 'Verificada', 'Aprobada']);
        expect(rotulos.every(({ visible, recortado }) => visible && !recortado)).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(caso.ancho);
        await capturar(page, `rieles-${caso.ancho}-${caso.tunel ? 'tunel' : 'claro'}-${caso.texto.replace('%', '')}`);
      } finally {
        await montaje.cerrar();
      }
    });
  }

  test('con movimiento reducido o con las animaciones en pausa, la cadena queda quieta', async ({ browser }) => {
    const montaje = await montar();
    const contexto = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
    const page = await contexto.newPage();
    try {
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
      const tren = page.locator('.fm-cadena .pilas-rieles__tren');
      await expect(tren).toBeVisible();
      const quieto = () => tren.evaluate((el) => ({
        transicion: getComputedStyle(el).transitionDuration.split(',').every((valor) => parseFloat(valor) === 0),
        animaciones: el.closest('.fm-cadena')!.getAnimations({ subtree: true }).length,
      }));
      expect(await quieto()).toEqual({ transicion: true, animaciones: 0 });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.evaluate(() => document.documentElement.setAttribute('data-animaciones-pausadas', ''));
      expect(await quieto()).toEqual({ transicion: true, animaciones: 0 });
    } finally {
      await contexto.close();
      await montaje.cerrar();
    }
  });
});

test.describe('propiedades tipo Dex', () => {
  for (const caso of [
    { ancho: 1280, tunel: false }, { ancho: 1280, tunel: true }, { ancho: 390, tunel: false }, { ancho: 390, tunel: true },
  ]) {
    test(`a ${caso.ancho} (${caso.tunel ? 'Túnel' : 'claro'}) cada valor ocupa una línea, con icono y en orden de importancia`, async ({ page }) => {
      const montaje = await montar();
      try {
        await page.setViewportSize({ width: caso.ancho, height: 900 });
        await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
        await elegirRol(page, 'Mantenedor');
        if (caso.tunel) await tunel(page);
        await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
        const panel = page.getByRole('complementary', { name: 'Propiedades' });
        await expect(panel).toBeVisible();
        if (caso.ancho === 1280) {
          const caja = (await panel.boundingBox())!;
          expect(caja.width).toBeGreaterThanOrEqual(320);
          const principal = (await page.locator('.tb-ficha-principal').boundingBox())!;
          expect(caja.x).toBeGreaterThan(principal.x + principal.width);
        }
        await expect(panel.locator('dt')).toHaveText([
          'Estado', 'Prioridad y riesgo', 'Empresa y cuadrilla', 'Ventana', 'Devolver la vía', 'Estimado', 'Zona y vía',
          'Sistema', 'Etiquetas', 'Fuente del plan', 'IOT u orden', 'Actualizado',
        ]);
        await expect(panel.getByText('Empresa Ficticia', { exact: true })).toBeVisible();
        const filas = await panel.locator('dl > div').evaluateAll((elementos) => elementos.map((fila) => {
          const icono = fila.querySelector('dt svg');
          const dd = fila.querySelector('dd')!;
          const dt = fila.querySelector('dt')!;
          // Las etiquetas pueden ir en varias pastillas, pero cada pastilla va en una sola línea.
          const piezas = dd.querySelectorAll('.tb-chip').length ? [...dd.querySelectorAll('.tb-chip')] : [dd];
          // Renglones del texto (sin iconos ni placas): un salto cuenta si baja más de medio renglón.
          const renglones = (pieza: Element) => {
            const alto = parseFloat(getComputedStyle(pieza).lineHeight) || parseFloat(getComputedStyle(pieza).fontSize) * 1.4;
            const tops: number[] = [];
            const recorrido = document.createTreeWalker(pieza, NodeFilter.SHOW_TEXT);
            for (let nodo = recorrido.nextNode(); nodo; nodo = recorrido.nextNode()) {
              if (!nodo.textContent?.trim() || nodo.parentElement?.closest('[aria-hidden="true"], .tb-placa')) continue;
              const rango = document.createRange();
              rango.selectNodeContents(nodo);
              for (const rect of rango.getClientRects()) if (rect.width > 0) tops.push(rect.top);
            }
            tops.sort((x, y) => x - y);
            let lineas = tops.length ? 1 : 0;
            let referencia = tops[0] ?? 0;
            for (const top of tops) if (top - referencia > alto / 2) { lineas++; referencia = top; }
            return lineas;
          };
          const alturas = piezas.map(renglones);
          return {
            rotulo: dt.textContent,
            icono: Boolean(icono),
            lineasValor: Math.max(...alturas),
            lineasRotulo: renglones(dt),
          };
        }));
        for (const fila of filas) {
          expect.soft(fila.icono, `${fila.rotulo} sin icono`).toBe(true);
          expect.soft(fila.lineasValor, `${fila.rotulo} partido en ${fila.lineasValor} líneas`).toBe(1);
          expect.soft(fila.lineasRotulo, `rótulo ${fila.rotulo} partido`).toBeLessThanOrEqual(1);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(caso.ancho);
        await capturar(page, `propiedades-${caso.ancho}-${caso.tunel ? 'tunel' : 'claro'}`);
      } finally {
        await montaje.cerrar();
      }
    });
  }
});

// OF-FICHA r2 (P2-3): en el panel de escritorio, rótulo y valor van en la misma fila cuando caben (columna de rótulo
// fija y valor en una línea); si un valor no cabe, pasa debajo entero. Con la fuente real de la demo sintética.
test.describe('propiedades en fila en escritorio', () => {
  const FUENTE_DEMO = 'Datos inventados · Plan de Pilas';
  for (const caso of [
    { ancho: 1280, tunel: false }, { ancho: 1280, tunel: true }, { ancho: 1024, tunel: false }, { ancho: 1024, tunel: true },
  ]) {
    test(`a ${caso.ancho} (${caso.tunel ? 'Túnel' : 'claro'}) rótulo y valor comparten fila cuando caben y nada se trunca`, async ({ page }) => {
      const montaje = await montar();
      try {
        await page.route('**/api/v2/tablero**', async (ruta) => {
          const respuesta = await ruta.fetch();
          const cuerpo = await respuesta.json();
          for (const trabajo of cuerpo.trabajos ?? []) trabajo.fuente = { plan: FUENTE_DEMO, pagina: null };
          await ruta.fulfill({ response: respuesta, json: cuerpo });
        });
        await page.setViewportSize({ width: caso.ancho, height: 900 });
        await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
        await elegirRol(page, 'Mantenedor');
        if (caso.tunel) await tunel(page);
        await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
        const panel = page.getByRole('complementary', { name: 'Propiedades' });
        await expect(panel.getByText(FUENTE_DEMO, { exact: true })).toBeVisible();
        const filas = await panel.locator('dl > div').evaluateAll((elementos) => elementos.map((fila) => {
          const dt = fila.querySelector('dt')!.getBoundingClientRect();
          const dd = fila.querySelector('dd')!;
          const caja = dd.getBoundingClientRect();
          // Renglones del valor: un salto cuenta si baja más de medio renglón.
          const alto = parseFloat(getComputedStyle(dd).lineHeight) || parseFloat(getComputedStyle(dd).fontSize) * 1.4;
          const tops: number[] = [];
          const recorrido = document.createTreeWalker(dd, NodeFilter.SHOW_TEXT);
          for (let nodo = recorrido.nextNode(); nodo; nodo = recorrido.nextNode()) {
            if (!nodo.textContent?.trim() || nodo.parentElement?.closest('[aria-hidden="true"], .tb-placa')) continue;
            const rango = document.createRange();
            rango.selectNodeContents(nodo);
            for (const rect of rango.getClientRects()) if (rect.width > 0) tops.push(rect.top);
          }
          tops.sort((x, y) => x - y);
          let lineas = tops.length ? 1 : 0;
          let referencia = tops[0] ?? 0;
          for (const top of tops) if (top - referencia > alto / 2) { lineas++; referencia = top; }
          const recortado = [dd, ...dd.querySelectorAll('*')].some((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible');
          return {
            clave: fila.getAttribute('data-propiedad'),
            misma: caja.top < dt.bottom - 1 && caja.left >= dt.right - 1,
            debajo: caja.top >= dt.bottom - 1,
            lineas,
            recortado,
            fuera: caja.right > fila.getBoundingClientRect().right + 0.5,
          };
        }));
        for (const fila of filas) {
          expect.soft(fila.misma || fila.debajo, `${fila.clave}: ni en fila ni debajo`).toBe(true);
          expect.soft(fila.recortado, `${fila.clave} truncado`).toBe(false);
          expect.soft(fila.fuera, `${fila.clave} se sale del panel`).toBe(false);
          if (fila.misma) expect.soft(fila.lineas, `${fila.clave} en fila pero partido`).toBe(1);
        }
        // Los valores cortos caben al lado de su rótulo: la fila es la regla, no la excepción.
        const enFila = filas.filter(({ misma }) => misma).map(({ clave }) => clave);
        // En Túnel (texto de 16 px) caben menos; el código IOT baja.
        const cortos = ['estado', 'devolver', 'estimado', 'actualizado'];
        expect(enFila).toEqual(expect.arrayContaining(caso.tunel ? cortos : [...cortos, 'referencia']));
        expect(filas.find(({ clave }) => clave === 'fuente')!.lineas).toBe(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(caso.ancho);
        await capturar(page, `propiedades-fila-${caso.ancho}-${caso.tunel ? 'tunel' : 'claro'}`);
      } finally {
        // El sondeo del tablero puede pasar por la ruta mientras se cierra el servidor (ECONNREFUSED en `ruta.fetch`).
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await montaje.cerrar();
      }
    });
  }
});

test('anterior y siguiente conservan la vista y el filtro de la lista de origen, y el foco en el control', async ({ page }) => {
  const montaje = await montar();
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    // TABLERO-INICIO (TMP-156): la lista de origen se pide explícita ahora que Trabajos abre en Tablero.
    const encuadre = `${RANGO}&seccion=todos&f.empresa=${encodeURIComponent('Empresa Ficticia')}&orden=hora&agrupar=ninguno&vista=lista`;
    await page.goto(`${montaje.origen}/trabajos?${encuadre}`);
    await elegirRol(page, 'Mantenedor');
    await expect(page.locator('a.tb-fila')).toHaveCount(2);
    await page.locator('a.tb-fila').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Inspección del soporte de prueba');
    const consulta = new URL(page.url()).search;
    const nav = page.getByRole('navigation', { name: 'Recorrer trabajos' });
    await expect(nav.getByText('1 de 2')).toBeVisible();

    await nav.getByRole('link', { name: /^Siguiente: IOT-DEMO-08/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Revisión del carril de prueba');
    await expect(nav.getByText('2 de 2')).toBeVisible();
    expect(new URL(page.url()).search).toBe(consulta);
    // El último no tiene siguiente: el foco queda en «Anterior», no se pierde en <main>.
    await expect(nav.getByRole('link', { name: /^Anterior: IOT-DEMO-07/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Inspección del soporte de prueba');
    await expect(nav.getByRole('link', { name: /^Siguiente: IOT-DEMO-08/ })).toBeFocused();
    expect(new URL(page.url()).search).toBe(consulta);

    // Atrás vuelve a la lista con el mismo encuadre, sin repasar las fichas recorridas.
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/trabajos\\?`));
    expect(new URL(page.url()).searchParams.get('f.empresa')).toBe('Empresa Ficticia');
    await expect(page.locator('a.tb-fila')).toHaveCount(2);
  } finally {
    await montaje.cerrar();
  }
});

test.describe('evidencia donde se pide', () => {
  test('«Subir evidencia» aparece donde la evidencia está pendiente y la sube con la foto desde la ficha', async ({ page }) => {
    const montaje = await montar();
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Mantenedor');
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
      const entrega = page.getByRole('region', { name: 'Entrega de vía', exact: true });
      const despues = entrega.getByRole('region', { name: 'Después' });
      await expect(despues.getByText('Evidencia pendiente')).toBeVisible();
      const subir = despues.getByRole('button', { name: 'Subir evidencia', exact: true });
      await expect(subir).toHaveAttribute('aria-expanded', 'false');
      // El nombre es el texto visible; el hallazgo al que pertenece llega como descripción.
      await expect(subir).toHaveAccessibleDescription('Hallazgo n.º 1');
      expect((await subir.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await subir.click();
      await expect(subir).toHaveAttribute('aria-expanded', 'true');
      await expect(entrega.getByLabel('Foto de la corrección')).toBeFocused();
      await entrega.getByLabel('Foto de la corrección').setInputFiles(fileURLToPath(fotosEntrega.despues));
      await entrega.getByLabel('Corrección realizada').fill('Se repuso el perno del soporte de prueba.');
      await capturar(page, 'evidencia-390-formulario');
      await entrega.getByRole('button', { name: 'Guardar corrección' }).click();
      await expect(entrega.getByText('Pendiente de cierre · Severidad crítica')).toBeVisible({ timeout: 20_000 });
      await expect(despues.locator('img')).toBeVisible();
      await expect(despues.getByRole('button', { name: /^Subir evidencia/ })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    } finally {
      await montaje.cerrar();
    }
  });

  test('sin red, la evidencia queda en la cola del teléfono y se sube sola al volver la conexión', async ({ page, context }) => {
    const montaje = await montar();
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Mantenedor');
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
      const entrega = page.getByRole('region', { name: 'Entrega de vía', exact: true });
      const despues = entrega.getByRole('region', { name: 'Después' });
      await expect(despues.getByText('Evidencia pendiente')).toBeVisible();

      await context.setOffline(true);
      await despues.getByRole('button', { name: 'Subir evidencia', exact: true }).click();
      await entrega.getByLabel('Foto de la corrección').setInputFiles(fileURLToPath(fotosEntrega.despues));
      await entrega.getByLabel('Corrección realizada').fill('Perno repuesto sin señal en el túnel.');
      await entrega.getByRole('button', { name: 'Guardar corrección' }).click();
      await expect(entrega.getByRole('status').filter({ hasText: 'Sin red: la evidencia quedó guardada en este teléfono. Se subirá al volver la conexión.' })).toBeVisible();
      await expect(despues.getByText('En cola en este teléfono, sin subir')).toBeVisible();
      await expect(despues.locator('img')).toBeVisible();
      await capturar(page, 'evidencia-390-sin-red');

      await context.setOffline(false);
      await expect(entrega.getByText('Pendiente de cierre · Severidad crítica')).toBeVisible({ timeout: 30_000 });
      await expect(despues.getByText('En cola en este teléfono, sin subir')).toHaveCount(0);
    } finally {
      await montaje.cerrar();
    }
  });

  // OF-FICHA r2 (P2-1): con el registro aún inaccesible al volver la red, reabrir la ficha muestra la foto en cola
  // (no vuelve a ofrecer «Subir evidencia»: un solo envío por hallazgo) y se confirma al volver el registro.
  test('al reabrir la ficha, la foto que sigue en la cola se ve en «Después» y no se ofrece otro envío', async ({ page, context }) => {
    const montaje = await montar();
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Mantenedor');
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
      const entrega = page.getByRole('region', { name: 'Entrega de vía', exact: true });
      const despues = entrega.getByRole('region', { name: 'Después' });
      await expect(despues.getByText('Evidencia pendiente')).toBeVisible();

      const bloquearRegistro = (ruta: import('@playwright/test').Route) => ruta.request().method() === 'POST' ? ruta.abort() : ruta.fallback();
      await page.route('**/api/v2/eventos**', bloquearRegistro);
      await context.setOffline(true);
      await despues.getByRole('button', { name: 'Subir evidencia', exact: true }).click();
      await entrega.getByLabel('Foto de la corrección').setInputFiles(fileURLToPath(fotosEntrega.despues));
      await entrega.getByLabel('Corrección realizada').fill('Perno repuesto; el registro aún no responde.');
      await entrega.getByRole('button', { name: 'Guardar corrección' }).click();
      await expect(despues.getByText('En cola en este teléfono, sin subir')).toBeVisible();
      await context.setOffline(false);

      await page.reload();
      await expect(entrega.getByRole('heading', { name: 'Hallazgo n.º 1' })).toBeVisible({ timeout: 20_000 });
      await expect(despues.getByText('En cola en este teléfono, sin subir')).toBeVisible();
      await expect(despues.locator('img')).toBeVisible();
      await expect(entrega.getByText('Perno repuesto; el registro aún no responde.')).toBeVisible();
      await expect(entrega.getByRole('button', { name: /^Subir (otra )?evidencia/ })).toHaveCount(0);
      await capturar(page, 'evidencia-390-cola-al-reabrir');

      await page.unroute('**/api/v2/eventos**', bloquearRegistro);
      await expect(entrega.getByText('Pendiente de cierre · Severidad crítica')).toBeVisible({ timeout: 30_000 });
      await expect(despues.getByText('En cola en este teléfono, sin subir')).toHaveCount(0);
      const enCola = await page.evaluate(() => new Promise<number>((resolver, rechazar) => {
        const peticion = indexedDB.open('ventana-segura');
        peticion.onerror = () => rechazar(peticion.error);
        peticion.onsuccess = () => {
          const todas = peticion.result.transaction('outbox').objectStore('outbox').getAll();
          todas.onsuccess = () => resolver(todas.result.filter((c: { propuesta: { tipo: string } }) => c.propuesta.tipo === 'hallazgo-corregido').length);
        };
      }));
      expect(enCola).toBe(0);
      // Un solo envío por hallazgo: el registro tiene una corrección.
      const correcciones = montaje.entorno.db.prepare("SELECT COUNT(*) AS n FROM eventos_v2 WHERE tipo = 'hallazgo-corregido'").get() as { n: number };
      expect(correcciones.n).toBe(1);
    } finally {
      await montaje.cerrar();
    }
  });

  // FICHA-ADJ r3 (P2-1 de REV-OF-FICHA-r2): la recarga ocurre con la red cortada (navigator.onLine=false y toda lectura
  // de la API abortada), no tras restaurarla. «Después» sale de la copia del teléfono del mismo alcance y de la cola.
  test('al reabrir sin red, «Después» muestra la foto en cola desde la copia del teléfono y no ofrece otro envío', async ({ page, context }) => {
    test.setTimeout(90_000);
    const montaje = await montar();
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Mantenedor');
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
      const entrega = page.getByRole('region', { name: 'Entrega de vía', exact: true });
      const despues = entrega.getByRole('region', { name: 'Después' });
      await expect(despues.getByText('Evidencia pendiente')).toBeVisible();
      await expect(page.getByRole('region', { name: 'Actividad', exact: true }).getByRole('textbox', { name: 'Comentario como mantenedor' })).toBeVisible();

      await context.setOffline(true);
      await despues.getByRole('button', { name: 'Subir evidencia', exact: true }).click();
      await entrega.getByLabel('Foto de la corrección').setInputFiles(fileURLToPath(fotosEntrega.despues));
      await entrega.getByLabel('Corrección realizada').fill('Perno repuesto en el túnel, sin red.');
      await entrega.getByRole('button', { name: 'Guardar corrección' }).click();
      await expect(despues.getByText('En cola en este teléfono, sin subir')).toBeVisible();

      // Recarga con la red cortada: el documento llega (como lo sirve el service worker), la API no. La API se corta
      // antes de devolver la red al navegador, para que ningún envío salga entre medias.
      await page.route('**/api/**', (ruta) => ruta.abort('internetdisconnected'));
      await context.setOffline(false);
      await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false }); });
      await page.reload();
      await expect(entrega.getByRole('heading', { name: 'Hallazgo n.º 1' })).toBeVisible({ timeout: 20_000 });
      await expect(despues.getByText('En cola en este teléfono, sin subir')).toBeVisible();
      await expect(despues.getByRole('img', { name: /^Foto en cola\./ })).toBeVisible();
      await expect(entrega.getByText('Perno repuesto en el túnel, sin red.')).toBeVisible();
      await expect(entrega.getByText(/^Copia guardada en este teléfono el \d/)).toBeVisible();
      await expect(entrega.getByRole('button', { name: /^Subir (otra )?evidencia/ })).toHaveCount(0);
      await capturar(page, 'evidencia-390-cola-recarga-sin-red');

      // Con la red de vuelta (otra pestaña; la sin red se cierra), la cola sube la corrección una sola vez.
      await page.close();
      const otra = await context.newPage();
      await otra.setViewportSize({ width: 390, height: 844 });
      await otra.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
      // El rol simulado vive en sessionStorage: cada pestaña lo elige.
      await elegirRol(otra, 'Mantenedor');
      const entregaOtra = otra.getByRole('region', { name: 'Entrega de vía', exact: true });
      await expect(entregaOtra.getByText('Pendiente de cierre · Severidad crítica')).toBeVisible({ timeout: 30_000 });
      await expect.poll(() => (montaje.entorno.db.prepare("SELECT COUNT(*) AS n FROM eventos_v2 WHERE tipo = 'hallazgo-corregido'").get() as { n: number }).n).toBe(1);
    } finally {
      await montaje.cerrar();
    }
  });

  // FICHA-ADJ r3 (P2-1, reemplazo): con una corrección confirmada y su reemplazo aún en la cola, «Después» muestra el
  // reemplazo y no abre otro formulario hasta que el registro lo confirme o lo rechace.
  test('con un reemplazo en cola, «Después» lo muestra y no ofrece otro envío hasta confirmarlo', async ({ page, context }) => {
    test.setTimeout(90_000);
    const montaje = await montar();
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Mantenedor');
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
      const entrega = page.getByRole('region', { name: 'Entrega de vía', exact: true });
      const despues = entrega.getByRole('region', { name: 'Después' });
      await despues.getByRole('button', { name: 'Subir evidencia', exact: true }).click();
      await entrega.getByLabel('Foto de la corrección').setInputFiles(fileURLToPath(fotosEntrega.despues));
      await entrega.getByLabel('Corrección realizada').fill('Primera corrección del soporte.');
      await entrega.getByRole('button', { name: 'Guardar corrección' }).click();
      await expect(entrega.getByText('Pendiente de cierre · Severidad crítica')).toBeVisible({ timeout: 20_000 });

      const bloquearRegistro = (ruta: import('@playwright/test').Route) => ruta.request().method() === 'POST' ? ruta.abort() : ruta.fallback();
      await page.route('**/api/v2/eventos**', bloquearRegistro);
      await context.setOffline(true);
      await entrega.getByRole('button', { name: 'Subir otra evidencia' }).click();
      await entrega.getByLabel('Foto de la corrección').setInputFiles(fileURLToPath(fotosEntrega.antes));
      await entrega.getByLabel('Corrección realizada').fill('Reemplazo de la foto del soporte.');
      await entrega.getByRole('button', { name: 'Guardar corrección' }).click();
      await expect(despues.getByText('En cola en este teléfono, sin subir')).toBeVisible();
      await expect(entrega.getByText('Reemplazo de la foto del soporte.')).toBeVisible();
      await expect(entrega.getByRole('button', { name: /^Subir (otra )?evidencia/ })).toHaveCount(0);

      await context.setOffline(false);
      await page.reload();
      await expect(entrega.getByRole('heading', { name: 'Hallazgo n.º 1' })).toBeVisible({ timeout: 20_000 });
      await expect(despues.getByText('En cola en este teléfono, sin subir')).toBeVisible();
      await expect(despues.getByRole('img', { name: 'Foto en cola. Reemplazo de la foto del soporte.' })).toBeVisible();
      await expect(entrega.getByRole('button', { name: /^Subir (otra )?evidencia/ })).toHaveCount(0);
      await capturar(page, 'evidencia-390-reemplazo-en-cola');

      await page.unroute('**/api/v2/eventos**', bloquearRegistro);
      await expect(despues.getByText('En cola en este teléfono, sin subir')).toHaveCount(0, { timeout: 30_000 });
      await expect(entrega.getByRole('button', { name: 'Subir otra evidencia' })).toBeVisible();
      await expect.poll(() => (montaje.entorno.db.prepare("SELECT COUNT(*) AS n FROM eventos_v2 WHERE tipo = 'hallazgo-corregido'").get() as { n: number }).n).toBe(2);
    } finally {
      await montaje.cerrar();
    }
  });

  // FICHA-ADJ r4 (P2-2 de REV-FICHA-ADJ-r3): con una corrección confirmada, la ficha abierta desde la copia del teléfono
  // con la API caída no puede bajar las fotos. Al volver el servidor, sin recargar, «Antes» y «Después» se ven; las
  // fotos ya cargadas no se vuelven a pedir. Dos cortes: el navegador sabe que no hay red (navigator.onLine=false y
  // vuelve con «online») o no lo sabe (onLine=true, como en la demo del dictamen, y vuelve con el sondeo).
  for (const corte of [{ sinRed: true, nombre: 'sin red' }, { sinRed: false, nombre: 'sin respuesta del servidor' }]) {
    test(`con la corrección confirmada, abrir ${corte.nombre} y recuperar sin recargar devuelve las fotos de «Antes» y «Después»`, async ({ page }) => {
      test.setTimeout(90_000);
      const montaje = await montar();
      try {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
        await elegirRol(page, 'Mantenedor');
        await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
        const entrega = page.getByRole('region', { name: 'Entrega de vía', exact: true });
        const antes = entrega.getByRole('region', { name: 'Antes' });
        const despues = entrega.getByRole('region', { name: 'Después' });
        await despues.getByRole('button', { name: 'Subir evidencia', exact: true }).click();
        await entrega.getByLabel('Foto de la corrección').setInputFiles(fileURLToPath(fotosEntrega.despues));
        await entrega.getByLabel('Corrección realizada').fill('Perno repuesto y confirmado.');
        await entrega.getByRole('button', { name: 'Guardar corrección' }).click();
        await expect(entrega.getByText('Pendiente de cierre · Severidad crítica')).toBeVisible({ timeout: 20_000 });
        await expect(antes.getByRole('img')).toBeVisible();
        await expect(despues.getByRole('img', { name: /Perno repuesto y confirmado\./ })).toBeVisible();

        // El acuse se pinta antes de que la lectura en vivo termine de guardar la corrección en el teléfono.
        await expect.poll(() => page.evaluate(async ({ id, modulo }) => {
          const { leerVistaLocal } = await import(modulo) as typeof import('../src/pantallas/entrega/cliente.js');
          const copia = await leerVistaLocal(id, 'mantenedor');
          return copia?.vista.proyeccion.hallazgos.some((hallazgo) =>
            hallazgo.correccion?.datos.descripcion === 'Perno repuesto y confirmado.');
        }, { id: montaje.id, modulo: '/src/pantallas/entrega/cliente.ts' }), { timeout: 20_000 }).toBe(true);

        // Corte: toda la API cae antes de recargar; la ficha y la entrega salen de la copia del teléfono.
        const cortar = (ruta: import('@playwright/test').Route) => ruta.abort('internetdisconnected');
        await page.route('**/api/**', cortar);
        if (corte.sinRed) {
          await page.addInitScript(() => {
            (window as unknown as { pruebaSinRed: boolean }).pruebaSinRed = true;
            Object.defineProperty(Navigator.prototype, 'onLine', {
              configurable: true, get: () => !(window as unknown as { pruebaSinRed: boolean }).pruebaSinRed,
            });
          });
        }
        await page.reload();
        await expect(entrega.getByRole('heading', { name: 'Hallazgo n.º 1' })).toBeVisible({ timeout: 20_000 });
        await expect(entrega.getByText(/^Copia guardada en este teléfono el \d/)).toBeVisible();
        await expect(entrega.getByText('Perno repuesto y confirmado.')).toBeVisible();
        await expect(antes.getByText('Evidencia no disponible')).toBeVisible();
        await expect(despues.getByText('Evidencia no disponible')).toBeVisible();

        // Vuelve el servidor sin recargar la página.
        const fotos: string[] = [];
        page.on('request', (peticion) => { if (/\/evidencias\/[a-f0-9]{64}$/.test(peticion.url())) fotos.push(peticion.url()); });
        await page.unroute('**/api/**', cortar);
        if (corte.sinRed) {
          await page.evaluate(() => {
            (window as unknown as { pruebaSinRed: boolean }).pruebaSinRed = false;
            window.dispatchEvent(new Event('online'));
          });
        }
        await expect(entrega.getByText(/^Copia guardada en este teléfono/)).toHaveCount(0, { timeout: 20_000 });
        await expect(antes.getByRole('img')).toBeVisible();
        await expect(despues.getByRole('img', { name: /Perno repuesto y confirmado\./ })).toBeVisible();
        await expect(entrega.getByText('Evidencia no disponible')).toHaveCount(0);
        expect(fotos).toHaveLength(2);
        await capturar(page, `evidencia-390-confirmadas-tras-${corte.sinRed ? 'red' : 'servidor'}`);

        // Las fotos ya cargadas se conservan: otra lectura en vivo no las vuelve a pedir ni cambia su fuente.
        const fuentes = await entrega.locator('.entrega-fotos img').evaluateAll((imagenes) => imagenes.map((imagen) => (imagen as HTMLImageElement).src));
        const lectura = page.waitForResponse((respuesta) => respuesta.url().includes('/api/entrega/') && respuesta.ok());
        await page.evaluate(() => window.dispatchEvent(new Event('online')));
        await lectura;
        await expect(entrega.getByText('Evidencia no disponible')).toHaveCount(0);
        expect(await entrega.locator('.entrega-fotos img').evaluateAll((imagenes) => imagenes.map((imagen) => (imagen as HTMLImageElement).src))).toEqual(fuentes);
        expect(fotos).toHaveLength(2);
      } finally {
        await montaje.cerrar();
      }
    });
  }

  test('un comentario que pide evidencia ofrece el mismo atajo', async ({ page }) => {
    const montaje = await montar();
    try {
      await montaje.comentar('supervisor', 'Suban evidencias de la corrección del soporte, por favor.');
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Mantenedor');
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
      const actividad = page.getByRole('region', { name: 'Actividad', exact: true });
      const atajo = actividad.getByRole('button', { name: 'Subir evidencia' });
      await expect(atajo).toHaveCount(1);
      // FICHA-ADJ r3 (P3-2 de REV-OF-FICHA-r2): objetivo táctil de 44 px también en claro.
      expect((await atajo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await atajo.click();
      const entrega = page.getByRole('region', { name: 'Entrega de vía', exact: true });
      await expect(entrega.getByLabel('Foto de la corrección')).toBeFocused();
      await expect(entrega.getByRole('region', { name: 'Después' }).getByRole('button', { name: 'Subir evidencia', exact: true })).toHaveAttribute('aria-expanded', 'true');
    } finally {
      await montaje.cerrar();
    }
  });

  // OF-FICHA r2 (P2-2): pedido sí; mención y negación no; el Operador no; y sin hallazgo con evidencia pendiente, nadie.
  test('el atajo solo acompaña a un pedido, a quien puede subir y mientras haya evidencia pendiente', async ({ page }) => {
    const montaje = await montar();
    try {
      const PEDIDO = 'Suban evidencias de la corrección del soporte, por favor.';
      const CONSULTA_HORARIO = '¿Me confirman cuándo pueden subir la foto?';
      const PEDIDO_CON_PLAZO = 'Al terminar el turno, subir la foto, por favor.';
      await montaje.comentar('supervisor', 'Dejé la foto del soporte y anoté la prueba de carga.');
      await montaje.comentar('supervisor', 'No hace falta subir la foto porque ya consta en el registro.');
      await montaje.comentar('supervisor', CONSULTA_HORARIO);
      await montaje.comentar('supervisor', PEDIDO_CON_PLAZO);
      await montaje.comentar('supervisor', PEDIDO);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
      await elegirRol(page, 'Operador');
      await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
      const actividad = page.getByRole('region', { name: 'Actividad', exact: true });
      await expect(actividad.getByText(PEDIDO)).toBeVisible();
      await expect(actividad.getByRole('button', { name: 'Subir evidencia' })).toHaveCount(0);

      await elegirRol(page, 'Mantenedor');
      const pedido = actividad.locator('li').filter({ hasText: PEDIDO });
      await expect(pedido.getByRole('button', { name: 'Subir evidencia', exact: true })).toHaveCount(1);
      const consulta = actividad.locator('li').filter({ hasText: CONSULTA_HORARIO });
      const pedidoConPlazo = actividad.locator('li').filter({ hasText: PEDIDO_CON_PLAZO });
      await expect(consulta).toBeVisible();
      await expect(consulta.getByRole('button', { name: 'Subir evidencia', exact: true })).toHaveCount(0);
      await expect(pedidoConPlazo.getByRole('button', { name: 'Subir evidencia', exact: true })).toHaveCount(1);
      await expect(actividad.getByRole('button', { name: 'Subir evidencia' })).toHaveCount(2);

      // Se sube la evidencia que faltaba: ya no hay destino y el atajo desaparece.
      const entrega = page.getByRole('region', { name: 'Entrega de vía', exact: true });
      await pedido.getByRole('button', { name: 'Subir evidencia', exact: true }).click();
      await expect(entrega.getByLabel('Foto de la corrección')).toBeFocused();
      await entrega.getByLabel('Foto de la corrección').setInputFiles(fileURLToPath(fotosEntrega.despues));
      await entrega.getByLabel('Corrección realizada').fill('Se repuso el perno del soporte de prueba.');
      await entrega.getByRole('button', { name: 'Guardar corrección' }).click();
      await expect(entrega.getByText('Pendiente de cierre · Severidad crítica')).toBeVisible({ timeout: 20_000 });
      await expect(actividad.getByText(PEDIDO)).toBeVisible();
      await expect(actividad.getByRole('button', { name: 'Subir evidencia' })).toHaveCount(0);
    } finally {
      await montaje.cerrar();
    }
  });
});

// OF-FICHA r2 (P2-4): el resumen da la consecuencia una vez, con la fórmula única; el botón se rotula por su destino.
test('con un crítico abierto, el resumen de la inspección da la consecuencia una sola vez (Túnel)', async ({ page }) => {
  const montaje = await montar();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${montaje.origen}/trabajos?${RANGO}&seccion=todos`);
    await elegirRol(page, 'Mantenedor');
    await tunel(page);
    await page.goto(`${montaje.origen}/trabajo/${montaje.id}?${RANGO}&seccion=todos`);
    const inspeccion = page.getByRole('region', { name: 'Inspección', exact: true });
    await inspeccion.getByRole('button', { name: /^Cumple/ }).click();
    await expect(inspeccion.getByText('Guardado en este teléfono').or(inspeccion.getByText('Recibido en el servidor'))).toBeVisible();
    await inspeccion.getByRole('button', { name: /^Terminar inspección/ }).click();
    const resumen = inspeccion.locator('.resumen');
    await expect(resumen.getByRole('heading', { name: 'Inspección guardada' })).toBeFocused();
    await expect(resumen.getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.', { exact: true })).toBeVisible();
    const texto = (await resumen.innerText()).toLowerCase();
    expect(texto.match(/impide verificar y aprobar/g)).toHaveLength(1);
    const boton = resumen.getByRole('button', { name: /^Ver entrega de vía/ });
    await expect(boton).toBeVisible();
    expect((await boton.innerText()).toLowerCase()).not.toMatch(/bloque|impide|avisa al pcc/);
    await capturar(page, 'resumen-critico-390-tunel');
  } finally {
    await montaje.cerrar();
  }
});
