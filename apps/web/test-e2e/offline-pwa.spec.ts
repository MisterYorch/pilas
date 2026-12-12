import { rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fotosEntrega } from '../../api/test/entrega-fixture.js';
import { noche } from '../../../fixtures/sinteticos/guion-demo/libro.js';
import { MARCA } from '../src/marca/paleta.js';
import { periodoGuion, rutaFicha, servirGuion } from './fixtures/guion-escenario.js';
import { elegirRol } from './fixtures/rol.js';

// Chromium completo implementa Background Sync. El headless shell devuelve UnknownError.
test.use({ channel: 'chromium' });

const carpeta = process.env.CAPTURAS_OFFLINE;
const tablero = `/trabajos?vista=lista&${periodoGuion}`;
const linea = `/trabajos?vista=linea&${periodoGuion}`;
const botonAlDia = { name: 'Sincronización: Sincronizado', exact: true };
const horaTablero = /Sin conexión\. Copia guardada en este dispositivo a las \d{2}:\d{2}/;
const horaInspeccion = /^Copia del teléfono de las \d{2}:\d{2}$/;

async function esperarWorker(page: Page) {
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
}

async function captura(page: Page, nombre: string) {
  if (carpeta) await page.screenshot({ path: `${carpeta}/${nombre}.png`, animations: 'disabled' });
}

function blobsGuardados(page: Page) {
  return page.evaluate(() => new Promise<number>((resolve, reject) => {
    const solicitud = indexedDB.open('ventana-segura');
    solicitud.onerror = () => reject(solicitud.error);
    solicitud.onsuccess = () => {
      const db = solicitud.result;
      const cuenta = db.transaction('blobs').objectStore('blobs').count();
      cuenta.onerror = () => reject(cuenta.error);
      cuenta.onsuccess = () => resolve(cuenta.result);
      db.close();
    };
  }));
}

function entregaGuardada(page: Page, id: string) {
  return page.evaluate((trabajo) => new Promise<boolean>((resolve, reject) => {
    const solicitud = indexedDB.open('ventana-segura');
    solicitud.onerror = () => reject(solicitud.error);
    solicitud.onsuccess = () => {
      const db = solicitud.result;
      const copias = db.transaction('offline').objectStore('offline').getAll();
      copias.onerror = () => reject(copias.error);
      copias.onsuccess = () => resolve(copias.result.some((copia: { valor?: { vista?: { id: string } } }) =>
        copia.valor?.vista?.id === trabajo));
      db.close();
    };
  }), id);
}

test('Pilas cumple los criterios de instalación y precarga todo el shell', async ({ baseURL }, info) => {
  const perfil = info.outputPath('perfil');
  const context = await chromium.launchPersistentContext(perfil, { baseURL });
  try {
    const [page] = context.pages();
    await page.goto('/trabajos');
    await esperarWorker(page);
    await expect(page.getByRole('status').filter({ hasText: 'Hay una versión nueva' })).toHaveCount(0);
    const cdp = await context.newCDPSession(page);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    expect(installabilityErrors).toEqual([]);

    const manifest = await page.evaluate(async () => {
      const enlace = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!;
      return (await fetch(enlace.href)).json();
    });
    expect(manifest).toMatchObject({
      name: MARCA.descriptor, short_name: MARCA.nombre, lang: 'es-EC', display: 'standalone', start_url: '/trabajos',
      icons: expect.arrayContaining([expect.objectContaining({ purpose: 'maskable', sizes: '512x512' })]),
      shortcuts: [
        { name: 'Trabajos', url: '/trabajos' },
        { name: 'Nuevo trabajo', url: '/trabajo/nuevo' },
        { name: 'Línea', url: '/trabajos?vista=linea' },
      ],
    });
    const archivos = await page.evaluate(async () => {
      const cache = (await caches.keys()).find((nombre) => nombre.startsWith('workbox-precache'))!;
      return (await (await caches.open(cache)).keys()).map(({ url }) => new URL(url).pathname);
    });
    for (const patron of [/index\.html$/, /manifest\.webmanifest$/, /\.js$/, /\.css$/, /geist.*\.woff2$/,
      /\.svg$/, /pilas-icono-maskable-512\.png$/]) {
      expect(archivos.some((ruta) => patron.test(ruta)), String(patron)).toBe(true);
    }

    expect(archivos.some((ruta) => ruta.startsWith('/api/'))).toBe(false);
    expect(archivos.some((ruta) => /(?:newsreader|atkinson).*\.woff2$/.test(ruta))).toBe(false);
    if (carpeta) await writeFile(`${carpeta}/instalabilidad.json`,
      JSON.stringify({ installabilityErrors, manifest, precache: archivos.sort() }, null, 2));

    await page.getByRole('button', { name: 'Más', exact: true }).click();
    const sincronizacion = page.getByRole('dialog', { name: 'Más destinos' }).getByText('Sincronización', { exact: true });
    await expect(sincronizacion).toBeVisible();
    await sincronizacion.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText(/^Espacio usado: [\d,.]/)).toBeVisible();
    await captura(page, 'escritorio-almacenamiento');
  } finally {
    await context.close();
    await rm(perfil, { recursive: true, force: true });
  }
});

test('recarga sin red con el tablero, la ficha, Línea y la inspección ya descargados', async ({ page, context }) => {
  test.setTimeout(45_000);
  const escenario = await servirGuion('inspeccion');
  try {
    const { origen, id, ruta } = escenario;
    await context.addInitScript(() => Reflect.deleteProperty(window, 'SyncManager'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origen + tablero);
    await esperarWorker(page);
    await elegirRol(page, 'Mantenedor');

    const pantallas = [
      { ruta: tablero, contenido: page.getByRole('link', { name: /^IOT-DEMO-BOMBA\b/ }), nombre: 'tablero' },
      { ruta: rutaFicha(id), contenido: page.getByRole('heading', { level: 1, name: /bomba/i }), nombre: 'ficha' },
      { ruta: linea, contenido: page.getByRole('button', { name: /^IOT-DEMO-BOMBA/ }), nombre: 'linea' },
      { ruta, contenido: page.getByRole('textbox', { name: 'Medida en cm' }), nombre: 'inspeccion' },
    ];
    for (const pantalla of pantallas) {
      await page.goto(origen + pantalla.ruta);
      await expect(pantalla.contenido).toBeVisible();
      if (pantalla.nombre === 'ficha') {
        await expect(page.locator('.tb-actividad').or(page.getByText('Aún no hay eventos registrados para este trabajo.'))).toBeVisible();
        await expect(page.getByRole('region', { name: 'Entrega de vía', exact: true })).toBeVisible();
        await expect(page.getByRole('region', { name: 'Inspección', exact: true })).toBeVisible();
      }
    }
    await expect(page.getByRole('button', { name: /^Con red · al día/ })).toBeVisible();
    await page.getByRole('button', { name: 'Modo túnel' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    const colorTunel = await page.locator('html').evaluate((raiz) =>
      getComputedStyle(raiz).getPropertyValue('--color-fondo').trim());
    expect(colorTunel).not.toBe('');
    await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', colorTunel);
    await context.setOffline(true);

    for (const pantalla of pantallas) {
      const navegacion = await page.goto(origen + pantalla.ruta);
      expect(navegacion?.fromServiceWorker()).toBe(true);
      await page.reload();
      await expect(pantalla.contenido).toBeVisible();
      await expect(page.getByRole('button', { name: /^Sincronización: Sin red/ })).toBeVisible();
      const avisoCopia = pantalla.nombre === 'inspeccion'
        ? /^Copia del teléfono de las \d{2}:\d{2}$/
        : /Sin conexión.*\d{2}:\d{2}/;
      await expect(page.getByText(avisoCopia).first()).toBeVisible();
      await captura(page, `movil-${pantalla.nombre}-sin-red`);
    }

    await page.getByRole('textbox', { name: 'Medida en cm' }).fill('40');
    await page.getByRole('button', { name: 'Guardar medida' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Guardado en este teléfono' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sincronización: Sin red · 1 en cola' })).toBeVisible();
    await captura(page, 'movil-cola-sin-red');
    const respuestas = async () => (await escenario.eventos()).filter(({ tipo }) => tipo === 'respuesta-checklist');
    expect(await respuestas()).toHaveLength(0);
    await context.setOffline(false);
    // Al volver la red, una petición en curso puede agotar su espera antes del siguiente reintento.
    await expect.poll(respuestas, { timeout: 25_000 }).toHaveLength(1);
    await expect(page.getByRole('button', { name: 'Sincronización: Sincronizado' })).toBeVisible();
    expect(await respuestas()).toMatchObject([{ datos: { valor: 40 } }]);
    await captura(page, 'movil-sincronizado');
  } finally {
    await escenario.cerrar();
  }
});

for (const ancho of [390, 1280]) {
  test(`arranque en frío y hallazgo con foto sin red a ${ancho} px`, async () => {
    test.setTimeout(60_000);
    // Fija la noche de la API de prueba para ejercer la ruta /trabajos sin filtros en cualquier fecha.
    const anterior = process.env.PILAS_NOCHE_DEMO;
    process.env.PILAS_NOCHE_DEMO = noche;
    const escenario = await servirGuion('inspeccion').finally(() => {
      if (anterior === undefined) delete process.env.PILAS_NOCHE_DEMO;
      else process.env.PILAS_NOCHE_DEMO = anterior;
    });
    const { origen, id } = escenario;
    const ficha = origen + rutaFicha(id);
    const fichaSinRed = ancho === 390 ? ficha : `${origen}/trabajo/${id}`;
    const perfil = test.info().outputPath('perfil');
    const hallazgos = async () => (await escenario.eventos()).filter(({ tipo }) => tipo === 'hallazgo-registrado');
    const inspeccion = (page: Page) => page.getByRole('region', { name: 'Inspección', exact: true });
    let context: BrowserContext | undefined;

    async function abrirPerfil(sinRed: boolean) {
      context = await chromium.launchPersistentContext(perfil, { viewport: { width: ancho, height: 844 } });
      if (ancho === 390) await context.addInitScript(() => Reflect.deleteProperty(window, 'SyncManager'));
      await context.setOffline(sinRed);
      return context.pages()[0];
    }

    try {
      let page = await abrirPerfil(false);
      // TABLERO-INICIO (TMP-156): a 390 la prueba busca el enlace de la Lista; Trabajos ya abre en Tablero.
      await page.goto(origen + (ancho === 390 ? '/trabajos?vista=lista' : tablero));
      await esperarWorker(page);
      await elegirRol(page, 'Mantenedor');
      await expect(page.getByRole('link', { name: /IOT-DEMO-BOMBA/ }).first()).toBeVisible();
      await page.goto(ficha);
      await expect(inspeccion(page).getByRole('textbox', { name: 'Medida en cm' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Entrega de vía' })).toBeVisible();
      await expect(page.getByRole('button', botonAlDia)).toBeVisible();
      await captura(page, `frio-${ancho}-claro-ficha-con-red`);
      await page.getByRole('button', { name: 'Modo túnel' }).press('Enter');
      await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
      // La ficha ya se ve antes de que Entrega termine de guardar su copia.
      await expect.poll(() => entregaGuardada(page, id)).toBe(true);
      await context!.close();

      page = await abrirPerfil(true);
      expect((await page.goto(origen + '/trabajos'))?.fromServiceWorker()).toBe(true);
      await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
      await expect(page.getByRole('banner').getByRole('button', { name: /^(Mantenedor|Mant\.)/ })).toBeVisible();
      await expect(page.getByRole('link', { name: /IOT-DEMO-BOMBA/ }).first()).toBeVisible();
      await expect(page.locator('.tb-origen')).toHaveText(horaTablero);
      await expect(page.getByRole('status').filter({ hasText: horaTablero })).toBeAttached();
      const sincronizacion = page.getByRole('button', { name: /^Sincronización: Sin red/ });
      await expect(sincronizacion).toBeVisible();
      await sincronizacion.press('Enter');
      await expect(page.getByRole('dialog', { name: 'Sincronización' })).toHaveAccessibleDescription('Sin red · 0 en cola');
      await page.keyboard.press('Escape');
      await expect(sincronizacion).toBeFocused();
      await captura(page, `frio-${ancho}-tunel-trabajos`);

      expect((await page.goto(fichaSinRed))?.fromServiceWorker()).toBe(true);
      await expect(page.getByRole('heading', { name: /Prueba de la bomba sintética/, level: 1 })).toBeVisible();
      const entrega = page.getByRole('region', { name: 'Entrega de vía' });
      const riel = entrega.getByRole('list', { name: 'Cadena de entrega', exact: true });
      await expect(riel.locator('[aria-current="step"]')).toHaveText('Planificada');
      await expect(entrega.getByText(/^Copia guardada en este teléfono el \d/)).toBeVisible();
      await expect(entrega.getByRole('button', { name: 'Entregar trabajo' })).toBeDisabled();
      const campo = inspeccion(page);
      await expect(campo.getByText(horaInspeccion)).toBeVisible();
      await expect(campo.getByRole('status').filter({ hasText: /^Sin red\./ })).toBeAttached();
      await captura(page, `frio-${ancho}-tunel-ficha`);

      if (ancho === 1280) {
        await elegirRol(page, 'Operador');
        // El enlace directo abre Inspección aunque el tablero del rol actual no tenga la ficha.
        await page.goto(origen + `/inspeccion/${id}`);
        await expect(page.getByText('Sin lista de chequeo en este teléfono', { exact: true })).toBeVisible();
        await elegirRol(page, 'Mantenedor');
        await page.goto(fichaSinRed);
        await expect(campo.getByText(horaInspeccion)).toBeVisible();
      }

      await campo.getByRole('textbox', { name: 'Medida en cm' }).fill('20');
      await campo.getByRole('button', { name: 'Guardar medida' }).press('Enter');
      const panel = campo.getByRole('heading', { name: 'Hallazgo en este punto' });
      await expect(panel).toBeFocused();
      await campo.getByLabel('Nota (opcional)').fill('Hallazgo sintético guardado en frío.');
      await campo.locator('input[type="file"][capture="environment"]').setInputFiles(fileURLToPath(fotosEntrega.antes));
      await expect(campo.getByRole('figure')).toContainText(/SHA-256 [0-9a-f]{12}/);
      await campo.getByRole('button', { name: 'Guardar hallazgo' }).press('Enter');
      await expect(campo.getByRole('button', { name: /^Sin red · 2 en cola/ })).toBeVisible();
      expect(await hallazgos()).toHaveLength(0);
      await context!.close();

      page = await abrirPerfil(true);
      expect((await page.goto(fichaSinRed))?.fromServiceWorker()).toBe(true);
      await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
      await inspeccion(page).getByRole('button', { name: /^Sin red · 2 en cola/ }).press('Enter');
      const cola = page.getByRole('dialog', { name: 'Cola de este teléfono' });
      const foto = cola.getByRole('listitem').filter({ hasText: 'Hallazgo crítico · con foto' });
      await expect(foto).toContainText('En cola en este teléfono');
      expect(await blobsGuardados(page)).toBe(1);
      await captura(page, `frio-${ancho}-tunel-cola`);
      // En móvil, el indicador global consigue el acuse en un ciclo posterior al primer envío de Inspección.
      let primerEnvioFallo = false;
      if (ancho === 390) {
        await context!.route('**/api/v2/eventos', async (ruta) => {
          if (ruta.request().method() !== 'POST' || primerEnvioFallo) {
            await ruta.fallback();
            return;
          }
          primerEnvioFallo = true;
          await ruta.fulfill({ status: 503, json: { error: { codigo: 'NO_DISPONIBLE' } } });
        });
      }
      await context!.setOffline(false);
      await expect.poll(hallazgos, { timeout: 25_000 }).toHaveLength(1);
      if (ancho === 390) expect(primerEnvioFallo).toBe(true);
      await expect(foto).toContainText('Recibido en el servidor', { timeout: 10_000 });
      await expect(cola.getByText(/^Recibido en el servidor/)).toHaveCount(2);
      await expect(cola.getByText(/servidor no recibió el envío/)).toHaveCount(0);
      await expect(cola.getByRole('button', { name: 'Reintentar envío' })).toHaveCount(0);
      await captura(page, `frio-${ancho}-tunel-acuse`);
      await cola.getByRole('button', { name: 'Cerrar', exact: true }).press('Enter');
      await expect(page.getByRole('button', botonAlDia)).toBeVisible();
      expect(await hallazgos()).toMatchObject([{
        datos: { descripcion: 'Hallazgo sintético guardado en frío.', evidencias: [expect.stringMatching(/^[0-9a-f]{64}$/)] },
      }]);
      expect((await escenario.eventos()).filter(({ tipo }) => tipo === 'respuesta-checklist')).toHaveLength(1);
      expect(await blobsGuardados(page)).toBe(0);
      await captura(page, `frio-${ancho}-tunel-sincronizado`);
    } finally {
      await context?.close();
      await escenario.cerrar();
      await rm(perfil, { recursive: true, force: true });
    }
  });
}

test('un worker nuevo espera la confirmación y conserva la cola al recargar', async ({ page, context }) => {
  const escenario = await servirGuion('inspeccion');
  try {
    await page.goto(escenario.origen + escenario.ruta);
    await esperarWorker(page);
    await elegirRol(page, 'Mantenedor');
    const medida = page.getByRole('textbox', { name: 'Medida en cm' });
    await expect(medida).toBeVisible();
    await expect(page.getByRole('button', { name: /^Con red · al día/ })).toBeVisible();

    await context.setOffline(true);
    await medida.fill('40');
    await page.getByRole('button', { name: 'Guardar medida' }).click();
    await expect(page.getByRole('button', { name: 'Sincronización: Sin red · 1 en cola' })).toBeVisible();

    // Deja disponible el shell nuevo, con la API inaccesible para que la cola siga pendiente.
    await context.route('**/api/**', (ruta) => ruta.abort('internetdisconnected'));
    await context.setOffline(false);
    escenario.publicarVersion();
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await expect(page.getByText('Hay una versión nueva', { exact: true })).toBeVisible();
    await context.setOffline(true);

    const recargas: string[] = [];
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) recargas.push(frame.url()); });
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    const dialogo = page.getByRole('alertdialog', { name: '¿Actualizar Pilas?' });
    await expect(dialogo).toContainText('La cola de este dispositivo se conserva');
    await captura(page, 'actualizacion-con-cola');
    await dialogo.getByRole('button', { name: 'Seguir trabajando' }).click();
    await expect(dialogo).toBeHidden();
    expect(recargas).toEqual([]);
    await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).waiting))).toBe(true);
    await expect(medida).toBeVisible();

    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await Promise.all([
      page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
      dialogo.getByRole('button', { name: 'Actualizar y recargar' }).click(),
    ]);
    await expect(page.getByText(horaInspeccion)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sincronización: Sin red · 1 en cola' })).toBeVisible();
    await page.getByRole('button', { name: /^Sin red · 1 en cola.*Abrir la cola/ }).press('Enter');
    await expect(page.getByRole('dialog', { name: 'Cola de este teléfono' }).getByRole('listitem'))
      .toContainText('Medida 40');
  } finally {
    await escenario.cerrar();
  }
});

test.describe('Background Sync nativo', () => {
  test('registra Background Sync y el worker envía la cola sin una ventana de Pilas', async ({ page, context }) => {
    const escenario = await servirGuion('inspeccion');
    try {
      await page.goto(escenario.origen + escenario.ruta);
      await esperarWorker(page);
      await elegirRol(page, 'Mantenedor');
      await expect(page.getByRole('button', { name: /^Con red · al día/ })).toBeVisible();
      const cdp = await context.newCDPSession(page);
      let registrationId: string | undefined;
      cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
        registrationId = registrations.find(({ scopeURL }) => scopeURL === escenario.origen + '/')?.registrationId;
      });
      await cdp.send('ServiceWorker.enable');
      await expect.poll(() => registrationId).toBeDefined();

      await context.setOffline(true);
      await page.getByRole('textbox', { name: 'Medida en cm' }).fill('40');
      await page.getByRole('button', { name: 'Guardar medida' }).click();
      await expect(page.getByRole('button', { name: 'Sincronización: Sin red · 1 en cola' })).toBeVisible();
      await expect.poll(() => page.evaluate(async () => {
        const registro = await navigator.serviceWorker.ready as ServiceWorkerRegistration & { sync: { getTags(): Promise<string[]> } };
        return registro.sync.getTags();
      })).toContain('pilas:cola');
      expect((await escenario.eventos()).some(({ tipo }) => tipo === 'respuesta-checklist')).toBe(false);

      await page.goto('about:blank');
      await context.setOffline(false);
      // CDP dispara el evento sin esperar el próximo intento programado por Chromium.
      await cdp.send('ServiceWorker.dispatchSyncEvent', {
        origin: escenario.origen, registrationId: registrationId!, tag: 'pilas:cola', lastChance: false,
      });
      await expect.poll(async () => (await escenario.eventos()).filter(({ tipo }) => tipo === 'respuesta-checklist')).toHaveLength(1);
    } finally {
      await escenario.cerrar();
    }
  });
});
