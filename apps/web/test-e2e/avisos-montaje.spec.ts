import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { servirAvisos } from './fixtures/avisos.servidor.js';
import { esperarBandeja } from './fixtures/esperar-avisos.js';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

const noche = '/noche?noche=2026-12-09';

let prueba: Awaited<ReturnType<typeof servirAvisos>>;
test.beforeEach(async () => { prueba = await servirAvisos(); });
test.afterEach(async ({ page }) => {
  await page.close();
  await prueba?.cerrar();
});

for (const [nombre, ruta] of [
  ['Lista', '/trabajos?vista=lista'],
  ['Tablero', '/trabajos?vista=tablero'],
  ['Línea', '/trabajos?vista=linea'],
  ['Cumplimiento', '/cumplimiento'],
  ['Auditar', '/auditar'],
]) {
  test(`TMP-145: el aviso nuevo se ve a 1280 en ${nombre}`, async ({ page }) => {
    const plan = prueba.iniciarTrabajo(prueba.planificar('FIC-ESCRITORIO').intervencionId);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(prueba.origen + ruta);
    await esperarBandeja(page);

    const pila = page.getByRole('region', { name: 'Avisos emergentes', includeHidden: true });
    await expect(pila).toBeHidden();
    await prueba.publicarHallazgo(plan);
    const tarjeta = pila.getByRole('article');
    await expect(tarjeta).toBeVisible();
    await tarjeta.getByRole('button', { name: /^Cerrar aviso/ }).press('Escape');
    await expect(pila).toBeHidden();
    await expect(page.getByRole('button', { name: 'Avisos, 2 sin leer' })).toBeVisible();
  });
}

test('TMP-145: el crítico consume sus ocho segundos solo mientras se muestra', async ({ page }) => {
  const plan = prueba.iniciarTrabajo(prueba.planificar('FIC-RELOJ').intervencionId);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.clock.install();
  await page.goto(prueba.origen + '/trabajos?vista=lista');
  await esperarBandeja(page);
  await page.evaluate(() => {
    const campo = document.createElement('textarea');
    campo.setAttribute('aria-label', 'Edición sintética');
    campo.style.cssText = 'position:fixed;top:85px;right:40px;width:220px;height:64px';
    document.querySelector('main')!.append(campo);
    campo.focus();
  });

  await prueba.publicarHallazgo(plan);
  const tarjeta = page.locator('.avisos-pila article');
  await expect(tarjeta).toBeAttached();
  const id = await tarjeta.getAttribute('data-aviso-id');
  const campo = page.getByRole('textbox', { name: 'Edición sintética' });
  const cerrados = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('pilas:avisos:cerrados') ?? '[]'));
  await expect(tarjeta).toBeHidden();
  await page.clock.fastForward(9000);
  await expect(tarjeta).toBeAttached();
  expect(await cerrados()).toEqual([]);

  await campo.blur();
  await expect(tarjeta).toBeVisible();
  await page.clock.fastForward(4000);
  await campo.focus();
  await expect(tarjeta).toBeHidden();
  await page.clock.fastForward(9000);
  expect(await cerrados()).toEqual([]);

  await campo.blur();
  await expect(tarjeta).toBeVisible();
  await page.clock.fastForward(3000);
  await expect(tarjeta).toBeVisible();
  await page.clock.fastForward(1500);
  await expect(tarjeta).toHaveCount(0);
  expect(await cerrados()).toEqual([id]);
});

for (const tunel of [false, true]) {
  test(`TMP-145: «Ver aviso» queda completo en Cumplimiento a 320 × 480 al 200 % en ${tunel ? 'Túnel' : 'claro'}`, async ({ page }) => {
    const plan = prueba.planificar('FIC-AVISO-CORTO');
    await page.setViewportSize({ width: 320, height: 480 });
    await page.goto(prueba.origen + '/cumplimiento');
    if (tunel) await page.getByRole('button', { name: 'Modo Túnel' }).click();
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await esperarBandeja(page);
    await prueba.publicarHallazgo(plan);

    const pila = page.getByRole('region', { name: 'Avisos emergentes' });
    const enlace = pila.getByRole('link', { name: 'Ver aviso', exact: true });
    const cerrar = pila.getByRole('button', { name: /^Cerrar aviso/ });
    await expect(enlace).toBeInViewport({ ratio: 1 });
    await expect(cerrar).toBeInViewport({ ratio: 1 });
    expect((await pila.boundingBox())!.height).toBeLessThan(120);
    expect((await enlace.boundingBox())!.height).toBeGreaterThanOrEqual(tunel ? 56 : 44);
    await enlace.click();
    await expect(page).toHaveURL(/\/avisos$/);
  });
}

for (const { width, height } of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`el foco de Noche queda visible con tres críticos a ${width} px y Escape cierra una tarjeta`, async ({ page }) => {
    const plan = prueba.planificar('FIC-FOCO');
    await page.setViewportSize({ width, height });
    await page.goto(prueba.origen + noche);
    await esperarBandeja(page);
    for (let i = 0; i < 3; i++) await prueba.publicarHallazgo(plan, plan.version + i);
    const pila = page.locator('.avisos-pila');
    await expect(pila.locator('article')).toHaveCount(1);
    await expect(pila.getByRole('link', { name: /^y [0-9]+ más$/ })).toHaveCount(0);

    const navegacion = page.locator('main a').first();
    await expect(navegacion).toBeVisible();
    const salto = page.getByRole('link', { name: 'Saltar al contenido' });
    await salto.press('Enter');

    const tapados: string[] = [];
    let controles = 0;
    for (let paso = 0; paso < 60; paso++) {
      await page.keyboard.press('Tab');
      const foco = await pila.evaluate(async (pila) => {
        await new Promise(requestAnimationFrame);
        const activo = document.activeElement;
        if (!activo) return {};
        if (pila.contains(activo)) return { enPila: true };
        if (!activo.closest('main')) return {};
        const a = activo.getBoundingClientRect();
        const b = pila.getBoundingClientRect();
        const cubierto = getComputedStyle(pila).visibility === 'visible'
          && a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right;
        return { enContenido: true, tapado: cubierto ? activo.textContent || activo.getAttribute('aria-label') || activo.tagName : undefined };
      });
      if (foco.enPila) break;
      if (foco.enContenido) controles++;
      if (foco.tapado) tapados.push(foco.tapado);
    }
    expect(controles).toBeGreaterThan(3);
    expect(tapados).toEqual([]);
    const campana = page.getByRole('button', { name: 'Avisos, 4 sin leer' });
    await campana.focus();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const tarjeta = pila.getByRole('article');
    await expect(tarjeta).toBeVisible();
    const id = await tarjeta.getAttribute('data-aviso-id');
    await tarjeta.getByRole('button', { name: /^Cerrar aviso/ }).focus();
    await page.keyboard.press('Escape');
    await expect(pila.locator(`[data-aviso-id="${id}"]`)).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement !== document.body
      && !document.activeElement?.closest('.avisos-pila'))).toBe(true);
    await expect(campana).toBeFocused();
    await campana.press('Enter');
    await page.getByRole('link', { name: 'Ver todos los avisos' }).click();
    await expect(page).toHaveURL(/\/avisos$/);
    await expect(page.getByRole('heading', { name: 'Avisos', level: 1 })).toBeVisible();
    await expect(pila).toBeHidden();
  });
}

test('la campana de cabecera abre la bandeja por teclado y actualiza el contador', async ({ page }) => {
  const plan = prueba.planificar('FIC-CAMPANA');
  await prueba.publicarHallazgo(plan);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(prueba.origen + noche);

  const campana = page.getByRole('banner').getByRole('button', { name: 'Avisos, 2 sin leer' });
  await expect(campana.getByText('1', { exact: true })).toBeVisible();
  await expect(campana).toHaveAccessibleDescription('1 crítico.');
  await campana.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Avisos', exact: true });
  await expect(panel.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Avisos emergentes' })).toBeHidden();
  await panel.getByRole('button', { name: 'Marcar todos como leídos' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('banner').getByRole('button', { name: 'Avisos, 0 sin leer' })).toBeFocused();
});

test('Inspección conserva el anuncio crítico y omite el emergente propio', async ({ page }) => {
  const propia = prueba.planificar('FIC-PROPIA');
  const otra = prueba.planificar('FIC-OTRA', 'Empresa Ficticia', '00:10', '00:30');
  await page.goto(prueba.origen + '/inspeccion/' + propia.intervencionId + '?seccion=avisos');
  await esperarBandeja(page);
  await prueba.publicarHallazgo(propia);
  await prueba.publicarHallazgo(otra);

  const pila = page.locator('.avisos-pila');
  await expect(pila.locator(`a[href="/entrega/${otra.intervencionId}"]`)).toBeAttached();
  await expect(pila.locator(`a[href="/entrega/${propia.intervencionId}"]`)).toHaveCount(0);
  await expect(page.locator('[aria-live="assertive"]')).toContainText('FIC-PROPIA');
});

test('SSE muestra el inicio confirmado tras actividad previa con Pilas decorativa y sin sondeo', async ({ page }) => {
  const plan = prueba.planificar('FIC-INICIO');
  await prueba.publicarHallazgo(plan, plan.version, 'mayor');
  const sondeos: string[] = [];
  page.on('request', (peticion) => {
    const url = new URL(peticion.url());
    // El flujo usa páginas de 1 o 50. Otras lecturas del registro pueden pasar por la misma ruta.
    if (url.pathname === '/api/v2/eventos' && peticion.method() === 'GET' && url.searchParams.has('limite')) {
      sondeos.push(url.search);
    }
  });
  const conectado = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v2/flujo' && r.ok());
  await page.goto(prueba.origen + '/marca');
  await conectado;
  const campana = page.getByRole('button', { name: 'Avisos, 2 sin leer' });
  await campana.click();
  await page.getByRole('button', { name: 'Marcar todos como leídos' }).click();
  await page.keyboard.press('Escape');

  const desde = performance.now();
  const ack = await prueba.app.request('/v2/eventos', {
    method: 'POST',
    headers: { ...prueba.cabeceras('mantenedor'), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: randomUUID(), intervencionId: plan.intervencionId, dispositivoId: randomUUID(),
      versionBase: plan.version + 1, capturadoEnDispositivo: new Date().toISOString(),
      tipo: 'intervencion-iniciada', datos: {},
    }),
  });
  expect(ack.status, await ack.text()).toBe(201);
  const pila = page.getByRole('region', { name: 'Avisos emergentes' });
  const tarjeta = pila.getByRole('article').filter({ hasText: 'Trabajo en curso. El mantenedor registró el inicio.' });
  await tarjeta.waitFor({ state: 'visible', timeout: 1500 });
  console.log(`TMP-69, confirmación a emergente: ${Math.round(performance.now() - desde)} ms`);
  const mascota = tarjeta.locator('svg.pilas-mascota');
  await expect(mascota).toHaveAttribute('data-estado', 'trabajando');
  await expect(tarjeta.locator('.pilas-animada')).toHaveAttribute('data-tamano', 'md');
  await expect(mascota).toHaveAttribute('aria-hidden', 'true');
  await expect(tarjeta.getByRole('img')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Avisos, 1 sin leer' })).toBeVisible();
  expect(sondeos).toEqual([]);
});

test('el feed de respaldo entrega avisos cuando SSE no está disponible', async ({ page }) => {
  await page.route('**/api/v2/flujo?*', (route) => route.abort());
  const plan = prueba.planificar('FIC-RESPALDO');
  const inicioSondeo = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v2/eventos' && r.ok());
  await page.goto(prueba.origen + '/marca');
  await inicioSondeo;
  await esperarBandeja(page);
  await prueba.publicarHallazgo(plan);
  const pila = page.getByRole('region', { name: 'Avisos emergentes' });
  const critico = pila.locator('article[data-severidad="critica"]');
  await expect(critico.getByRole('link', { name: 'Abrir intervención FIC-RESPALDO' })).toBeVisible();
});

for (const width of [320, 390]) {
  test(`TMP-120: el aviso cede a un formulario y a un campo enfocado a ${width} px`, async ({ page }) => {
    const plan = prueba.planificar('FIC-FORMULARIO');
    await page.setViewportSize({ width, height: 844 });
    await page.goto(prueba.origen + '/trabajos');
    await esperarBandeja(page);
    await prueba.publicarHallazgo(plan);
    const pila = page.getByRole('region', { name: 'Avisos emergentes' });
    await expect(pila).toBeVisible();
    await page.evaluate((tipo) => {
      const form = document.createElement(tipo);
      form.setAttribute('aria-label', 'Formulario sintético');
      form.style.cssText = 'position:fixed;bottom:124px;left:20px;right:20px;height:110px';
      const campo = document.createElement('textarea');
      campo.setAttribute('aria-label', 'Comentario sintético');
      form.append(campo);
      document.querySelector('main')!.append(form);
    }, width === 320 ? 'fieldset' : 'form');
    const campo = page.getByRole('textbox', { name: 'Comentario sintético' });
    await expect(pila).toBeHidden();
    await campo.click();
    await campo.fill('Comentario de prueba');
    await expect(campo).toBeFocused();
    await expect(pila).toBeHidden();
    await campo.evaluate((campo) => {
      campo.closest('form, fieldset')!.replaceWith(campo);
      campo.style.cssText = 'position:fixed;bottom:124px;left:20px;right:20px;height:110px';
      campo.focus();
    });
    await expect(pila).toBeHidden();
    await campo.blur();
    await expect(pila).toBeVisible();
    await page.getByRole('button', { name: /^Avisos,/ }).click();
    await expect(pila).toBeHidden();
    await expect(page.getByRole('dialog', { name: 'Avisos' }).getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pila).toBeVisible();
  });
}

for (const width of [320, 390]) {
  test(`TMP-120: se puede comentar en la ficha con otro aviso crítico a ${width} px`, async ({ page }) => {
    const ficha = prueba.planificar('FIC-HILO');
    const otra = prueba.planificar('FIC-OTRO-AVISO', 'Empresa ficticia', '22:00', '22:30');
    await page.setViewportSize({ width, height: 640 });
    await page.goto(prueba.origen + '/trabajo/' + ficha.intervencionId + '?desde=2026-12-09&hasta=2026-12-10');
    await esperarBandeja(page);
    await prueba.publicarHallazgo(otra);
    await expect(page.locator('[aria-live="assertive"]')).toContainText('FIC-OTRO-AVISO');
    const comentario = page.getByRole('textbox', { name: 'Comentario como supervisor' });
    await expect(comentario).toBeEditable();
    await comentario.click();
    await comentario.fill('Comentario sintético para comprobar el foco');
    await expect(comentario).toBeFocused();
    await expect.poll(() => comentario.evaluate((campo) => {
      const form = campo.closest('form')!.getBoundingClientRect();
      const pila = document.querySelector('.avisos-pila')!;
      const aviso = pila.getBoundingClientRect();
      return getComputedStyle(pila).visibility === 'hidden' || aviso.height === 0
        || aviso.bottom <= form.top || aviso.top >= form.bottom || aviso.right <= form.left || aviso.left >= form.right;
    })).toBe(true);
  });
}

for (const tunel of [false, true]) {
  test(`TMP-120: un aviso real deja sitio al foco de la ficha a 320 × 480 al 200 % en ${tunel ? 'Túnel' : 'claro'}`, async ({ page }) => {
    const ficha = prueba.planificar('FIC-VENTANA-CORTA');
    const otroTrabajo = prueba.planificar('FIC-AVISO-REAL', 'Empresa Inventada', '22:00', '22:30');
    await page.setViewportSize({ width: 320, height: 480 });
    await page.goto(prueba.origen + '/trabajo/' + ficha.intervencionId + '?desde=2026-12-09&hasta=2026-12-10');
    if (tunel) {
      await page.getByRole('button', { name: 'Modo Túnel' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    }
    await esperarBandeja(page);
    await prueba.publicarHallazgo(otroTrabajo);
    const pila = page.getByRole('region', { name: 'Avisos emergentes' });
    await expect(page.locator('[aria-live="assertive"]')).toContainText('FIC-AVISO-REAL');
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await expect(pila.getByRole('article')).toBeVisible();
    await expect(pila.getByRole('link', { name: 'Ver aviso', exact: true })).toHaveAttribute('href', '/avisos');

    await page.keyboard.press('Tab');
    // Con FICHA-FIX r2 la inspección vive en la ficha: la acción principal es un botón de la barra fija.
    const revisar = page.getByRole('button', { name: /^(Empezar|Seguir|Revisar) inspección$/ });
    const comentario = page.getByRole('textbox', { name: 'Comentario como supervisor' });
    for (const control of [revisar, comentario]) {
      await control.focus();
      await expect(control).toBeFocused();
      await expect.poll(() => control.evaluate((activo) => {
        const caja = activo.getBoundingClientRect();
        const arriba = Math.max(caja.top, 0) + 1;
        const abajo = Math.min(caja.bottom, innerHeight) - 1;
        if (arriba >= abajo) return 0;
        const extremos = (inicio: number, fin: number) => [0.2, 0.5, 0.8].map((parte) => inicio + (fin - inicio) * parte);
        return extremos(caja.left + 1, caja.right - 1).flatMap((x) =>
          extremos(arriba, abajo).map((y) => activo.contains(document.elementFromPoint(x, y))),
        ).filter(Boolean).length;
      }), await control.getAttribute('class') ?? '').toBe(9);
    }
    await page.getByRole('banner').getByRole('button', { name: /^Avisos/ }).focus();
    await pila.getByRole('link', { name: 'Ver aviso', exact: true }).click();
    await expect(page).toHaveURL(/\/avisos$/);
    await expect(page.getByRole('listitem').filter({ hasText: 'FIC-AVISO-REAL' }).getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.')).toBeVisible();
  });
}


for (const height of [640, 720]) {
  test(`TMP-136: el aviso se compacta en detalle a 320 × ${height} al 200 %`, async ({ page }) => {
    const ficha = prueba.planificar('FIC-DETALLE');
    const otro = prueba.planificar('FIC-CRITICO-SINTETICO', 'Empresa Inventada', '22:00', '22:30');
    await page.setViewportSize({ width: 320, height });
    await page.goto(prueba.origen + '/trabajo/' + ficha.intervencionId + '?desde=2026-12-09&hasta=2026-12-10');
    await page.getByRole('button', { name: 'Modo Túnel' }).click();
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await esperarBandeja(page);
    await prueba.publicarHallazgo(otro);
    await prueba.publicarHallazgo(otro, otro.version + 1);
    const pila = page.getByRole('region', { name: 'Avisos emergentes' });
    const ver = pila.getByRole('link', { name: 'Ver aviso', exact: true });
    await expect(ver).toBeVisible();
    await expect(ver).toHaveText('Ver aviso');
    const accion = (await ver.boundingBox())!;
    const severidad = (await pila.getByText('Crítico', { exact: true }).boundingBox())!;
    expect(Math.min(accion.height, accion.width)).toBeGreaterThanOrEqual(56);
    expect(accion.x).toBeGreaterThan(severidad.x + severidad.width);
    expect((await pila.boundingBox())!.height).toBeLessThanOrEqual(height / 3);
    // A 900 px de alto la tarjeta completa al 200 % aún puede superar un tercio de la ventana.
    await page.setViewportSize({ width: 1440, height: 1200 });
    await expect(ver).toBeHidden();
    await expect(pila.getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.').first()).toBeVisible();
  });
}
