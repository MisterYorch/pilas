import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const width = 1920;
const height = 1080;
const expectedSlides = 9;
const deck = new URL('../docs/producto/diapositivas/v2/', import.meta.url);
const output = fileURLToPath(new URL('Pilas-KeloL.pdf', deck));
const verificarCapturas = process.env.CAPTURAS_DIAPOS === '1';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width, height },
    offline: true,
  });
  await page.emulateMedia({ media: 'print' });
  await page.goto(new URL('index.html', deck).href, { waitUntil: 'load' });

  const { sizes, fontsLoaded, imagenes, respaldos } = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      sizes: [...document.querySelectorAll('.slide')].map((slide) => ({
        width: slide.offsetWidth,
        height: slide.offsetHeight,
      })),
      fontsLoaded: [...document.fonts].filter((face) => face.status === 'loaded').length,
      imagenes: [...document.querySelectorAll('img[data-captura]')].map((img) => ({
        ruta: img.src,
        cargada: img.naturalWidth > 0 && img.classList.contains('ready'),
        rotulada: /Datos (inventados|sintéticos)/.test(img.closest('.slide')?.querySelector('footer')?.textContent),
      })),
      respaldos: [...document.querySelectorAll('#respaldo a[href$=".png"]')].map((enlace) => enlace.href),
    };
  });

  if (sizes.length !== expectedSlides ||
      sizes.some((size) => size.width !== width || size.height !== height)) {
    throw new Error(`Se esperaban ${expectedSlides} láminas de ${width} × ${height} px.`);
  }
  if (fontsLoaded !== 2) {
    throw new Error('No se cargaron las dos fuentes locales de la presentación.');
  }
  if (verificarCapturas) {
    const { directorio, capturas } = JSON.parse(await readFile(new URL('capturas.json', deck), 'utf8'));
    const rutas = (enLamina) => capturas.filter(({ lamina }) => (lamina !== null) === enLamina)
      .map(({ archivo }) => new URL(directorio + archivo, deck).href).sort();
    assert.deepEqual(imagenes.map(({ ruta }) => ruta).sort(), rutas(true), 'Las imágenes de las láminas deben coincidir con el manifiesto.');
    assert.deepEqual(respaldos.sort(), rutas(false), 'Los enlaces de respaldo deben coincidir con el manifiesto.');
    for (const { ruta, cargada, rotulada } of imagenes) {
      if (!cargada || !rotulada) throw new Error(`Falta cargar o rotular la toma ${ruta}.`);
    }
    await Promise.all(respaldos.map((ruta) => access(new URL(ruta))));
  }

  await page.pdf({
    path: output,
    preferCSSPageSize: true,
    printBackground: true,
    tagged: true,
  });
  console.log(output);
} finally {
  await browser.close();
}
