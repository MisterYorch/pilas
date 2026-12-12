import { expect, test } from '@playwright/test';
import { RespuestaAvisosSchema } from '../../../packages/dominio/src/avisos/contrato.js';
import { servirAvisos } from './fixtures/avisos.servidor.js';
import { esperarBandeja } from './fixtures/esperar-avisos.js';

let prueba: Awaited<ReturnType<typeof servirAvisos>>;
test.beforeEach(async () => { prueba = await servirAvisos(); });
test.afterEach(async () => { await prueba?.cerrar(); });

test('TMP-145: el arranque conserva los críticos en la bandeja y cerrar un aviso nuevo no lo marca como leído', async ({ page }) => {
  await page.clock.install();
  const plan = prueba.planificar('FIC-ARRANQUE');
  prueba.registrarHallazgo(plan.intervencionId, 'crítica');
  await page.goto(prueba.url + '?flujo');
  const pila = page.getByRole('region', { name: 'Avisos emergentes' });
  await expect(page.getByRole('button', { name: 'Avisos, 2 sin leer' })).toBeVisible();
  await expect(pila).toBeHidden();

  const nuevo = prueba.registrarHallazgo(plan.intervencionId, 'crítica');
  await page.evaluate((id) => window.dispatchEvent(new CustomEvent('prueba-flujo', { detail: id })), nuevo.id);
  const tarjeta = pila.getByRole('article');
  await expect(tarjeta).toHaveCount(1);
  const id = await tarjeta.getAttribute('data-aviso-id');
  await tarjeta.getByRole('button', { name: /^Cerrar aviso/ }).click();
  await expect(pila.locator(`[data-aviso-id="${id}"]`)).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('pilas:avisos:cerrados'))).toContain(id!);
  await page.reload();
  const campana = page.getByRole('button', { name: 'Avisos, 3 sin leer' });
  await expect(campana).toBeVisible();
  await expect(pila).toBeHidden();
  await campana.click();
  const panel = page.getByRole('dialog', { name: 'Avisos' });
  await expect(panel.getByRole('list', { name: 'Necesitan atención' }).getByRole('listitem')).toHaveCount(2);
});

test('TMP-145: la bandeja antepone los críticos y agrupa la información por trabajo', async ({ page }) => {
  const plan = prueba.planificar('FIC-GRUPOS');
  prueba.registrarHallazgo(plan.intervencionId, 'crítica');
  prueba.iniciarTrabajo(plan.intervencionId, 2);
  const { avisos } = RespuestaAvisosSchema.parse(await (await prueba.leer('supervisor')).json());
  const info = avisos.find(({ severidad }) => severidad === 'info')!;
  await page.route('**/api/v2/avisos?*', (ruta) => ruta.fulfill({ json: {
    avisos: [...avisos, { ...info, id: info.id + ':cambio', texto: 'Otro cambio sintético en el trabajo.' }],
  } }));
  await page.goto(prueba.url + '?pagina');
  const principal = page.getByRole('main');
  const criticos = principal.getByRole('list', { name: 'Necesitan atención' });
  await expect(criticos.getByRole('listitem')).toHaveCount(1);
  const grupo = principal.getByText(/^FIC-GRUPOS · 2 cambios/);
  await expect(grupo).toBeVisible();
  await grupo.click();
  await expect(principal.getByText('Trabajo en curso. El mantenedor registró el inicio.')).toBeVisible();
  const accion = criticos.getByRole('button', { name: /^Marcar como leído/ });
  await expect(accion).toHaveCSS('opacity', '0');
  await accion.focus();
  await expect(accion).toHaveCSS('opacity', '1');
  await accion.press('Enter');
  await expect(criticos.getByText('Leído', { exact: true })).toBeFocused();
});

test('recibe avisos, limita la pila y conserva la lectura al recargar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.clock.install();
  const normal = prueba.planificar('FIC-AVISO');
  await page.goto(prueba.url + '?rol=mantenedor');
  const campana = page.getByRole('button', { name: /^Avisos,/ });
  const panel = page.getByRole('dialog', { name: 'Avisos' });
  const pila = page.getByRole('region', { name: 'Avisos emergentes' });
  await campana.focus();
  await page.keyboard.press('Enter');
  await expect(panel.getByText('Sin avisos. Aquí llegan los cambios de los trabajos de tu rol.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(campana).toBeFocused();

  for (let i = 0; i < 4; i++) prueba.registrarHallazgo(normal.intervencionId);
  await page.clock.fastForward(15_000);
  await expect(pila.getByText('Inspección con hallazgo abierto.')).toHaveCount(1);
  await expect(pila.getByRole('link', { name: /^y [0-9]+ más$/ })).toHaveCount(0);
  const posicion = (await pila.boundingBox())!;
  const cabecera = (await page.getByRole('banner').boundingBox())!;
  expect(posicion.y).toBeCloseTo(cabecera.y + cabecera.height + 8, 0);
  expect(posicion.x + posicion.width).toBeCloseTo(1264, 0);
  const tarjeta = pila.getByRole('article');
  for (let i = 0; i < 3; i++) {
    const id = await tarjeta.getAttribute('data-aviso-id');
    await page.clock.runFor(5_500);
    await expect(tarjeta).not.toHaveAttribute('data-aviso-id', id!);
    await expect(tarjeta).toBeVisible();
  }
  await page.clock.runFor(5_500);
  await expect(pila).toBeHidden();
  await expect(campana).toHaveAccessibleName('Avisos, 4 sin leer');

  await campana.click();
  await expect(panel.getByRole('listitem')).toHaveCount(4);
  const enlace = panel.getByRole('link', { name: 'Abrir intervención FIC-AVISO' }).first();
  await expect(enlace).toHaveAttribute('href', '/entrega/' + normal.intervencionId);
  const leerUno = panel.getByRole('button', { name: /^Marcar como leído: FIC-AVISO/ }).first();
  await leerUno.focus();
  await leerUno.press('Enter');
  await expect(campana).toHaveAccessibleName('Avisos, 3 sin leer');
  await panel.getByRole('button', { name: 'Marcar todos como leídos' }).click();
  await expect(campana).toHaveAccessibleName('Avisos, 0 sin leer');
  await page.reload();
  await campana.click();
  await expect(panel.getByText('Leído', { exact: true })).toHaveCount(4);
  await panel.getByRole('link', { name: 'Abrir intervención FIC-AVISO' }).first().click();
  await expect(page).toHaveURL(new RegExp('/entrega/' + normal.intervencionId + '$'));
});

test('pausa sin red y repliega el crítico a los 8 segundos salvo con foco', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  const plan = prueba.planificar('FIC-CRITICO');
  let consultas = 0;
  page.on('request', (req) => {
    if (req.url().includes('/api/v2/avisos?')) consultas++;
  });
  await page.goto(prueba.url + '?tunel');
  const campana = page.getByRole('button', { name: /^Avisos,/ });
  const panel = page.getByRole('dialog', { name: 'Avisos' });
  await campana.click();
  await expect(panel.getByText('Sin avisos. Aquí llegan los cambios de los trabajos de tu rol.')).toBeVisible();
  await context.setOffline(true);
  await expect(panel.getByRole('status')).toHaveText('Sin conexión. Los avisos se actualizarán al volver la red.');
  prueba.registrarHallazgo(plan.intervencionId, 'crítica');
  const antes = consultas;
  await page.clock.fastForward(60_000);
  expect(consultas).toBe(antes);
  await page.keyboard.press('Escape');

  await context.setOffline(false);
  const pila = page.getByRole('region', { name: 'Avisos emergentes' });
  const tarjetasCriticas = pila.locator('article[data-severidad="critica"]');
  const critico = tarjetasCriticas.getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.');
  await expect(critico).toBeVisible();
  await expect(tarjetasCriticas).toHaveCount(1);
  await expect(tarjetasCriticas.getByRole('link', { name: 'Abrir intervención FIC-CRITICO' }))
    .toHaveText('Abrir intervención FIC-CRITICO');
  await expect(pila.getByText('FIC-CRITICO', { exact: true })).toHaveCount(1);
  const posicion = await pila.boundingBox();
  const dock = await page.getByRole('navigation', { name: 'Principal' }).boundingBox();
  const cabecera = await page.getByRole('banner').boundingBox();
  expect(posicion!.y).toBeGreaterThanOrEqual(cabecera!.y + cabecera!.height);
  expect(posicion!.y + posicion!.height).toBeLessThanOrEqual(dock!.y);
  expect(posicion!.x + posicion!.width).toBeLessThanOrEqual(390);
  await page.clock.fastForward(7_000);
  await expect(critico).toBeVisible();
  await pila.getByRole('button', { name: /Cerrar aviso FIC-CRITICO: Hallazgo crítico abierto/ }).focus();
  await page.clock.fastForward(12_000);
  await expect(critico).toBeVisible();
  await campana.focus();
  await page.clock.fastForward(8_100);
  await expect(critico).toHaveCount(0);
  await expect(campana).toBeFocused();
  await campana.click();
  await expect(panel.getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.')).toBeVisible();
});

test('contiene el desplazamiento de la bandeja y de los emergentes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const plan = prueba.planificar('FIC-DESPLAZAR');
  await page.goto(prueba.url + '?flujo');
  await esperarBandeja(page);
  const nuevo = prueba.registrarHallazgo(plan.intervencionId, 'crítica');
  await page.evaluate((id) => window.dispatchEvent(new CustomEvent('prueba-flujo', { detail: id })), nuevo.id);
  const pila = page.getByRole('region', { name: 'Avisos emergentes' });
  await expect(pila).toHaveCSS('overscroll-behavior-y', 'contain');
  await page.getByRole('button', { name: 'Avisos, 2 sin leer' }).click();
  await expect(page.getByRole('dialog', { name: 'Avisos' })).toHaveCSS('overscroll-behavior-y', 'contain');
});

test('la entrega abierta conserva el anuncio crítico sin tapar su propia ficha', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const actual = prueba.planificar('FIC-ABIERTA');
  const otra = prueba.planificar('FIC-OTRA', 'Otra empresa ficticia', '22:00', '22:30');
  await page.goto(prueba.url + '?detalle=' + actual.intervencionId);
  await esperarBandeja(page);
  prueba.registrarHallazgo(actual.intervencionId, 'crítica');
  prueba.registrarHallazgo(otra.intervencionId, 'crítica');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const pila = page.getByRole('region', { name: 'Avisos emergentes' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Intervención de prueba ' + actual.intervencionId);
  await expect(pila.getByRole('link', { name: 'Abrir intervención FIC-OTRA' })).toBeVisible();
  await expect(pila.getByRole('link', { name: 'Abrir intervención FIC-ABIERTA' })).toHaveCount(0);
  await expect(page.locator('[aria-live="assertive"]')).toContainText('FIC-ABIERTA');
  await page.getByRole('button', { name: /^Avisos,/ }).click();
  await expect(page.getByRole('dialog', { name: 'Avisos' }).getByRole('link', { name: 'Abrir intervención FIC-ABIERTA' }))
    .toHaveCount(2);
});

test('el emergente conserva un enlace completo al reducir el alto de la ventana', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 540 });
  const plan = prueba.planificar('FIC-PILA-CORTA');
  await page.goto(prueba.url + '?tunel');
  await esperarBandeja(page);
  await prueba.publicarHallazgo(plan);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const pila = page.getByRole('region', { name: 'Avisos emergentes' });
  await expect(pila.getByRole('article')).toHaveCount(1);
  await expect(pila.getByRole('link', { name: /^y [0-9]+ más$/ })).toHaveCount(0);
  for (const [alto, nombre] of [[540, 'Abrir intervención FIC-PILA-CORTA'], [240, 'Ver aviso']] as const) {
    await page.setViewportSize({ width: 320, height: alto });
    const enlace = pila.getByRole('link', { name: nombre, exact: true });
    await expect(enlace).toBeInViewport({ ratio: 1 });
    await expect.poll(() => pila.evaluate((nodo) => ({
      cabeEntreControles: nodo.getBoundingClientRect().top >= document.querySelector('header')!.getBoundingClientRect().bottom
        && nodo.getBoundingClientRect().bottom <= document.querySelector('nav')!.getBoundingClientRect().top,
      sinRecorte: nodo.scrollHeight === nodo.clientHeight,
      sinDesbordeHorizontal: document.documentElement.scrollWidth === window.innerWidth,
    }))).toEqual({ cabeEntreControles: true, sinRecorte: true, sinDesbordeHorizontal: true });
  }
});

test('los servidores Vite concurrentes optimizan en cachés independientes', async ({ page, context }) => {
  const otro = await servirAvisos();
  const segunda = await context.newPage();
  try {
    const caches = await Promise.all([page, segunda].map(async (pestana, indice) => {
      await pestana.goto(indice === 0 ? prueba.url : otro.url);
      await expect(pestana.getByRole('button', { name: 'Avisos, 0 sin leer' })).toBeVisible();
      return pestana.evaluate(() => {
        const optimizada = performance.getEntriesByType('resource')
          .find(({ name }) => /\/deps\/react(?:_js(x)?-runtime)?\.js\?/.test(name));
        return optimizada ? new URL(optimizada.name).pathname.split('/deps/')[0] : null;
      });
    }));
    expect(caches[0]).toMatch(/\/\.vite-e2e-/);
    expect(caches[1]).toMatch(/\/\.vite-e2e-/);
    expect(caches[0]).not.toBe(caches[1]);
  } finally {
    await segunda.close();
    await otro.cerrar();
  }
});

test('presenta los avisos como página con la misma lectura de la bandeja', async ({ page }) => {
  const plan = prueba.planificar('FIC-PAGINA');
  prueba.registrarHallazgo(plan.intervencionId, 'crítica');
  await page.goto(prueba.url + '?pagina');
  await expect(page.getByRole('heading', { name: 'Avisos', level: 1 })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const lista = page.getByRole('group', { name: 'Lista de avisos' });
  await expect(lista.getByRole('link', { name: 'Abrir intervención FIC-PAGINA' }).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Avisos emergentes' })).toBeHidden();
  await expect(page.locator('[aria-live="assertive"]')).toBeEmpty();
  await page.getByRole('button', { name: 'Marcar todos como leídos' }).click();
  await page.goto(prueba.url);
  await expect(page.getByRole('button', { name: 'Avisos, 0 sin leer' })).toBeVisible();
  await page.getByRole('button', { name: 'Avisos, 0 sin leer' }).click();
  await expect(lista.getByText('Leído', { exact: true })).toHaveCount(2);
});

test('la sección Avisos del tablero reutiliza la bandeja de cabecera en la misma sesión', async ({ page }) => {
  const plan = prueba.planificar('FIC-TABLERO');
  await page.goto(prueba.url);
  const campana = page.getByRole('button', { name: 'Avisos, 2 sin leer' });
  const pila = page.getByRole('region', { name: 'Avisos emergentes' });
  await esperarBandeja(page);
  prueba.registrarHallazgo(plan.intervencionId, 'crítica');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(campana).toBeVisible();
  await expect(pila).toBeVisible();

  await page.getByRole('link', { name: 'Avisos del tablero' }).click();
  await expect(page).toHaveURL(/\/trabajos\?seccion=avisos$/);
  await expect(page.getByRole('heading', { name: 'Avisos', level: 1 })).toHaveCount(1);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(pila).toBeHidden();
  const lista = page.getByRole('group', { name: 'Lista de avisos' });
  await expect(lista.getByRole('link', { name: 'Abrir intervención FIC-TABLERO' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Marcar todos como leídos' }).click();

  await page.getByRole('button', { name: 'Avisos, 0 sin leer' }).click();
  await expect(page.getByRole('dialog', { name: 'Avisos' }).getByText('Leído', { exact: true })).toHaveCount(2);
});

test('una señal del flujo obtiene el inicio de Mi turno sin esperar al sondeo', async ({ page }) => {
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1_000));
  const plan = prueba.planificar('FIC-FLUJO');
  let consultas = 0;
  page.on('request', (req) => {
    if (req.url().includes('/api/v2/avisos?')) consultas++;
  });
  await page.goto(prueba.url + '?flujo');
  await page.getByRole('button', { name: 'Avisos, 0 sin leer' }).click();
  await expect(page.getByText('Sin avisos. Aquí llegan los cambios de los trabajos de tu rol.')).toBeVisible();
  await page.keyboard.press('Escape');
  const antes = consultas;
  await page.clock.fastForward(30_000);
  expect(consultas).toBe(antes);
  const inicio = prueba.iniciarTrabajo(plan.intervencionId);
  await page.evaluate((id) => window.dispatchEvent(new CustomEvent('prueba-flujo', { detail: id })), inicio.id);
  const pila = page.getByRole('region', { name: 'Avisos emergentes' });
  await expect(pila.getByText('Trabajo en curso. El mantenedor registró el inicio.')).toBeVisible();
});

test('TMP-120: la mascota de alerta hace un solo gesto y se puede pausar', async ({ page }) => {
  const plan = prueba.planificar('FIC-PAUSA');
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(prueba.url);
  await esperarBandeja(page);
  prueba.registrarHallazgo(plan.intervencionId, 'crítica');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const pila = page.getByRole('region', { name: 'Avisos emergentes' });
  const mascota = pila.locator('.pilas-animada[data-estado="alerta"]');
  const cuerpo = mascota.locator('.m-postura');
  await expect(mascota).toBeVisible();
  await expect(cuerpo).toHaveCSS('animation-name', 'pilas-respingo');
  await expect(cuerpo).toHaveCSS('animation-iteration-count', '1');
  const duracion = await cuerpo.evaluate((nodo) => parseFloat(getComputedStyle(nodo).animationDuration));
  expect(duracion).toBeGreaterThan(0);
  expect(duracion).toBeLessThanOrEqual(5);
  await pila.getByRole('button', { name: /^Cerrar aviso/ }).focus();
  await expect(cuerpo).toHaveCSS('animation-play-state', 'paused');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(cuerpo).toHaveCSS('animation-name', 'none');
});
