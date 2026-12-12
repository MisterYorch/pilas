import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { entornoEntrega, fotosEntrega } from '../../api/test/entrega-fixture.js';
import { elegirRol } from './fixtures/rol.js';
import { iniciarServidorVite } from './fixtures/servidor-vite.js';

const rutaEvidencia = /\/api\/v2\/intervenciones\/[^/]+\/evidencias\//;
const capturas = process.env.CAPTURAS_OF_FICHA;

async function abrirFicha(page: Page, ancho: number, tunel: boolean, conHallazgo = false) {
  const entorno = entornoEntrega();
  const api = serve({ fetch: entorno.fetch, hostname: '127.0.0.1', port: 0 });
  let web: Awaited<ReturnType<typeof iniciarServidorVite>> | undefined;
  const cerrar = async () => {
    await web?.cerrar();
    if ('closeAllConnections' in api) api.closeAllConnections();
    await new Promise<void>((resolver) => api.close(() => resolver()));
    entorno.cerrar();
  };
  try {
    if (conHallazgo) await entorno.iniciar(true);
    else {
      await entorno.confirmar('supervisor', entorno.propuesta(0, {
        tipo: 'intervencion-planificada', datos: { plan: entorno.plan },
      }));
    }
    if (!api.listening) await new Promise<void>((resolver) => api.once('listening', resolver));
    const destino = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
    web = await iniciarServidorVite([{
      name: 'api-de-comentarios',
      config: () => ({ server: { proxy: { '/api': { target: destino, rewrite: (ruta) => ruta.slice(4) } } } }),
    }]);
    await page.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 900 });
    await page.goto(`${web.origen}/trabajo/${entorno.id}?desde=2026-12-09&hasta=2026-12-10&seccion=todos`);
    await elegirRol(page, 'Mantenedor');
    if (tunel) {
      await page.getByRole('button', { name: 'Modo túnel' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    }
    const actividad = page.getByRole('region', { name: 'Actividad', exact: true });
    await expect(actividad.getByText('Planificó la intervención.')).toBeVisible();
    await expect(actividad.getByRole('textbox', { name: 'Comentario como mantenedor' })).toBeVisible();
    return { actividad, cerrar };
  } catch (error) {
    await cerrar();
    throw error;
  }
}

test('la imagen de un comentario no cubre la evidencia pendiente del hallazgo', async ({ page }) => {
  const { actividad, cerrar } = await abrirFicha(page, 1280, false, true);
  try {
    const despues = page.getByRole('region', { name: 'Después', exact: true });
    await expect(despues.getByText('Evidencia pendiente')).toBeVisible();
    const subidas: string[] = [];
    page.on('request', (peticion) => {
      if (peticion.method() === 'PUT' && rutaEvidencia.test(peticion.url())) subidas.push(peticion.url());
    });
    const texto = 'Suban evidencias de la corrección del soporte, por favor.';
    await adjuntar(page, actividad.getByRole('button', { name: 'Adjuntar imagen' }), fileURLToPath(fotosEntrega.despues));
    await expect(actividad.getByRole('img', { name: 'Vista previa de la imagen adjunta' })).toBeVisible();
    await actividad.getByRole('textbox', { name: 'Comentario como mantenedor' }).fill(texto);
    await actividad.getByRole('button', { name: 'Comentar', exact: true }).click();
    await expect(actividad.getByText('Comentario enviado.')).toBeVisible();
    const comentario = actividad.getByRole('listitem').filter({ hasText: texto });
    await expect(comentario.getByRole('button', { name: /^Imagen adjunta · / })).toBeVisible();
    await expect(despues.getByText('Evidencia pendiente')).toBeVisible();
    await expect(despues.getByRole('img')).toHaveCount(0);
    expect(subidas).toHaveLength(1);

    const atajo = comentario.getByRole('button', { name: 'Subir evidencia', exact: true });
    await expect(atajo).toBeVisible();
    await atajo.press('Enter');
    await expect(page.getByLabel('Foto de la corrección')).toBeFocused();
    expect(subidas).toHaveLength(1);
  } finally {
    await cerrar();
  }
});

async function adjuntar(page: Page, boton: Locator, archivo: Parameters<Locator['setInputFiles']>[0], teclado = false) {
  const selector = page.waitForEvent('filechooser');
  if (teclado) await boton.press('Enter');
  else await boton.click();
  await (await selector).setFiles(archivo);
}

for (const { status, codigo, mensaje } of [
  { status: 413, codigo: 'LIMITE_EXCEDIDO', mensaje: 'El servidor rechazó el tamaño de la imagen. El comentario quedó en revisión en la cola.' },
  { status: 507, codigo: 'CUOTA_EVIDENCIAS', mensaje: 'El almacén de evidencias alcanzó su límite. El comentario y la imagen siguen en la cola de este dispositivo.' },
]) {
  test(`el compositor explica el rechazo ${status} del almacén de evidencias`, async ({ page }) => {
    const { actividad, cerrar } = await abrirFicha(page, 390, false);
    try {
      await page.route(rutaEvidencia, async (ruta) => {
        if (ruta.request().method() !== 'PUT') return ruta.fallback();
        await ruta.fulfill({
          status,
          json: { error: { codigo, mensaje: 'Rechazo sintético de la subida.' }, peticionId: 'adjunto-e2e' },
        });
      });
      const escrituras: string[] = [];
      page.on('request', (peticion) => {
        if (peticion.url().endsWith('/v2/eventos') && peticion.method() === 'POST') escrituras.push(peticion.url());
      });
      const texto = 'Foto sintética pendiente de la subida.';
      await adjuntar(page, actividad.getByRole('button', { name: 'Adjuntar imagen' }), fileURLToPath(fotosEntrega.antes));
      await expect(actividad.getByRole('img', { name: 'Vista previa de la imagen adjunta' })).toBeVisible();
      await actividad.getByRole('textbox', { name: 'Comentario como mantenedor' }).fill(texto);
      await actividad.getByRole('button', { name: 'Comentar', exact: true }).click();
      await expect(actividad.getByRole('status').filter({ hasText: mensaje })).toBeVisible();
      await expect(actividad.getByRole('listitem').filter({ hasText: texto }).getByRole('button', { name: /^Imagen adjunta · / })).toBeVisible();
      expect(escrituras).toHaveLength(0);
    } finally {
      await cerrar();
    }
  });
}

async function comprobarImagen(imagen: Locator) {
  await expect(imagen).toBeVisible();
  await expect(imagen).toHaveAttribute('loading', 'lazy');
  await imagen.scrollIntoViewIfNeeded();
  await expect.poll(() => imagen.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
}

for (const ancho of [390, 1280]) {
  test(`actividad a ${ancho}: vista previa, quitar, enviar y alternar la imagen con ratón y teclado`, async ({ page }) => {
    const { actividad, cerrar } = await abrirFicha(page, ancho, false);
    try {
      const url = page.url();
      const descargas: string[] = [];
      page.on('request', (solicitud) => {
        if (solicitud.method() === 'GET' && rutaEvidencia.test(solicitud.url())) descargas.push(solicitud.url());
      });
      const adjunto = actividad.getByRole('button', { name: 'Adjuntar imagen' });
      const vistaPrevia = actividad.getByRole('img', { name: 'Vista previa de la imagen adjunta' });
      await adjuntar(page, adjunto, { name: 'no-es-una-imagen.txt', mimeType: 'text/plain', buffer: Buffer.from('Sintético') });
      await expect(actividad.getByText(/Elige una imagen JPEG, PNG o WebP/)).toBeVisible();
      // FICHA-ADJ r3 (P1-1 y P3-4): sin corte de entrada a 2 MiB; un archivo que no se decodifica pide otra imagen.
      await adjuntar(page, adjunto, { name: 'ilegible.png', mimeType: 'image/png', buffer: Buffer.alloc(2 * 1024 * 1024 + 1) });
      await expect(actividad.getByText('No se pudo leer la imagen. Elige otra.')).toBeVisible();
      const archivo = fileURLToPath(fotosEntrega.antes);
      await adjuntar(page, adjunto, archivo);
      await expect(vistaPrevia).toBeVisible();
      await actividad.getByRole('button', { name: 'Quitar imagen' }).click();
      await expect(vistaPrevia).toHaveCount(0);
      await expect(adjunto).toBeFocused();
      await adjuntar(page, adjunto, archivo, true);

      const texto = 'Imagen del soporte sintético.';
      const comentario = actividad.getByRole('textbox', { name: 'Comentario como mantenedor' });
      await comentario.fill(texto);
      const confirmacion = page.waitForResponse((r) => r.url().endsWith('/v2/eventos') && r.status() === 201);
      await actividad.getByRole('button', { name: 'Comentar', exact: true }).click();
      await confirmacion;
      await expect(actividad.getByText(texto)).toBeVisible();
      const pastilla = actividad.getByRole('button', { name: /^Imagen adjunta · / });
      const imagen = actividad.getByRole('img', { name: /^Imagen adjunta por Mantenedor, \d\d:\d\d$/ });
      await expect(pastilla).toHaveAttribute('aria-expanded', 'false');
      expect((await pastilla.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(imagen).toHaveCount(0);
      expect(descargas).toHaveLength(0);
      const descarga = page.waitForResponse((r) => rutaEvidencia.test(r.url()) && r.request().method() === 'GET');
      await pastilla.click();
      expect((await descarga).status()).toBe(200);
      await comprobarImagen(imagen);
      await expect(pastilla).toHaveAttribute('aria-expanded', 'true');
      await pastilla.click();
      await expect(imagen).toHaveCount(0);
      await expect(pastilla).toBeFocused();
      await pastilla.press('Enter');
      await comprobarImagen(imagen);
      await pastilla.press('Space');
      await expect(pastilla).toHaveAttribute('aria-expanded', 'false');
      await expect(imagen).toHaveCount(0);
      await expect(pastilla).toBeFocused();
      await expect(page).toHaveURL(url);
      expect(await actividad.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(await actividad.evaluate((el) => el.clientWidth));
    } finally {
      await cerrar();
    }
  });

  test(`actividad a ${ancho} en Túnel: la imagen en cola se abre sin red y se confirma al volver`, async ({ page, context }) => {
    const { actividad, cerrar } = await abrirFicha(page, ancho, true);
    try {
      const formato = ancho === 390 ? 'png' : 'webp';
      const datos = await page.evaluate((tipo) => {
        const lienzo = document.createElement('canvas');
        const dibujo = lienzo.getContext('2d')!;
        dibujo.fillRect(20, 20, 100, 100);
        return lienzo.toDataURL(tipo).split(',')[1]!;
      }, `image/${formato}`);
      await context.setOffline(true);
      await adjuntar(page, actividad.getByRole('button', { name: 'Adjuntar imagen' }), {
        name: `soporte-sintetico.${formato}`, mimeType: `image/${formato}`, buffer: Buffer.from(datos, 'base64'),
      });
      const campo = actividad.getByRole('textbox', { name: 'Comentario como mantenedor' });
      const texto = 'Registro sintético, con la red cortada.';
      await campo.fill(texto);
      await campo.press('Control+Enter');
      const elemento = actividad.getByRole('listitem').filter({ hasText: texto });
      await expect(elemento.getByText(/En cola en este dispositivo/)).toBeVisible();
      const pastilla = elemento.getByRole('button', { name: /^Imagen adjunta · / });
      // Feedback v7 (PULIDO-PANTALLAS): 56 de campo en el teléfono; en el escritorio, Túnel mide 44 (P1-3 de la revisión:
      // con tolerancia de redondeo por los dos lados, para que una vuelta a 56 no pase).
      const altoPastilla = (await pastilla.boundingBox())!.height;
      if (ancho <= 720) expect(altoPastilla).toBeGreaterThanOrEqual(56);
      else {
        expect(altoPastilla).toBeGreaterThanOrEqual(43.5);
        expect(altoPastilla).toBeLessThanOrEqual(44.5);
      }
      const imagen = elemento.getByRole('img', { name: /^Imagen adjunta por Mantenedor/ });
      await pastilla.press('Space');
      await comprobarImagen(imagen);
      await pastilla.press('Enter');
      await expect(imagen).toHaveCount(0);

      const subida = page.waitForResponse((r) => rutaEvidencia.test(r.url()) && r.request().method() === 'PUT');
      const confirmacion = page.waitForResponse((r) => r.url().endsWith('/v2/eventos') && r.status() === 201);
      await context.setOffline(false);
      expect((await subida).status()).toBe(201);
      await confirmacion;
      await expect(elemento.getByText(/En cola en este dispositivo/)).toHaveCount(0);
      await pastilla.click();
      await comprobarImagen(imagen);
      await pastilla.click();
      await expect(pastilla).toHaveAttribute('aria-expanded', 'false');

      await elegirRol(page, 'Operador');
      await expect(actividad.getByRole('textbox', { name: 'Comentario como operador' })).toBeVisible();
      await expect(actividad.getByRole('button', { name: 'Adjuntar imagen' })).toHaveCount(0);
      await expect(pastilla).toBeVisible();
      await pastilla.click();
      await comprobarImagen(imagen);
    } finally {
      await context.setOffline(false);
      await cerrar();
    }
  });
}

/** Foto sintética de cámara de 12 MP (4000 × 3000) en JPEG de más de 2 MiB, dibujada en el navegador. */
async function fotoDeCamara(page: Page): Promise<Buffer> {
  const datos = await page.evaluate(async () => {
    const lienzo = document.createElement('canvas');
    lienzo.width = 4000;
    lienzo.height = 3000;
    const dibujo = lienzo.getContext('2d')!;
    const imagen = dibujo.createImageData(4000, 3000);
    let semilla = 7;
    for (let i = 0; i < imagen.data.length; i += 4) {
      semilla = (semilla * 1103515245 + 12345) & 0x7fffffff;
      const ruido = (semilla >> 16) & 63;
      const x = (i / 4) % 4000;
      imagen.data[i] = (x / 16 + ruido) & 255;
      imagen.data[i + 1] = (120 + ruido) & 255;
      imagen.data[i + 2] = (200 - ruido) & 255;
      imagen.data[i + 3] = 255;
    }
    dibujo.putImageData(imagen, 0, 0);
    const blob = await new Promise<Blob>((resolver) => lienzo.toBlob((b) => resolver(b!), 'image/jpeg', 0.95));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binario = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binario);
  });
  return Buffer.from(datos, 'base64');
}

// FICHA-ADJ r3 (P1-1 de REV-OF-ADJUNTOS-r2): una foto de cámara de 12 MP (2,5 a 6 MB) se adjunta. El compositor no la
// corta a la entrada (solo un techo de memoria de 25 MiB): la reduce a 1600 px y comprueba 2 MiB a la salida.
test('una foto de cámara de 12 MP de más de 2 MiB se adjunta reducida a 1600 px y como mucho 2 MiB', async ({ page }) => {
  const { actividad, cerrar } = await abrirFicha(page, 390, false);
  try {
    const foto = await fotoDeCamara(page);
    expect(foto.length).toBeGreaterThan(2 * 1024 * 1024);
    expect(foto.length).toBeLessThan(25 * 1024 * 1024);
    const adjunto = actividad.getByRole('button', { name: 'Adjuntar imagen' });
    await adjuntar(page, adjunto, { name: 'enorme.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(25 * 1024 * 1024 + 1) });
    await expect(actividad.getByText('La imagen pesa más de 25 MiB. Elige otra.')).toBeVisible();

    await adjuntar(page, adjunto, { name: 'camara-telefono.jpg', mimeType: 'image/jpeg', buffer: foto });
    await expect(actividad.getByRole('img', { name: 'Vista previa de la imagen adjunta' })).toBeVisible();
    await expect(actividad.getByText('Imagen adjunta; se envía con el comentario.')).toBeVisible();
    const subida = page.waitForResponse((r) => r.request().method() === 'PUT' && rutaEvidencia.test(r.url()));
    const texto = 'Foto sintética de la cámara del teléfono.';
    await actividad.getByRole('textbox', { name: 'Comentario como mantenedor' }).fill(texto);
    await actividad.getByRole('button', { name: 'Comentar', exact: true }).click();
    // El almacén acepta la subida (rechaza más de 2 MiB con 413) y la actividad da el tamaño guardado.
    expect((await subida).status()).toBe(201);
    await expect(actividad.getByText('Comentario enviado.')).toBeVisible();
    const comentario = actividad.getByRole('listitem').filter({ hasText: texto });
    const pastilla = comentario.getByRole('button', { name: /^Imagen adjunta · \d+ KB$/ });
    const kb = Number((await pastilla.innerText()).match(/(\d+) KB/)?.[1]);
    expect(kb).toBeGreaterThan(0);
    expect(kb).toBeLessThanOrEqual(2048);
    await pastilla.click();
    const imagen = comentario.getByRole('img', { name: /^Imagen adjunta por Mantenedor/ });
    await comprobarImagen(imagen);
    expect(await imagen.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight])).toEqual([1600, 1200]);
    if (capturas) await page.screenshot({ path: `${capturas}/actividad-390-foto-camara.png` });
  } finally {
    await cerrar();
  }
});

// FICHA-ADJ r3 (P1-2 de REV-OF-ADJUNTOS-r2): cada lectura de la actividad trae un objeto `alcance` nuevo; la imagen
// abierta no se vuelve a descargar, no cambia de `src` y no pasa a «Imagen no disponible».
test('con la imagen abierta, otro comentario no la vuelve a descargar ni le cambia la fuente', async ({ page }) => {
  const { actividad, cerrar } = await abrirFicha(page, 1280, false);
  try {
    await adjuntar(page, actividad.getByRole('button', { name: 'Adjuntar imagen' }), fileURLToPath(fotosEntrega.antes));
    const campo = actividad.getByRole('textbox', { name: 'Comentario como mantenedor' });
    await campo.fill('Primera imagen del soporte sintético.');
    const primera = page.waitForResponse((r) => r.url().endsWith('/v2/eventos') && r.status() === 201);
    await actividad.getByRole('button', { name: 'Comentar', exact: true }).click();
    await primera;
    const pastilla = actividad.getByRole('button', { name: /^Imagen adjunta · / });
    await pastilla.click();
    const imagen = actividad.getByRole('img', { name: /^Imagen adjunta por Mantenedor/ });
    await comprobarImagen(imagen);
    const src = await imagen.getAttribute('src');

    const descargas: string[] = [];
    page.on('request', (solicitud) => {
      if (solicitud.method() === 'GET' && rutaEvidencia.test(solicitud.url())) descargas.push(solicitud.url());
    });
    const relectura = page.waitForResponse((r) => r.url().includes('/actividad') && r.request().method() === 'GET');
    await campo.fill('Segundo comentario, solo texto.');
    await actividad.getByRole('button', { name: 'Comentar', exact: true }).click();
    await expect(actividad.getByText('Segundo comentario, solo texto.')).toBeVisible();
    await relectura;
    // Margen para la relectura por tiempo real (250 ms tras el evento) y la descarga que provocaba.
    await page.waitForTimeout(1000);
    expect(descargas).toHaveLength(0);
    await expect(imagen).toHaveAttribute('src', src!);
    await expect(imagen).toBeVisible();
    await expect(actividad.getByText(/Imagen no disponible/)).toHaveCount(0);
    if (capturas) await page.screenshot({ path: `${capturas}/actividad-1280-imagen-abierta-tras-comentar.png` });
  } finally {
    await cerrar();
  }
});
