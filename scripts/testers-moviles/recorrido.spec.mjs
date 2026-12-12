import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const trabajo = 'Comprobar la alarma de nivel';

test('tablero, ficha, Línea, avisos y búsqueda de Pilas', async ({ page, context, baseURL, locale }, info) => {
  await context.route('**/*', (ruta) =>
    new URL(ruta.request().url()).origin === baseURL ? ruta.continue() : ruta.abort());
  await context.routeWebSocket('**/*', (socket) => socket.close());

  const pantallas = [];
  const errores = [];
  page.on('pageerror', (error) => errores.push(error.message));

  async function capturar(nombre) {
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    const archivo = `${nombre}.png`;
    await page.screenshot({ path: info.outputPath(archivo), scale: 'css' });
    const medidas = await page.evaluate(() => ({
      idiomaNavegador: navigator.language,
      idiomaDocumento: document.documentElement.lang,
      anchoPantalla: document.documentElement.clientWidth,
      anchoDocumento: document.documentElement.scrollWidth,
    }));
    const pantalla = { archivo, ruta: page.url().slice(baseURL.length), ...medidas };
    pantallas.push(pantalla);
    if (medidas.anchoDocumento > medidas.anchoPantalla) {
      const desplazamiento = await page.evaluate(() => {
        const inicio = window.scrollX;
        window.scrollTo({ left: document.documentElement.scrollWidth, behavior: 'instant' });
        return { inicio, recorrido: window.scrollX - inicio };
      });
      pantalla.desplazamientoHorizontal = desplazamiento.recorrido;
      if (desplazamiento.recorrido > 0) {
        const archivoDesplazado = `${nombre}-desplazado.png`;
        await page.screenshot({ path: info.outputPath(archivoDesplazado), scale: 'css' });
        pantalla.archivoDesplazado = archivoDesplazado;
      }
      await page.evaluate((left) => window.scrollTo({ left, behavior: 'instant' }), desplazamiento.inicio);
    }
  }

  const noche = info.config.metadata.noche;
  const tablero = `/trabajos?seccion=noche&vista=tablero&noche=${noche}`;
  const boton = (nombre) => page.getByRole('button', { name: nombre });
  try {
    await test.step('Tablero con trabajos sintéticos', async () => {
      await page.goto(tablero);
      const tarjeta = page.getByRole('grid', { name: 'Trabajos por estado' })
        .getByRole('link', { name: new RegExp(trabajo, 'i') });
      await expect(tarjeta).toBeVisible();
      await capturar('01-tablero');
      await tarjeta.click();
    });

    await test.step('Ficha del trabajo', async () => {
      await expect(page).toHaveURL(/\/trabajo\/[^/?]+/);
      await expect(page.getByRole('heading', { name: trabajo, exact: true })).toBeVisible();
      await capturar('02-ficha');
    });

    await test.step('Línea en la misma noche', async () => {
      await page.goBack();
      await page.getByRole('radio', { name: 'Línea', exact: true }).check();
      await expect(page).toHaveURL(/vista=linea/);
      await expect(page.getByRole('region', { name: /^Línea unifilar de / })).toBeVisible();
      await capturar('03-linea');
    });

    await test.step('Avisos del supervisor', async () => {
      await boton(/^Avisos, [1-9]\d* sin leer/).click();
      await expect(page.getByRole('list', { name: 'Lista de avisos' }).getByRole('listitem').first()).toBeVisible();
      await capturar('04-avisos');
      await page.keyboard.press('Escape');
    });

    await test.step('Búsqueda y apertura de un resultado', async () => {
      await boton(/^Buscar$/).click();
      const paleta = page.getByRole('dialog', { name: /^Buscar en / });
      await paleta.getByRole('searchbox', { name: 'Texto de búsqueda' }).fill('válvula de retención');
      const resultado = paleta.getByRole('link', { name: /Revisar la válvula de retención/i }).first();
      await expect(resultado).toBeVisible();
      await capturar('05-busqueda');
      await resultado.click();
      await expect(page.getByRole('heading', { name: /Revisar la válvula de retención/i })).toBeVisible();
    });

    for (const pantalla of pantallas) {
      expect.soft(pantalla.idiomaNavegador, pantalla.archivo).toBe(locale);
      expect.soft(pantalla.anchoDocumento, pantalla.archivo).toBeLessThanOrEqual(pantalla.anchoPantalla);
    }
    expect(errores).toEqual([]);
  } finally {
    await writeFile(info.outputPath('pantallas.json'), JSON.stringify({ pantallas, errores }, null, 2) + '\n');
  }
});
