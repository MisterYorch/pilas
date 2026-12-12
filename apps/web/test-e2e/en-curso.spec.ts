import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { expect, test, type Page } from '@playwright/test';
import { Hono } from 'hono';
import { entornoEntrega, fotosEntrega } from '../../api/test/entrega-fixture.js';
import { nocheActual, sumarDias } from '../../../packages/dominio/src/conflictos/tiempo.js';
import { elegirRol } from './fixtures/rol.js';

const titulo = 'Revisión de bomba sintética';
const referencia = 'IOT-SINT-1210-01';
const estacion = 'Estación de prueba';
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const barra = (page: Page) => page.getByRole('link', { name: /^En curso/ });

const pruebaActiva = test.extend<{ activa: { origen: string; entorno: ReturnType<typeof entornoEntrega>; version: number; noche: string } }>({
  // Playwright exige un patrón desestructurado aunque la fixture no dependa de otras.
  // eslint-disable-next-line no-empty-pattern
  activa: async ({}, use) => {
    const entorno = entornoEntrega();
    const web = new Hono()
      .all('/api/*', (c) => entorno.fetch(new Request(c.req.url.replace('/api/', '/'), c.req.raw)))
      .use('*', serveStatic({ root: dist }))
      .get('*', serveStatic({ path: `${dist}index.html` }));
    const servidor = serve({ fetch: web.fetch, hostname: '127.0.0.1', port: 0 });
    try {
      if (!servidor.listening) await once(servidor, 'listening');
      const origen = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
      const noche = nocheActual(new Date());
      entorno.db.prepare('UPDATE catalogos_v2 SET contenido = ?').run(JSON.stringify({
        zonas: [{ codigo: 'EST-SINT', nombre: estacion, tipo: 'estacion', ordenLineal: 1 }],
        actividades: [{ codigo: 'ACT-SINT', empresa: entorno.plan.empresa, sistema: entorno.plan.sistema, descripcion: 'Actividad sintética de En curso' }],
        checklist: [1, 2, 3].map((orden) => ({
          codigoActividad: 'ACT-SINT', orden, item: `Control sintético ${orden}`, tipoRespuesta: 'si_no', critico: false,
        })),
      }));
      const alta = await entorno.confirmar('supervisor', entorno.propuesta(0, {
        tipo: 'intervencion-planificada', datos: { plan: {
          ...entorno.plan, numeroIot: referencia, descripcion: titulo, codigoActividad: 'ACT-SINT', zona: 'EST-SINT',
          inicio: { fecha: noche, hora: '22:00' }, fin: { fecha: sumarDias(noche, 1), hora: '00:10' },
        } },
      }));
      const { version } = await entorno.confirmar('mantenedor', entorno.propuesta(alta.version, {
        tipo: 'intervencion-iniciada', datos: {},
      }));
      await use({ origen, entorno, version, noche });
    } finally {
      if ('closeAllConnections' in servidor) servidor.closeAllConnections();
      await new Promise<void>((resolver) => servidor.close(() => resolver()));
      entorno.cerrar();
    }
  },
});

pruebaActiva.describe('regresiones de En curso', () => {
  pruebaActiva.use({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });

  pruebaActiva('TMP-145: integra En curso en la cabecera y en el dock, y lo deja en el flujo si supera el 15 %', async ({ page, activa }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(activa.origen + '/cumplimiento');
    const cabecera = page.getByRole('banner');
    const acceso = barra(page);
    await expect(cabecera.getByRole('link', { name: `En curso · ${referencia}`, exact: true })).toBeVisible();
    await expect(page.locator('main')).toHaveCSS('padding-bottom', '24px');
    await expect(acceso).toHaveAttribute('href', `/trabajo/${activa.entorno.id}`);

    await page.setViewportSize({ width: 390, height: 844 });
    const dock = page.getByRole('navigation', { name: 'Principal' });
    await expect(dock.getByRole('link', { name: /^En curso.*Ver/ })).toBeVisible();
    await expect.poll(() => dock.evaluate((nodo) => nodo.getBoundingClientRect().height / innerHeight)).toBeLessThan(0.15);

    await page.setViewportSize({ width: 320, height: 640 });
    await page.getByRole('button', { name: 'Modo Túnel' }).click();
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await expect(dock.getByRole('link', { name: /^En curso/ })).toHaveCount(0);
    await expect(acceso).toBeVisible();
    await expect(dock.getByRole('link', { name: 'Cumplimiento' })).toBeVisible();
    await expect(dock.getByRole('link', { name: 'Cumplimiento' }).locator('.navegacion-icono')).toBeVisible();
    await expect(dock.getByRole('button', { name: 'Más' }).locator('.navegacion-icono')).toBeVisible();
    await expect.poll(() => dock.evaluate((nodo) => nodo.getBoundingClientRect().height)).toBeLessThan(96);
    await expect(acceso).toHaveAccessibleDescription(/Estación de prueba.*Inspección/);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(cabecera.getByRole('link', { name: `En curso · ${referencia}`, exact: true })).toBeVisible();
  });

  for (const tunel of [false, true]) {
    for (const ruta of ['/cumplimiento', '/avisos']) {
      pruebaActiva(`TMP-145: En curso conserva una fila de 1024 a 1600 px en ${tunel ? 'Túnel' : 'claro'} en ${ruta}`, async ({ page, activa, context }) => {
        await page.setViewportSize({ width: 1024, height: 800 });
        if (tunel) await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
        await page.goto(activa.origen + ruta);

        const cabecera = page.getByRole('banner');
        const acceso = cabecera.getByRole('link', { name: `En curso · ${referencia}`, exact: true });
        const auditar = cabecera.getByRole('link', { name: 'Qué revisar primero', exact: true });
        const sincronizacion = cabecera.getByRole('button', { name: /^Sincronización:/ });
        const rieles = acceso.locator('.pilas-rieles--compactos');
        await expect(acceso).toBeVisible();
        await expect(auditar).toBeVisible();
        await expect(rieles).toHaveAttribute('aria-hidden', 'true');
        const html = page.locator('html');
        if (tunel) await expect(html).toHaveAttribute('data-modo', 'tunel');
        else await expect(html).not.toHaveAttribute('data-modo', 'tunel');
        await page.evaluate(() => document.fonts.ready);

        for (const sinRed of [false, true]) {
          await pruebaActiva.step(sinRed ? 'Sin red' : 'Con red', async () => {
            await context.setOffline(sinRed);
            if (sinRed) {
              await expect(sincronizacion).toHaveAccessibleName(/Sin red/);
              await expect(acceso).toHaveAccessibleDescription(/Sin red/);
            } else {
              await expect(sincronizacion).not.toHaveAccessibleName(/Sin red/);
              await expect(acceso).not.toHaveAccessibleDescription(/Sin red/);
            }

            for (let ancho = 1024; ancho <= 1600; ancho += 16) {
              await page.setViewportSize({ width: ancho, height: 800 });
              await esperarDiseno(page);
              const escenario = `${ancho} px, ${sinRed ? 'sin red' : 'con red'}`;
              expect((await cabecera.boundingBox())!.height, escenario).toBeLessThanOrEqual(57);
              expect(await acceso.innerText(), escenario).toMatch(/^(En curso)?$/);
              expect(await rieles.isVisible(), escenario).toBe(true);
              const pastillaEntera = await acceso.evaluate((enlace) => [...enlace.children]
                .filter((hijo) => hijo.getClientRects().length > 0)
                .every((hijo) => hijo.getClientRects().length === 1 && hijo.scrollWidth <= hijo.clientWidth));
              expect(pastillaEntera, escenario).toBe(true);
              const lineas = await auditar.locator('.navegacion-texto').evaluate((texto) => {
                const rango = document.createRange();
                rango.selectNodeContents(texto);
                return rango.getClientRects().length;
              });
              expect(lineas, escenario).toBe(1);
            }
          });
        }
      });
    }
  }

  pruebaActiva('TMP-145: los rieles respetan la pausa de animaciones y el movimiento reducido', async ({ page, activa }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(activa.origen + '/avisos');
    const tren = barra(page).locator('.pilas-rieles__tren');
    const postura = tren.locator('.m-postura');
    await expect(tren).toHaveCSS('transition-duration', '0.36s, 0.36s');
    await expect(postura).toHaveCSS('animation-name', 'pilas-vaiven');
    await page.getByRole('button', { name: 'Supervisor' }).click();
    await page.getByRole('menuitem', { name: 'Pausar animaciones' }).click();
    await expect(tren).toHaveCSS('transition-duration', '0s');
    await expect(postura).toHaveCSS('animation-name', 'none');
    await page.getByRole('button', { name: 'Supervisor' }).click();
    await page.getByRole('menuitem', { name: 'Reanudar animaciones' }).click();
    await expect(tren).toHaveCSS('transition-duration', '0.36s, 0.36s');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(tren).toHaveCSS('transition-duration', '0s');
    await expect(postura).toHaveCSS('animation-name', 'none');
  });

  pruebaActiva('TMP-145: un crítico nuevo deja libres los controles de Inspección sin foco', async ({ page, activa }) => {
    const { entorno, noche, origen } = activa;
    const id = randomUUID();
    const alta = await entorno.confirmar('supervisor', entorno.propuesta(0, {
      tipo: 'intervencion-planificada', datos: { plan: {
        ...entorno.plan, numeroIot: 'IOT-SINT-ALERTA', codigoActividad: 'ACT-SINT', zona: 'EST-SINT',
        inicio: { fecha: sumarDias(noche, 1), hora: '00:30' }, fin: { fecha: sumarDias(noche, 1), hora: '01:00' },
      } },
    }, id));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${origen}/inspeccion/${entorno.id}`);
    await elegirRol(page, 'Mantenedor');
    const siguiente = page.getByRole('button', { name: /^Siguiente punto/ });
    await expect(siguiente).toBeVisible();
    const campana = page.getByRole('button', { name: /^Avisos,/ });
    await campana.evaluate((boton) => boton.focus({ preventScroll: true }));
    await entorno.confirmar('mantenedor', entorno.propuesta(alta.version, {
      tipo: 'hallazgo-registrado', datos: {
        hallazgoId: randomUUID(), clase: 'no_conformidad', severidad: 'crítica', descripcion: 'Hallazgo inventado.',
      },
    }, id));

    const pila = page.locator('.avisos-pila');
    await expect(pila.locator('article')).toBeAttached();
    // La geometría de la pila se conserva al ceder. Alinea el botón con ella sin darle foco.
    await siguiente.evaluate((elemento) => {
      const caja = elemento.getBoundingClientRect();
      const pila = document.querySelector('.avisos-pila')!.getBoundingClientRect();
      window.scrollBy({ top: caja.top + caja.height / 2 - pila.top - 24, behavior: 'instant' });
    });
    await expect(siguiente).not.toBeFocused();
    await expect.poll(() => siguiente.evaluate((elemento) => {
      const caja = elemento.getBoundingClientRect();
      const pila = document.querySelector('.avisos-pila')!.getBoundingClientRect();
      const x = caja.left + caja.width / 2;
      const y = caja.top + caja.height / 2;
      return {
        coincide: x > pila.left && x < pila.right && y > pila.top && y < pila.bottom,
        pulsable: elemento.contains(document.elementFromPoint(x, y)),
      };
    })).toEqual({ coincide: true, pulsable: true });
    await expect(pila).toHaveAttribute('data-protegida', 'true');
  });

  // FICHA-MOVIL (TMP-96): Inspección y Entrega viven dentro de la ficha y sus rutas abren la ficha en esa sección,
  // con el foco en su encabezado (h2). Ya no hay enlaces «Abrir la inspección» ni «Abrir la entrega».
  const destinos = [
    ['inspeccion', 'Inspección'],
    ['entrega', 'Entrega de vía'],
  ] as const;

  for (const [ruta, seccion] of destinos) {
    pruebaActiva(`cede el sitio a ${ruta} del mismo trabajo en Túnel`, async ({ page, activa }) => {
      await page.goto(activa.origen + '/avisos');
      await page.getByRole('button', { name: 'Modo Túnel' }).click();
      await elegirRol(page, 'Mantenedor');
      await expect(barra(page)).toBeVisible();
      await barra(page).click();
      await expect(page).toHaveURL(`${activa.origen}/trabajo/${activa.entorno.id}`);
      await expect(barra(page)).toHaveCount(0);
      await page.goto(`${activa.origen}/${ruta}/${activa.entorno.id}`);
      await expect(page.getByRole('heading', { name: seccion, level: 2, exact: true })).toBeFocused();
      await expect(barra(page)).toHaveCount(0);
    });
  }

  for (const [width, height] of [[320, 640], [390, 844]] as const) {
    for (const [ruta, seccion] of destinos) {
      pruebaActiva(`cede el sitio a ${ruta} de otro trabajo en Túnel a ${width} × ${height}`, async ({ page, activa }) => {
        await page.setViewportSize({ width, height });
        const { entorno, noche, origen } = activa;
        const id = randomUUID();
        const alta = await entorno.confirmar('supervisor', entorno.propuesta(0, {
          tipo: 'intervencion-planificada', datos: { plan: {
            ...entorno.plan, numeroIot: 'IOT-SINT-97-2', descripcion: 'Segunda inspección sintética',
            codigoActividad: 'ACT-SINT', zona: 'EST-SINT',
            inicio: { fecha: sumarDias(noche, 1), hora: '00:30' }, fin: { fecha: sumarDias(noche, 1), hora: '01:00' },
          } },
        }, id));
        await entorno.confirmar('mantenedor', entorno.propuesta(alta.version, { tipo: 'intervencion-iniciada', datos: {} }, id));

        await page.goto(`${origen}/trabajo/${id}`);
        await page.getByRole('button', { name: 'Modo Túnel' }).click();
        await elegirRol(page, 'Mantenedor');
        await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
        await expect(barra(page)).toHaveAttribute('href', `/trabajo/${entorno.id}`);
        await page.goto(`${origen}/${ruta}/${id}`);
        await expect(page.getByRole('heading', { name: seccion, level: 2, exact: true })).toBeFocused();
        await expect(barra(page)).toHaveCount(0);
      });
    }
  }

  pruebaActiva('la bandeja de avisos queda delante de En curso a 390 en Túnel', async ({ page, activa }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
    await page.goto(activa.origen + '/trabajos');
    const dock = page.getByRole('navigation', { name: 'Principal' });
    await expect(dock.getByRole('link', { name: /^En curso/ })).toBeVisible();
    const campana = page.getByRole('button', { name: /^Avisos,/ });
    await campana.press('Enter');
    const panel = page.getByRole('dialog', { name: 'Avisos' });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Cerrar' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(campana).toBeFocused();
  });

  pruebaActiva('anuncia solo un avance del mismo trabajo y guarda silencio al volver de la ficha', async ({ page, activa }) => {
    const selector = 'main + [aria-live="polite"][aria-atomic="true"]';
    await page.addInitScript((selector) => {
      const anuncios: string[] = [];
      Object.assign(window, { anunciosEnCurso: anuncios });
      new MutationObserver((cambios) => {
        for (const { target, addedNodes } of cambios) {
          const elemento = target instanceof Element ? target : target.parentElement;
          if (elemento?.matches(selector)) {
            if (elemento.textContent) anuncios.push(elemento.textContent);
          } else {
            for (const nodo of addedNodes) {
              if (!(nodo instanceof Element)) continue;
              const region = nodo.matches(selector) ? nodo : nodo.querySelector(selector);
              if (region?.textContent) anuncios.push(region.textContent);
            }
          }
        }
      }).observe(document, { subtree: true, childList: true, characterData: true });
    }, selector);
    await page.goto(activa.origen + '/avisos');
    const anuncio = page.locator(selector);
    await expect(barra(page)).toBeVisible();
    await barra(page).click();
    await expect(barra(page)).toHaveCount(0);
    await page.goBack();
    await expect(barra(page)).toBeVisible();

    await activa.entorno.confirmar('mantenedor', activa.entorno.propuesta(activa.version, {
      tipo: 'respuesta-checklist', datos: { orden: 1, valor: true },
    }));
    const esperado = `${titulo}. Inspección: faltan 2 puntos`;
    await expect(anuncio).toHaveText(esperado);
    await barra(page).click();
    await expect(barra(page)).toHaveCount(0);
    await expect(anuncio).toBeEmpty();
    await page.goBack();
    await expect(barra(page)).toBeVisible();
    await esperarDiseno(page);
    const anuncios = await page.evaluate(() => (window as Window & { anunciosEnCurso?: string[] }).anunciosEnCurso);
    expect(anuncios).toEqual([esperado]);
  });

  pruebaActiva('TMP-120: conserva el paso sin conexión en un máximo del 25 % del viewport', async ({ page, activa }) => {
    await page.goto(activa.origen + '/avisos');
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    const acceso = barra(page);
    await expect(page.locator('.en-curso-en-flujo').getByRole('link', { name: /^En curso/ })).toBeVisible();
    await page.context().setOffline(true);
    await expect(acceso).toHaveAccessibleName('En curso Sin red Ver');
    await expect(acceso).toHaveAccessibleDescription(/Inspección: faltan 3 puntos/);
    for (const tunel of [false, true]) {
      if (tunel) await page.getByRole('button', { name: 'Modo Túnel' }).click();
      await expect.poll(async () => (await acceso.boundingBox())!.height / 640).toBeLessThanOrEqual(0.25);
    }
  });

  pruebaActiva('muestra los pendientes del tablero sin pedir ni guardar una proyección de Inspección', async ({ page, activa }) => {
    const peticiones: string[] = [];
    page.on('request', (solicitud) => {
      const { pathname } = new URL(solicitud.url());
      if (pathname === `/api/v2/intervenciones/${activa.entorno.id}`) peticiones.push(pathname);
    });
    await page.goto(activa.origen + '/avisos');
    await expect(barra(page)).toHaveAccessibleDescription(/Inspección: faltan 3 puntos/);
    await activa.entorno.confirmar('mantenedor', activa.entorno.propuesta(activa.version, {
      tipo: 'respuesta-checklist', datos: { orden: 1, valor: true },
    }));
    await expect(barra(page)).toHaveAccessibleDescription(/Inspección: faltan 2 puntos/);
    expect(peticiones).toEqual([]);
    const copias = await page.evaluate(() => new Promise<number>((resolve, reject) => {
      const abrir = indexedDB.open('ventana-segura');
      abrir.onerror = () => reject(abrir.error);
      abrir.onsuccess = () => {
        const base = abrir.result;
        const leer = base.transaction('offline').objectStore('offline').getAllKeys();
        leer.onsuccess = () => {
          base.close();
          resolve(leer.result.filter((clave) => typeof clave === 'string' && clave.startsWith('inspeccion:')).length);
        };
        leer.onerror = () => { base.close(); reject(leer.error); };
      };
    }));
    expect(copias).toBe(0);
  });

  pruebaActiva('comparte el rango de Línea y lo conserva al abrir la ficha', async ({ page, activa }) => {
    const { noche, origen, entorno } = activa;
    const rango = new URLSearchParams({ desde: noche, hasta: sumarDias(noche, 1) }).toString();
    const primeraLectura = page.waitForRequest((solicitud) => new URL(solicitud.url()).pathname === '/api/v2/tablero');
    await page.goto(`${origen}/trabajos?vista=linea&${rango}`);
    expect(new URL((await primeraLectura).url()).searchParams.get('desde')).toBe(noche);
    await expect(barra(page)).toHaveAttribute('href', `/trabajo/${entorno.id}?${rango}`);
    await barra(page).click();
    await expect(page.getByRole('heading', { name: titulo })).toBeVisible();
    await expect(barra(page)).toHaveCount(0);
  });

  for (const width of [320, 390]) {
    pruebaActiva(`reserva el final de la lista a ${width} px`, async ({ page, activa }) => {
      await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
      const { entorno, noche } = activa;
      for (let indice = 0; indice < 12; indice += 1) {
        const minuto = (paso: number) => `21:${String(paso * 5).padStart(2, '0')}`;
        await entorno.confirmar('supervisor', entorno.propuesta(0, {
          tipo: 'intervencion-planificada', datos: { plan: {
            ...entorno.plan, numeroIot: `IOT-SINT-LISTA-${indice}`, descripcion: `Fila sintética ${indice}`,
            zona: 'EST-SINT', inicio: { fecha: noche, hora: minuto(indice) },
            fin: { fecha: noche, hora: indice === 11 ? '21:59' : minuto(indice + 1) },
          } },
        }, randomUUID()));
      }

      await page.goto(activa.origen + '/trabajos?seccion=todos&vista=lista');
      await expect(barra(page)).toBeVisible();
      const lista = page.locator('.tb-lista');
      await expect(lista).toBeVisible();
      const ultima = lista.locator('[aria-posinset="13"]');
      await expect.poll(async () => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const fila = await ultima.boundingBox();
        const acceso = await barra(page).boundingBox();
        return !!fila && !!acceso && fila.y >= 0 && fila.y + fila.height <= acceso.y;
      }).toBe(true);
      await expect.poll(() => page.getByRole('navigation', { name: 'Principal' }).evaluate((elemento) =>
        parseFloat(getComputedStyle(document.documentElement).scrollPaddingBlockEnd)
          >= innerHeight - elemento.getBoundingClientRect().top,
      )).toBe(true);
      await ultima.getByRole('link').first().focus();
      await expect(ultima.getByRole('link').first()).toBeInViewport();
    });
  }
});

for (const width of [390, 1280]) {
  pruebaActiva.describe(`barra En curso a ${width} px`, () => {
    pruebaActiva.use({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });

    pruebaActiva('acompaña al rol, cambia por SSE, sigue el orden de Tab y se oculta al abrir la ficha o terminar', async ({ page, browser, activa }) => {
      const { origen, entorno, version: versionInicial, noche } = activa;
      const segundoContexto = await browser.newContext();
      try {
        for (const ruta of ['/trabajos', '/cumplimiento', '/avisos']) {
          await page.goto(origen + ruta);
          await expect(barra(page)).toBeVisible();
          await expect(barra(page)).toHaveAccessibleDescription(new RegExp(titulo));
          await expect(barra(page)).toHaveAccessibleDescription(new RegExp(estacion));
          await expect(barra(page)).toHaveAttribute('href', `/trabajo/${entorno.id}`);
          expect((await barra(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
        const flujo = page.waitForResponse((respuesta) => new URL(respuesta.url()).pathname === '/api/v2/flujo'
          && respuesta.status() === 200);
        await page.reload();
        await flujo;
        await expect(barra(page)).toHaveAccessibleDescription(/Inspección: faltan 3 puntos/);

        const escritora = await segundoContexto.newPage();
        await escritora.goto(origen + '/trabajos');
        const headers = await entorno.cabeceras('mantenedor');
        const dispositivoId = randomUUID();
        const estado = await escritora.evaluate(async ({ headers, evento }) => {
          const respuesta = await fetch('/api/v2/eventos', {
            method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(evento),
          });
          return { codigo: respuesta.status, cuerpo: await respuesta.text() };
        }, { headers, evento: { ...entorno.propuesta(versionInicial, {
          tipo: 'respuesta-checklist', datos: { orden: 1, valor: true },
        }), dispositivoId } });
        expect(estado.codigo, estado.cuerpo).toBe(201);
        await expect(barra(page)).toHaveAccessibleDescription(/Inspección: faltan 2 puntos/);
        await expect(page).toHaveURL(origen + '/avisos');

        await page.context().setOffline(true);
        if (width === 390) await expect(barra(page)).toHaveAccessibleName(/Sin red/);
        else await expect(barra(page)).toHaveAccessibleDescription(/Sin red/);
        await expect(barra(page)).toHaveAccessibleDescription(/Inspección: faltan 2 puntos/);
        await page.context().setOffline(false);

        await page.getByRole('button', { name: 'Modo Túnel' }).click();
        expect((await barra(page).boundingBox())!.height).toBeGreaterThanOrEqual(56);
        await barra(page).focus();
        await expect(barra(page)).toBeFocused();
        await page.keyboard.press('Tab');
        const siguiente = width === 1280
          ? page.getByRole('button', { name: /^Avisos,/ })
          : page.getByRole('navigation', { name: 'Principal' }).getByRole('link').nth(1);
        await expect(siguiente).toBeFocused();

        await barra(page).click();
        await expect(page).toHaveURL(origen + `/trabajo/${entorno.id}`);
        await expect(page.getByRole('heading', { name: titulo })).toBeVisible();
        await expect(barra(page)).toHaveCount(0);

        for (const ruta of ['/sistema', '/marca']) {
          await page.goto(origen + ruta);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await expect(barra(page)).toHaveCount(0);
        }

        await page.goto(origen + '/avisos');
        await expect(barra(page)).toBeVisible();
        let version = versionInicial + 1;
        for (const orden of [2, 3]) {
          const respuesta = await entorno.confirmar('mantenedor', entorno.propuesta(version, {
            tipo: 'respuesta-checklist', datos: { orden, valor: true },
          }));
          version = respuesta.version;
        }
        const foto = await entorno.subir('mantenedor', fotosEntrega.antes);
        await entorno.confirmar('mantenedor', entorno.propuesta(version, {
          tipo: 'entrega-registrada', datos: { evidencias: [foto] },
        }));
        await expect(barra(page)).toHaveCount(0);
        await elegirRol(page, 'Operador');
        await expect(barra(page)).toHaveAccessibleDescription(/Entrega: falta recibir/);

        for (const numero of [2, 3]) {
          const id = randomUUID();
          const trabajo = await entorno.confirmar('supervisor', entorno.propuesta(0, {
            tipo: 'intervencion-planificada', datos: { plan: {
              ...entorno.plan, numeroIot: `IOT-SINT-97-${numero}`, descripcion: `Trabajo sintético ${numero}`,
              zona: 'EST-SINT', inicio: { fecha: noche, hora: '23:00' }, fin: { fecha: sumarDias(noche, 1), hora: '00:30' },
            } },
          }, id));
          await entorno.confirmar('mantenedor', entorno.propuesta(trabajo.version, {
            tipo: 'intervencion-iniciada', datos: {},
          }, id));
        }
        await expect(barra(page)).toHaveAccessibleDescription(/Hay 1 trabajo más/);
        await expect(barra(page)).toHaveAccessibleDescription(/Trabajo sintético [23]/);
      } finally {
        await segundoContexto.close();
      }
    });
  });
}

function esperarDiseno(page: Page) {
  return page.evaluate(() => new Promise<void>((resolver) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolver()));
  }));
}
