import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import Database from 'better-sqlite3';
import { expect, test, type Page } from '@playwright/test';
import { leerTextoRelevo } from '../../../packages/dominio/src/relevo/sobre.js';
import { elegirRol } from './fixtures/rol.js';
import { createApp } from '../../api/src/app.js';
import { sembrarCatalogoDePrueba, zonaSintetica } from '../../api/test/catalogo-sincronizacion.js';
import { SesionV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';

/*
 * Relevo QR (TMP-128): el teléfono sin red muestra sus registros en QR animados y la laptop los recibe.
 * El gancho de prueba de /relevo/recibir (marca `pilas:relevo-prueba` en localStorage) recibe la captura PNG de cada
 * cuadro del emisor y la pasa por el mismo decodificador jsQR que la cámara: la prueba cubre codificar, pintar y leer.
 * La cámara de Chromium es la falsa (--use-fake-device-for-media-stream); con una cámara real, ver CONECTIVIDAD.md.
 * Datos inventados: ningún identificador procede del Metro.
 */
test.use({ serviceWorkers: 'block', launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

const capturas = process.env.CAPTURAS_RELEVO;
const rango = 'desde=2026-12-10&hasta=2026-12-11&seccion=todos&props=referencia,comentarios';

let db: Database.Database;
let origen: string;
let servidor: ReturnType<typeof serve>;
let intervencionId: string;

test.beforeAll(async () => {
  db = new Database(':memory:');
  const app = createApp(db);
  sembrarCatalogoDePrueba(db);
  const dist = new URL('../dist/', import.meta.url);
  const pwa = new Hono()
    .all('/api/*', (c) => app.fetch(new Request(c.req.url.replace('/api/', '/'), c.req.raw)))
    .use('*', serveStatic({ root: fileURLToPath(dist) }))
    .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
  servidor = serve({ fetch: pwa.fetch, hostname: '127.0.0.1', port: 0 });
  await once(servidor, 'listening');
  origen = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;

  const sesion = SesionV2Schema.parse(await (await app.request('/v2/sesion', { headers: { 'X-Actor-Id': 'supervisor' } })).json());
  intervencionId = randomUUID();
  const alta = await app.request('/v2/eventos', {
    method: 'POST',
    headers: {
      'X-Actor-Id': 'supervisor', 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id: randomUUID(), dispositivoId: randomUUID(), intervencionId, versionBase: 0,
      capturadoEnDispositivo: '2026-12-10T21:00:00-05:00', tipo: 'intervencion-planificada',
      datos: { plan: {
        numeroOrden: 'ORD-S-RELEVO', empresa: 'Empresa Ficticia', tipo: 'mantenimiento', descripcion: 'Soportes del tramo sintético',
        zona: zonaSintetica, inicio: { fecha: '2026-12-10', hora: '23:00' }, fin: { fecha: '2026-12-10', hora: '23:50' },
      } },
    }),
  });
  expect(alta.status).toBe(201);
});

test.afterAll(async () => {
  if (servidor) await new Promise<void>((resolver) => servidor.close(() => resolver()));
  db?.close();
});

/** Tres capturas del mantenedor en su cola local, con el formato de `guardarCaptura` (IndexedDB v3). */
async function encolarSinRed(page: Page, trabajo: string) {
  await page.evaluate(async (intervencion) => {
    const abrir = () => new Promise<IDBDatabase>((ok, mal) => {
      const solicitud = indexedDB.open('ventana-segura');
      solicitud.onsuccess = () => ok(solicitud.result);
      solicitud.onerror = () => mal(solicitud.error);
    });
    const pedir = <T,>(solicitud: IDBRequest<T>) => new Promise<T>((ok, mal) => {
      solicitud.onsuccess = () => ok(solicitud.result);
      solicitud.onerror = () => mal(solicitud.error);
    });
    const db = await abrir();
    const lectura = db.transaction('meta').objectStore('meta');
    const alcance = JSON.parse(await pedir(lectura.get('sync:sesion:mantenedor')) as string);
    const anterior = await pedir(lectura.get('ordenLocal'));
    const clave = JSON.stringify([alcance.servidorId, alcance.actorId, alcance.revisionPermisos, alcance.dispositivoId]);
    const base = { dispositivoId: alcance.dispositivoId, intervencionId: intervencion, capturadoEnDispositivo: '2026-12-11T04:10:00.000Z' };
    const propuestas = [
      { ...base, id: crypto.randomUUID(), versionBase: 1, tipo: 'intervencion-iniciada', datos: {} },
      { ...base, id: crypto.randomUUID(), versionBase: 2, tipo: 'hallazgo-registrado', datos: {
        hallazgoId: crypto.randomUUID(), clase: 'observacion', severidad: 'menor', descripcion: 'Soporte sintético con holgura',
      } },
      { ...base, id: crypto.randomUUID(), versionBase: 3, tipo: 'comentario-agregado', datos: { texto: 'Sigo en el tramo sin señal' } },
    ];
    let orden = typeof anterior === 'number' ? anterior : 0;
    const escritura = db.transaction(['meta', 'outbox'], 'readwrite');
    for (const propuesta of propuestas) {
      orden += 1;
      escritura.objectStore('outbox').add({
        alcance: clave, contexto: alcance, propuesta, predecesores: [], fotos: [], sincronizadoEnServidor: null,
        ordenLocal: orden, proximoIntento: 0,
      });
    }
    escritura.objectStore('meta').put(orden, 'ordenLocal');
    await new Promise((ok, mal) => { escritura.oncomplete = ok; escritura.onerror = () => mal(escritura.error); });
    db.close();
    return propuestas.map(({ id }) => id);
  }, trabajo);
  // La pantalla vuelve a leer la cola al recuperar el foco.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

/** La cola y la proyección se hidratan por caminos distintos. Espera el dato usado para el rótulo offline. */
async function esperarProyeccion(page: Page, actor: string, trabajo: string, desdeFicha = false) {
  await page.waitForFunction(({ actor, trabajo, desdeFicha }) => new Promise<boolean>((resolver) => {
    const abrir = indexedDB.open('ventana-segura');
    abrir.onerror = () => resolver(false);
    abrir.onsuccess = () => {
      const db = abrir.result;
      const pedirSesion = db.transaction('meta').objectStore('meta').get(`sync:sesion:${actor}`);
      pedirSesion.onsuccess = () => {
        if (!pedirSesion.result) { db.close(); resolver(false); return; }
        const { servidorId, actorId, revisionPermisos, dispositivoId } = JSON.parse(pedirSesion.result);
        const alcance = JSON.stringify([servidorId, actorId, revisionPermisos, dispositivoId]);
        const leer = db.transaction('proyecciones').objectStore('proyecciones').get([alcance, trabajo]);
        leer.onsuccess = () => {
          db.close();
          const estado = leer.result?.estado;
          const proyeccion = desdeFicha ? estado?.proyeccion : estado?.proyeccion ?? estado;
          resolver(proyeccion?.planResuelto?.entrada?.numeroOrden === 'ORD-S-RELEVO');
        };
      };
    };
  }), { actor, trabajo, desdeFicha });
}

async function capturar(page: Page, nombre: string) {
  if (!capturas) return;
  await page.screenshot({ path: `${capturas}/${nombre}.png`, fullPage: true });
}

async function sinDesborde(page: Page, ancho: number) {
  await page.setViewportSize({ width: ancho, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `sin desborde a ${ancho} px`).toBe(ancho);
}

const eventosDelTrabajo = () => (db.prepare('SELECT COUNT(*) AS total FROM eventos_v2 WHERE intervencion_id = ?')
  .get(intervencionId) as { total: number }).total;

test('el teléfono sin red pasa tres registros por QR, la laptop los registra y al volver la red no se duplican', async ({ browser }) => {
  test.setTimeout(120_000);
  const telefono = await browser.newContext({
    viewport: { width: 390, height: 844 }, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'],
  });
  const laptop = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', permissions: ['camera'] });
  try {
    await telefono.addInitScript(() => sessionStorage.setItem('ventana-segura:rol-simulado', 'mantenedor'));
    await laptop.addInitScript(() => localStorage.setItem('pilas:relevo-prueba', '1'));
    const emisor = await telefono.newPage();
    const receptor = await laptop.newPage();

    // 1. Ambos equipos sincronizan por primera vez. La laptop se inscribe antes de cargar el directorio en el teléfono.
    await receptor.goto(`${origen}/relevo/recibir`);
    await expect(receptor.getByRole('heading', { level: 1, name: 'Recibir registros por QR' })).toBeVisible();
    await expect(receptor.getByText(/^ID de esta laptop: [0-9a-f]{8}$/)).toBeVisible();
    await esperarProyeccion(receptor, 'supervisor', intervencionId);
    await emisor.goto(`${origen}/relevo`);
    await expect(emisor.getByRole('heading', { level: 1, name: 'Pasar registros sin red' })).toBeVisible();
    await expect(emisor.getByText('Prototipo con identidad simulada')).toBeVisible();
    await expect(emisor.getByRole('heading', { name: 'Nada pendiente para pasar por QR' })).toBeVisible();
    await expect(emisor.getByRole('combobox', { name: 'Laptop de destino' })).toBeVisible();
    await esperarProyeccion(emisor, 'mantenedor', intervencionId);
    await emisor.goto(`${origen}/trabajo/${intervencionId}`);
    await esperarProyeccion(emisor, 'mantenedor', intervencionId, true);
    await emisor.goto(`${origen}/relevo`);
    await expect(emisor.getByRole('combobox', { name: 'Laptop de destino' })).toBeVisible();
    await Promise.all([telefono.setOffline(true), laptop.setOffline(true)]);
    await expect(emisor.getByRole('button', { name: 'Actualizar laptops' })).toBeDisabled();
    await encolarSinRed(emisor, intervencionId);
    await expect(emisor.getByRole('heading', { name: '3 registros listos para pasar' })).toBeVisible();
    const delSobre = emisor.getByRole('list', { name: 'Registros del sobre' }).getByRole('listitem');
    await expect(delSobre).toHaveCount(3);
    await expect(delSobre.nth(1)).toContainText('ORD-S-RELEVO');
    await expect(delSobre.nth(1)).toContainText('Hallazgo: Observación menor: Soporte sintético con holgura');
    await capturar(emisor, 'emisor-cola-390');

    // 2. Genera el sobre: QR en bucle, se pausa y se recorren todos los cuadros.
    await emisor.getByRole('button', { name: 'Mostrar los QR' }).press('Enter');
    await expect(emisor.getByRole('heading', { name: /^Sobre de 3 registros/ })).toBeFocused();
    const cuadro = emisor.locator('figure.relevo-cuadro');
    await expect(cuadro).toBeVisible();
    const total = Number(await cuadro.getAttribute('data-total'));
    expect(total).toBeGreaterThan(3);
    await expect(emisor.getByRole('status').filter({ hasText: `Mostrando ${total} cuadros en bucle` })).toBeAttached();
    expect((await emisor.getByRole('radio', { name: '5 por segundo' }).boundingBox())?.height).toBeGreaterThanOrEqual(44);
    const pausar = emisor.getByRole('button', { name: 'Pausar el bucle' });
    expect((await pausar.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await pausar.click();
    await expect(emisor.getByRole('button', { name: 'Reanudar el bucle' })).toBeVisible();
    await expect(emisor.getByRole('status').filter({ hasText: /^En pausa en el cuadro \d+ de \d+\.$/ })).toBeAttached();
    const imagenes = new Map<number, string>();
    for (let i = 0; i < total; i++) {
      const numero = Number(await cuadro.getAttribute('data-cuadro'));
      imagenes.set(numero, (await cuadro.locator('svg').screenshot()).toString('base64'));
      await emisor.getByRole('button', { name: 'Cuadro siguiente' }).click();
      await expect(cuadro).toHaveAttribute('data-cuadro', String((numero % total) + 1));
    }
    expect([...imagenes.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: total }, (_, i) => i + 1));
    const relevados = emisor.getByRole('list', { name: 'Registros relevados por QR' }).getByRole('listitem');
    await expect(relevados).toHaveCount(3);
    await expect(relevados.filter({ hasText: 'Relevado por QR · esperando acuse' })).toHaveCount(3);
    await capturar(emisor, 'emisor-qr-390');
    // Sin cámara: el mismo sobre en un bloque de texto.
    await emisor.getByRole('button', { name: 'Copiar como texto' }).click();
    await expect(emisor.getByText('Texto del sobre copiado.')).toBeVisible();
    const textoSobre = await emisor.evaluate(() => navigator.clipboard.readText());
    expect(JSON.stringify(leerTextoRelevo(textoSobre))).not.toContain('Sigo en el tramo sin señal');
    expect(textoSobre).toMatch(/^PILAS2:[0-9a-f]{12}:1\/1:[0-9a-f]{8}:[A-Za-z0-9_-]+$/);
    const tunel = emisor.getByRole('button', { name: 'Modo Túnel' });
    if (await tunel.count()) {
      await tunel.click();
      await expect(emisor.locator('html')).toHaveAttribute('data-modo', 'tunel');
      expect((await emisor.getByRole('button', { name: 'Reanudar el bucle' }).boundingBox())?.height).toBeGreaterThanOrEqual(56);
      await capturar(emisor, 'emisor-qr-390-tunel');
    }

    // 3. Receptor: la laptop del supervisor abre la cámara y recibe los cuadros en otro orden, con uno repetido.
    await expect(receptor.getByText('Prototipo con identidad simulada')).toBeVisible();
    await receptor.getByRole('button', { name: 'Leer con la cámara' }).click();
    await expect(receptor.getByRole('heading', { name: 'Apunta la cámara al QR del teléfono' })).toBeFocused();
    await expect(receptor.getByText('Esperando el primer cuadro…')).toBeVisible();
    await receptor.waitForFunction(() => '__pilasRelevo' in window);
    const orden = [...imagenes.keys()].reverse();
    const inyectar = (numero: number) => receptor.evaluate(
      (png) => (window as unknown as { __pilasRelevo: { imagen(origen: string): Promise<{ texto: string; tipo: string } | null> } })
        .__pilasRelevo.imagen(`data:image/png;base64,${png}`),
      imagenes.get(numero)!,
    );
    for (const [posicion, numero] of orden.slice(0, -1).entries()) {
      const leido = await inyectar(numero);
      expect(leido?.texto).toMatch(new RegExp(`^PILAS2:[0-9a-f]{12}:${numero}/${total}:`));
      expect(leido?.tipo).toBe('nuevo');
      if (posicion === 0) expect((await inyectar(numero))?.tipo).toBe('repetido');
    }
    await expect(receptor.getByText(`${total - 1} de ${total} cuadros · faltan ${orden.at(-1)}`)).toBeVisible();
    await capturar(receptor, 'receptor-camara-1280');
    await inyectar(orden.at(-1)!);

    // 4. Vista previa con quién, qué y qué trabajo; confirmar registra en el servidor de la estación.
    const vista = receptor.getByRole('heading', { name: 'Sobre íntegro: 3 registros' });
    await expect(vista).toBeFocused();
    const previa = receptor.getByRole('list', { name: 'Registros del sobre' }).getByRole('listitem');
    await expect(previa).toHaveCount(3);
    await expect(previa.nth(0)).toContainText('ORD-S-RELEVO');
    await expect(previa.nth(0)).toContainText('Inicio del trabajo');
    await expect(previa.nth(2)).toContainText('Comentario: «Sigo en el tramo sin señal»');
    await expect(receptor.getByText('mantenedor', { exact: true })).toBeVisible();
    await capturar(receptor, 'receptor-vista-previa-1280');
    // Feedback v7 (PULIDO-PANTALLAS): en la laptop, Túnel mide 44 px. P1-3 de la revisión: se comprueba siempre, también
    // sin la variable de capturas, y con tolerancia de redondeo por los dos lados.
    const tunelLaptop = receptor.getByRole('button', { name: 'Modo Túnel' });
    await expect(tunelLaptop).toBeVisible();
    await tunelLaptop.click();
    await expect(receptor.locator('html')).toHaveAttribute('data-modo', 'tunel');
    const altoConfirmar = (await receptor.getByRole('button', { name: 'Confirmar y registrar' }).boundingBox())!.height;
    expect(altoConfirmar).toBeGreaterThanOrEqual(43.5);
    expect(altoConfirmar).toBeLessThanOrEqual(44.5);
    await capturar(receptor, 'receptor-vista-previa-1280-tunel');
    await tunelLaptop.click();
    await expect(receptor.locator('html')).not.toHaveAttribute('data-modo', 'tunel');
    expect(eventosDelTrabajo()).toBe(1);
    await receptor.getByRole('button', { name: 'Confirmar y registrar' }).click();
    await expect(receptor.getByRole('alert')).toContainText('no alcanza el servidor');
    expect(eventosDelTrabajo()).toBe(1);
    await laptop.setOffline(false);
    await receptor.getByRole('button', { name: 'Confirmar y registrar' }).click();
    await expect(receptor.getByRole('heading', { name: 'Relevo recibido: 3 registrados' })).toBeFocused();
    await expect(receptor.getByRole('list', { name: 'Resultado por registro' }).getByText('Registrado', { exact: true })).toHaveCount(3);
    expect(eventosDelTrabajo()).toBe(5);
    await capturar(receptor, 'receptor-hecho-1280');
    if (capturas) {
      await receptor.setViewportSize({ width: 768, height: 900 });
      await capturar(receptor, 'receptor-hecho-768');
      await receptor.setViewportSize({ width: 1280, height: 900 });
    }

    // 5. La ficha y el tablero del supervisor muestran el avance y cómo llegó.
    await receptor.getByRole('link', { name: 'Abrir la ficha de ORD-S-RELEVO' }).click();
    await expect(receptor).toHaveURL(`${origen}/trabajo/${intervencionId}`);
    await expect(receptor.getByText('Inició el trabajo.')).toBeVisible();
    await expect(receptor.getByText('Registró un hallazgo.')).toBeVisible();
    await expect(receptor.getByText(/^Llegó por relevo QR: 3 registros de mantenedor \(dispositivo [0-9a-f]{8}\), recibido por supervisor\.$/)).toBeVisible();
    await expect(receptor.getByText('Sigo en el tramo sin señal')).toBeVisible();
    await receptor.goto(`${origen}/trabajos?vista=tablero&${rango}`);
    const tarjeta = receptor.getByRole('link', { name: /ORD-S-RELEVO/ });
    // El comentario del mantenedor y la nota del relevo; la tarjeta pasa a la columna «En curso».
    await expect(tarjeta.getByText('2 coment.')).toBeVisible();
    const columna = await tarjeta.locator('xpath=ancestor::*[@role="gridcell"]').getAttribute('aria-colindex');
    await expect(receptor.locator(`[role="columnheader"][aria-colindex="${columna}"]`)).toContainText('En curso');
    await capturar(receptor, 'supervisor-tablero-1280');

    // 6. Vuelve la red al teléfono: su cola envía los mismos registros y el servidor responde «duplicado».
    const respuestas: Array<{ status: number; duplicado: boolean }> = [];
    emisor.on('response', async (respuesta) => {
      if (respuesta.request().method() === 'POST' && new URL(respuesta.url()).pathname === '/api/v2/eventos') {
        respuestas.push({ status: respuesta.status(), duplicado: (await respuesta.json()).duplicado });
      }
    });
    await telefono.setOffline(false);
    await expect(relevados.filter({ hasText: 'Confirmado por el servidor' })).toHaveCount(3, { timeout: 20_000 });
    expect(respuestas).toEqual([
      { status: 200, duplicado: true }, { status: 200, duplicado: true }, { status: 200, duplicado: true },
    ]);
    expect(eventosDelTrabajo()).toBe(5);

    // 7. El mismo sobre pegado como texto en la laptop tampoco duplica nada.
    await receptor.goto(`${origen}/relevo/recibir`);
    await receptor.getByRole('button', { name: 'Pegar texto' }).click();
    await receptor.getByRole('textbox', { name: 'Texto del sobre (empieza por PILAS2)' }).fill(textoSobre);
    await receptor.getByRole('button', { name: 'Leer el texto' }).click();
    await expect(receptor.getByRole('heading', { name: 'Sobre íntegro: 3 registros' })).toBeVisible();
    await receptor.getByRole('button', { name: 'Confirmar y registrar' }).click();
    await expect(receptor.getByRole('heading', { name: 'Relevo recibido: 0 registrados, 3 ya estaban' })).toBeVisible();
    expect(eventosDelTrabajo()).toBe(5);

    await elegirRol(emisor, 'Operador');
    await expect(emisor.locator('figure.relevo-cuadro')).toHaveCount(0);
    await expect(emisor.getByRole('button', { name: 'Copiar como texto' })).toHaveCount(0);
  } finally {
    await Promise.all([telefono.close(), laptop.close()]);
  }
});

test('sin cámara: texto inválido, reflujo y rótulo alternativo sin proyección', async ({ browser }) => {
  const laptop = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  try {
    const receptor = await laptop.newPage();
    await receptor.goto(`${origen}/relevo/recibir`);
    const idLaptop = receptor.getByText(/^ID de esta laptop: [0-9a-f]{8}$/);
    await expect(idLaptop).toBeVisible();
    const idCorto = (await idLaptop.textContent())!.slice(-8);
    await receptor.getByRole('button', { name: 'Pegar texto' }).click();
    const campo = receptor.getByRole('textbox', { name: 'Texto del sobre (empieza por PILAS2)' });
    await expect(receptor.getByRole('heading', { name: 'Pegar el sobre como texto' })).toBeFocused();
    await campo.fill('PILAS2:texto-incompleto');
    await receptor.getByRole('button', { name: 'Leer el texto' }).click();
    await expect(receptor.getByRole('alert')).toHaveText('El texto no contiene un sobre completo de Pilas. Cópialo entero desde el teléfono.');
    for (const ancho of [320, 390, 768, 1280]) await sinDesborde(receptor, ancho);
    await elegirRol(receptor, 'Mantenedor');
    await receptor.goto(`${origen}/relevo`);
    await receptor.getByRole('combobox', { name: 'Laptop de destino' }).selectOption({ label: `supervisor · ${idCorto}` });
    await esperarProyeccion(receptor, 'mantenedor', intervencionId);
    await laptop.setOffline(true);
    const sinProyeccion = randomUUID();
    await encolarSinRed(receptor, sinProyeccion);
    await expect(receptor.getByRole('list', { name: 'Registros del sobre' }).getByText(`Trabajo ${sinProyeccion.slice(0, 8)}`)).toHaveCount(3);
    for (const ancho of [320, 390]) await sinDesborde(receptor, ancho);
  } finally {
    await laptop.close();
  }
});

test('si video.play falla, libera la pista y ofrece pegar el sobre', async ({ page }) => {
  await page.addInitScript(() => {
    const abrir = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (opciones) => {
      const flujo = await abrir(opciones);
      Object.assign(window, { pistaRelevo: flujo.getVideoTracks()[0] });
      return flujo;
    };
    HTMLVideoElement.prototype.play = () => Promise.reject(new DOMException('Fallo sintético', 'NotSupportedError'));
  });
  await page.goto(`${origen}/relevo/recibir`);
  await expect(page.getByText(/^ID de esta laptop:/)).toBeVisible();
  await page.getByRole('button', { name: 'Leer con la cámara' }).click();
  await expect(page.getByRole('alert')).toContainText('No se pudo abrir la cámara');
  await expect(page.getByRole('button', { name: 'Pegar texto' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { pistaRelevo: MediaStreamTrack }).pistaRelevo.readyState)).toBe('ended');
});

test('la cola confirma un comentario mientras el alta QR espera Retry-After', async ({ page }) => {
  const fecha = Date.now();
  await page.clock.setFixedTime(fecha);
  const url = '**/api/v2/relevo/dispositivos';
  let altas = 0;
  await page.route(url, async (ruta) => {
    altas++;
    if (altas === 1) {
      await ruta.fulfill({ status: 429, headers: { 'Retry-After': '120' }, json: { error: { codigo: 'TASA_EXCEDIDA' } } });
    } else {
      await ruta.continue();
    }
  });
  const rechazada = page.waitForResponse((r) => r.url().endsWith('/relevo/dispositivos') && r.status() === 429);
  await page.goto(`${origen}/relevo/recibir`);
  await rechazada;
  await page.waitForFunction(() => new Promise<boolean>((resolver) => {
    const abrir = indexedDB.open('ventana-segura');
    abrir.onerror = () => resolver(false);
    abrir.onsuccess = () => {
      const db = abrir.result;
      const leer = db.transaction('offline').objectStore('offline');
      const claves = leer.getAllKeys();
      claves.onsuccess = () => {
        db.close();
        resolver(claves.result.some((clave) => String(clave).startsWith('relevo:reintentar:')));
      };
    };
  }));
  await page.goto(`${origen}/trabajo/${intervencionId}`);
  await page.getByRole('textbox', { name: 'Comentario como supervisor' }).fill('Comentario sintético durante la espera de relevo');
  const guardado = page.waitForResponse((r) => r.url().endsWith('/api/v2/eventos') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Comentar', exact: true }).click();
  expect((await guardado).status()).toBe(201);
  expect(altas).toBe(1);

  await page.clock.setFixedTime(fecha + 120_000);
  await page.goto(`${origen}/relevo/recibir`);
  await expect(page.getByText(/^ID de esta laptop:/)).toBeVisible();
  expect(altas).toBe(2);
});
