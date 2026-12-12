import { expect, test, type Page } from '@playwright/test';
import { elegirRol } from './fixtures/rol.js';

async function rolActivo(page: Page, nombre: string) {
  await expect(page.getByRole('banner').getByRole('button', { name: nombre, exact: true })).toBeVisible();
}

const capturas = process.env.CAPTURAS_INSPECCION;

// El contenido desplaza dentro de `main` en móvil: el desborde se mide ahí y en el documento.
async function sinDesborde(page: Page, ancho: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(ancho);
  const contenido = await page.getByRole('main').evaluate((main) => ({ scroll: main.scrollWidth, visible: main.clientWidth }));
  expect(contenido.scroll).toBeLessThanOrEqual(contenido.visible);
}
async function capturar(page: Page, nombre: string) {
  if (!capturas) return;
  await page.waitForFunction(() => document.getAnimations().every((animacion) => animacion.playState !== 'running'));
  await page.screenshot({ path: `${capturas}/${nombre}.png` });
}

const INTERVENCION = '6f1c2a8e-4b7d-4c3e-9a51-2d8f0b7c6e43';

// Doble de red del registro común (C-SYNC, TMP-39): proyección, subida de evidencias y acuse con la forma de api-v2.
// Como `registro-v2.ts`, rechaza con 409 VERSION_DESACTUALIZADA una base distinta de la versión vigente y guarda
// cada respuesta con su autor. El registro real se prueba en apps/api/test/inspeccion-registro.test.ts.
// `page.route` contesta aunque el contexto esté sin red: el doble corta la conexión cuando la prueba la quita.
async function dobleDelRegistro(page: Page, cambios: Record<string, unknown> = {}) {
  const recibidos: string[] = [];
  const datosRecibidos: Record<string, unknown>[] = [];
  const autores: string[] = [];
  const rechazos: number[] = [];
  const subidas: string[] = [];
  const red = { conectada: true };
  const demo = { ...await (await page.request.get('/api/v2/intervenciones/demo', { headers: { 'X-Actor-Id': 'supervisor' } })).json() as Record<string, unknown>, ...cambios };
  const registro = { version: Number(demo.version), respuestas: [] as Record<string, unknown>[], hallazgos: [...demo.hallazgos as Record<string, unknown>[]] };
  await page.route(`**/api/v2/intervenciones/${INTERVENCION}`, (ruta) => (red.conectada
    ? ruta.fulfill({ json: { ...demo, id: INTERVENCION, version: registro.version, respuestas: registro.respuestas, hallazgos: registro.hallazgos } })
    : ruta.abort('internetdisconnected')));
  await page.route(`**/api/v2/intervenciones/${INTERVENCION}/evidencias/*`, async (ruta) => {
    if (!red.conectada) return ruta.abort('internetdisconnected');
    subidas.push(ruta.request().url());
    await ruta.fulfill({ status: 201, json: { sha256: ruta.request().url().split('/').at(-1), bytes: ruta.request().postDataBuffer()?.byteLength ?? 0 } });
  });
  await page.route('**/api/v2/eventos', async (ruta) => {
    if (!red.conectada) return ruta.abort('internetdisconnected');
    if (ruta.request().method() !== 'POST') return ruta.fallback();
    const cabeceras = ruta.request().headers();
    const { id, dispositivoId, intervencionId, versionBase, capturadoEnDispositivo, tipo, datos } = ruta.request().postDataJSON() as Record<string, unknown> & { id: string; versionBase: number; datos: Record<string, unknown> };
    const duplicado = recibidos.includes(id);
    if (!duplicado && versionBase !== registro.version) {
      rechazos.push(versionBase);
      return ruta.fulfill({ status: 409, json: {
        error: { codigo: 'VERSION_DESACTUALIZADA', mensaje: 'La intervención cambió. Revisa la versión actual.', detalles: { intervencionId, versionActual: registro.version, ultimoSeq: String(recibidos.length) } },
        peticionId: crypto.randomUUID(),
      } });
    }
    if (!duplicado) {
      recibidos.push(id);
      datosRecibidos.push(datos);
      autores.push(cabeceras['x-actor-id']!);
      registro.version++;
      if (tipo === 'respuesta-checklist') registro.respuestas.push({ orden: datos.orden, valor: datos.valor, actorId: cabeceras['x-actor-id'], eventoId: id });
      // Como la proyección de C-SYNC, el hallazgo queda sin autor: la pantalla no puede atribuirlo por la proyección.
      if (tipo === 'hallazgo-registrado') registro.hallazgos.push({ ...datos, abierto: true });
    }
    await ruta.fulfill({
      status: duplicado ? 200 : 201,
      json: {
        duplicado,
        evento: {
          id, seq: String(recibidos.indexOf(id) + 1), esquema: 2, intervencionId, version: versionBase + 1,
          dispositivoId, capturadoEnDispositivo, sincronizadoEnServidor: new Date().toISOString(), tipo, datos,
          actor: { id: cabeceras['x-actor-id'], rol: cabeceras['x-actor-id'] }, revisionPermisos: cabeceras['x-revision-permisos'] ?? 'sin-sesion',
          avisos: [], importacionId: null,
        },
      },
    });
  });
  const cambiarRed = async (conectada: boolean) => {
    red.conectada = conectada;
    await page.context().setOffline(!conectada);
  };
  return { recibidos, datosRecibidos, autores, rechazos, subidas, cambiarRed };
}

async function fotoSintetica(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const lienzo = document.createElement('canvas');
    lienzo.width = 1200;
    lienzo.height = 900;
    const contexto = lienzo.getContext('2d')!;
    contexto.fillStyle = '#3b4248';
    contexto.fillRect(0, 0, 1200, 900);
    contexto.fillStyle = '#8a7f6a';
    contexto.fillRect(380, 260, 440, 380);
    contexto.fillStyle = '#ebe6da';
    contexto.font = '48px sans-serif';
    contexto.fillText('Foto sintética', 420, 160);
    return lienzo.toDataURL('image/png').split(',')[1]!;
  });
  return Buffer.from(base64, 'base64');
}

test('inspección en Modo Túnel sin red: recibo en el teléfono, cola y acuse del supervisor al reconectar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { recibidos, rechazos, subidas, cambiarRed } = await dobleDelRegistro(page);

  await page.goto(`/inspeccion/${INTERVENCION}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Inspección IOT-S-003' })).toBeVisible();
  await expect(page.getByText('Datos inventados')).toBeVisible();
  await page.getByRole('button', { name: 'Modo túnel' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
  await page.evaluate(() => navigator.serviceWorker.ready);

  const punto = page.getByRole('article');
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Presión de descarga de la bomba 1 (bar)');
  await expect(punto.getByText('entre 2,5 y 3,5 bar')).toBeVisible();
  await expect(punto.getByText('Punto crítico')).toBeVisible();
  const campoMedida = punto.getByRole('textbox', { name: 'Medida en bar' });
  expect((await campoMedida.boundingBox())!.height).toBeGreaterThanOrEqual(64);
  for (const nombre of ['Guardar medida', 'No aplica']) {
    const caja = await punto.getByRole('button', { name: new RegExp(`^${nombre}\\b`) }).boundingBox();
    expect(caja!.height).toBeGreaterThanOrEqual(56);
  }
  await sinDesborde(page, 390);
  await campoMedida.fill('3,9');
  await expect(punto.getByText('Fuera del rango del plan: al guardar se abre el hallazgo.')).toBeVisible();
  await sinDesborde(page, 390);
  await capturar(page, '390-1-punto-tunel');
  await campoMedida.fill('');

  await cambiarRed(false);
  const pildora = page.locator('.indicador-red');
  await expect(pildora).toHaveAccessibleName(/^Sin red\./);
  await campoMedida.fill('3,1');
  await expect(punto.getByText('Dentro del rango del plan.')).toBeVisible();
  await punto.getByRole('button', { name: 'Guardar medida' }).click();
  const recibo = page.getByRole('status').filter({ hasText: 'Guardado en este teléfono' });
  await expect(recibo).toContainText(/evt-[0-9a-f]{8}/);
  await expect(recibo).toContainText(/\d{2}:\d{2}:\d{2}/);
  await expect(recibo).toContainText('hora del dispositivo');
  await expect(pildora).toHaveText('Sin red · 1 en cola');
  await expect(pildora).toHaveAccessibleName('Sin red · 1 en cola. 1 captura guardada en este teléfono. Abrir la cola.');
  await expect(punto.getByText('Medida guardada:')).toContainText('3,1 bar · Cumple');

  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Arranque automático por flotador');
  await expect(punto.getByRole('heading', { level: 2 })).toBeFocused();
  await page.keyboard.press('2');
  await expect(punto.getByRole('heading', { name: 'Hallazgo en este punto' })).toBeVisible();
  // P2-2 (TMP-52): el foco entra en el panel y el Tab siguiente sigue dentro de la tarea, no en la barra de rol.
  await expect(punto.getByRole('heading', { name: 'Hallazgo en este punto' })).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.panel-campo')))).toBe(true);
  await expect(punto.getByText('Severidad crítica: es un punto crítico del plan.')).toBeVisible();
  const guardarHallazgo = page.getByRole('button', { name: 'Guardar hallazgo' });
  await guardarHallazgo.press('Enter');
  const entradaFoto = page.locator('input[type="file"][capture="environment"]');
  await expect(entradaFoto).toBeFocused();
  await expect(entradaFoto).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('alert').filter({ hasText: 'Falta la foto del hallazgo crítico.' })).toBeVisible();

  await page.locator('input[type="file"][capture="environment"]').setInputFiles({
    name: 'foto-sintetica.png', mimeType: 'image/png', buffer: await fotoSintetica(page),
  });
  await expect(page.getByRole('figure')).toContainText('1200 × 900 px');
  await expect(page.getByRole('figure')).toContainText(/SHA-256 [0-9a-f]{12}/);
  await sinDesborde(page, 390);
  await page.getByLabel('Nota (opcional)').fill('No arranca al subir el flotador');
  await page.getByRole('figure').scrollIntoViewIfNeeded();
  await capturar(page, '390-2-hallazgo-con-foto');
  await guardarHallazgo.click();
  await expect(page.getByText('Hallazgo crítico registrado en este punto')).toBeVisible();
  await expect(page.getByText('2 de 6 respondidos · 1 crítico abierto')).toBeVisible();
  await expect(pildora).toHaveText('Sin red · 3 en cola');
  await page.getByRole('status').filter({ hasText: 'Guardado en este teléfono' }).scrollIntoViewIfNeeded();
  await capturar(page, '390-3-recibo-sin-red');

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Inspección IOT-S-003' })).toBeVisible();
  // La recarga no saca de Túnel (TMP-52 P2-3).
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
  await expect(page.getByText(/^Copia del teléfono de las \d{2}:\d{2}$/)).toBeVisible();
  await expect(pildora).toHaveText('Sin red · 3 en cola');
  await expect(page.getByText('2 de 6 respondidos · 1 crítico abierto')).toBeVisible();

  await pildora.click();
  const cola = page.getByRole('dialog', { name: 'Cola de este teléfono' });
  await expect(cola.getByRole('listitem')).toHaveCount(3);
  await expect(cola.getByRole('listitem').first()).toContainText('Punto 2 · No cumple');
  await expect(cola.getByRole('listitem').nth(1)).toContainText('Punto 2 · Hallazgo crítico · con foto');
  await expect(cola.getByRole('listitem').nth(2)).toContainText('Punto 1 · Medida 3,1 · Cumple');
  await expect(cola.getByRole('listitem').first()).toContainText('En cola en este teléfono');
  await capturar(page, '390-4-cola-sin-red');
  await cola.getByRole('button', { name: 'Cerrar' }).click();

  expect(recibidos).toEqual([]);
  await cambiarRed(true);
  await expect(pildora).toHaveText('Con red · al día');
  await expect(page.getByRole('status').filter({ hasText: /^Todo enviado \d{2}:\d{2} · 3 cambios, sin duplicados$/ })).toBeVisible();
  await expect(page.getByText(/^Copia del teléfono/)).toHaveCount(0);
  expect(recibidos).toHaveLength(3);
  expect(new Set(recibidos).size).toBe(3);
  expect(subidas).toHaveLength(1);

  await pildora.click();
  await expect(cola.getByRole('listitem').filter({ hasText: 'Recibido en el servidor' })).toHaveCount(3);
  await cola.getByRole('button', { name: 'Cerrar' }).click();

  await punto.getByRole('button', { name: /^Cumple\b/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recibido en el servidor' })).toContainText('hora del servidor');
  await page.getByRole('status').filter({ hasText: 'Recibido en el servidor' }).scrollIntoViewIfNeeded();
  await capturar(page, '390-5-recibido-por-el-supervisor');
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.getByRole('button', { name: 'Modo túnel' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-modo', 'tunel');
  await capturar(page, '1280-1-planificacion-recibido');
  await page.getByRole('button', { name: 'Modo túnel' }).click();
  await capturar(page, '1280-2-tunel-recibido');
  expect(recibidos).toHaveLength(4);

  // P1-1 (TMP-52): otra respuesta después del acuse, sin otro cliente escribiendo, recibe un nuevo 201.
  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Válvula de retención sin fugas');
  await punto.getByRole('button', { name: /^Cumple\b/ }).click();
  await expect(pildora).toHaveText('Con red · al día');
  await expect(page.getByRole('status').filter({ hasText: 'Recibido en el servidor' })).toBeVisible();
  // La cola puede enviar el último evento justo después de que la píldora diga «al día».
  await expect.poll(() => recibidos.length).toBe(5);
  expect(rechazos).toEqual([]);
});

test('el supervisor responde con su propia serie aunque el mantenedor ya respondió el mismo punto', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { recibidos, autores, rechazos } = await dobleDelRegistro(page);
  await page.goto(`/inspeccion/${INTERVENCION}`);
  await elegirRol(page, 'Mantenedor');
  const punto = page.getByRole('article');
  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Arranque automático por flotador');
  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await punto.getByRole('button', { name: /^Cumple\b/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recibido en el servidor' })).toBeVisible();
  expect(recibidos).toHaveLength(1);

  await elegirRol(page, 'Supervisor');
  await expect(page.getByText('0 de 6 respondidos', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Motor sin ruido ni vibración anómala');
  await expect(punto.getByText('Mantenedor respondió: Cumple')).toBeVisible();
  const cumple = punto.getByRole('button', { name: /^Cumple\b/ });
  await expect(cumple).toHaveAttribute('aria-pressed', 'false');
  await cumple.click();
  await expect(page.getByRole('status').filter({ hasText: 'Recibido en el servidor' })).toBeVisible();
  await expect(cumple).toHaveAttribute('aria-pressed', 'true');
  expect(recibidos).toHaveLength(2);
  expect(autores).toEqual(['mantenedor', 'supervisor']);
  expect(rechazos).toEqual([]);
});

test('el chip de Inspección comparte la falta de respuesta de la cabecera con la cola vacía', async ({ page }) => {
  const { cambiarRed } = await dobleDelRegistro(page);
  let caida = false;
  await page.route('**/api/v2/eventos?*', (ruta) => caida ? ruta.abort('connectionrefused') : ruta.fallback());
  await page.goto(`/inspeccion/${INTERVENCION}`);
  const cabecera = page.locator('.estado-sincronizacion__boton');
  const chip = page.locator('.indicador-red');
  await expect(cabecera).toHaveAccessibleName('Sincronización: Sincronizado');
  await expect(chip).toHaveText('Con red · al día');
  caida = true;
  await expect(cabecera).toHaveAttribute('title', 'Sin respuesta');
  await expect(chip).toHaveAccessibleName(/Sin respuesta del servidor/);
  await cambiarRed(false);
  await expect(chip).toHaveText('Sin red');
  caida = false;
  await cambiarRed(true);
  await expect(cabecera).toHaveAccessibleName('Sincronización: Sincronizado', { timeout: 2_900 });
  await expect(chip).toHaveText('Con red · al día');
});

test('el chip indica un fallo de lectura de la cola local', async ({ page }) => {
  await dobleDelRegistro(page);
  await page.goto(`/inspeccion/${INTERVENCION}`);
  const chip = page.locator('.indicador-red');
  await expect(chip).toHaveText('Con red · al día');
  await page.evaluate(() => {
    const getAll = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === 'outbox') throw new DOMException('Fallo de lectura simulado', 'UnknownError');
      return getAll.apply(this, args);
    };
  });
  await expect(chip).toHaveText('No se pudo leer la cola');
  await expect(chip).toHaveAccessibleName('No se pudo leer la cola. Abrir la cola.');
});

// P1-2 r2 (TMP-52): la nota «No aplica» del mantenedor es un antecedente para el supervisor, no su elección.
test('tras guardar «No aplica» como mantenedor, el supervisor la ve como antecedente y responde con su serie', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { recibidos, autores, rechazos } = await dobleDelRegistro(page);
  await page.goto(`/inspeccion/${INTERVENCION}`);
  await elegirRol(page, 'Mantenedor');
  const punto = page.getByRole('article');
  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Arranque automático por flotador');
  await punto.getByRole('button', { name: /^No aplica\b/ }).click();
  await punto.getByRole('textbox', { name: 'Nota' }).fill('Flotador retirado para mantenimiento');
  await punto.getByRole('button', { name: 'Guardar observación' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recibido en el servidor' })).toBeVisible();
  await expect(punto.getByRole('button', { name: /^No aplica\b/ })).toHaveAttribute('aria-pressed', 'true');
  expect(recibidos).toHaveLength(1);

  await elegirRol(page, 'Supervisor');
  await expect(page.getByText('0 de 6 respondidos · sin críticos abiertos')).toBeVisible();
  // La nota ajena no hace saltar el punto al reanudar: el supervisor empieza por el primero.
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Presión de descarga de la bomba 1 (bar)');
  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Arranque automático por flotador');
  const noAplica = punto.getByRole('button', { name: /^No aplica\b/ });
  await expect(noAplica).toHaveAttribute('aria-pressed', 'false');
  await expect(punto.getByText('Antecedente compartido: hay una nota «No aplica» (Flotador retirado para mantenimiento) que no se guardó con tu rol en este teléfono. No cuenta como tu respuesta.')).toBeVisible();
  await expect(punto.getByText(/Nota de «No aplica» guardada/)).toHaveCount(0);
  const cumple = punto.getByRole('button', { name: /^Cumple\b/ });
  await cumple.click();
  await expect(cumple).toHaveAttribute('aria-pressed', 'true');
  await expect(noAplica).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('status').filter({ hasText: 'Recibido en el servidor' })).toBeVisible();
  expect(autores).toEqual(['mantenedor', 'supervisor']);
  expect(rechazos).toEqual([]);
});

test('el operador consulta la inspección sin poder responder', async ({ page }) => {
  await dobleDelRegistro(page);
  await page.goto(`/inspeccion/${INTERVENCION}`);
  await elegirRol(page, 'Operador');
  await expect(page.getByText('El operador consulta la inspección; la registran el mantenedor o el supervisor.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Cumple\b/ })).toHaveCount(0);
});

test('sin copia guardada y sin red, la pantalla pide abrirla con red antes de bajar', async ({ page, context }) => {
  await page.goto('/noche');
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  // La PWA está en caché. Esta ficha de Inspección todavía no se ha abierto.
  await page.goto(`/inspeccion/${INTERVENCION}`);
  await expect(page.getByRole('heading', { name: 'Sin lista de chequeo en este teléfono' })).toBeVisible();
  await expect(page.getByText('Ábrela una vez con red antes de bajar al túnel.')).toBeVisible();
});

test('Modo Túnel a 320 px no desborda y deja el indicador de red y las respuestas dentro de la pantalla', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await dobleDelRegistro(page);
  await page.goto(`/inspeccion/${INTERVENCION}`);
  await page.getByRole('button', { name: 'Modo túnel' }).click();
  await expect(page.getByRole('article').getByRole('heading', { level: 2 })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await expect(page.getByRole('article').getByRole('heading', { level: 2 })).toHaveText('Motor sin ruido ni vibración anómala');
  await page.getByRole('button', { name: /^No cumple\b/ }).click();
  await expect(page.getByRole('heading', { name: 'Hallazgo en este punto' })).toBeVisible();
  await sinDesborde(page, 320);
  const pildora = await page.locator('.indicador-red').boundingBox();
  expect(pildora!.x + pildora!.width).toBeLessThanOrEqual(320);
  for (const nombre of ['Menor', 'Mayor', 'Crítica']) {
    const caja = await page.getByRole('radio', { name: nombre }).boundingBox();
    expect(caja!.height).toBeGreaterThanOrEqual(56);
    expect(caja!.x + caja!.width).toBeLessThanOrEqual(320);
  }
  const foto = await page.locator('label.boton-foto').boundingBox();
  expect(foto!.height).toBeGreaterThanOrEqual(64);
  await page.getByRole('button', { name: 'Volver al punto' }).click();
  await expect(page.getByRole('article').getByRole('heading', { level: 2 })).toBeFocused();
});

// P1-4 (TMP-52): al abrir el punto en Túnel, la acción queda en la primera vista, encima del dock y sin tapar el
// título ni el campo con foco. A 320 × 640 la carcasa cede el selector de rol simulado (style.css, Túnel a poca altura).
async function cajaVisible(page: Page, nombre: string) {
  const boton = page.getByRole('article').getByRole('button', { name: nombre });
  const caja = (await boton.boundingBox())!;
  // El centro recibe el toque: nada (dock, franja ajena) lo tapa.
  const tocado = await boton.evaluate((elemento, { x, y }) => elemento.contains(document.elementFromPoint(x, y)), { x: caja.x + caja.width / 2, y: caja.y + caja.height / 2 });
  expect(tocado).toBe(true);
  return caja;
}

for (const [ancho, alto] of [[390, 844], [320, 640]] as const) {
  test(`a ${ancho} × ${alto} en Modo Túnel, «Guardar medida» está en la primera vista y no tapa el campo con foco`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await dobleDelRegistro(page);
    await page.goto(`/inspeccion/${INTERVENCION}`);
    await page.getByRole('button', { name: 'Modo túnel' }).click();
    const punto = page.getByRole('article');
    await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Presión de descarga de la bomba 1 (bar)');
    await page.evaluate(async () => { await document.fonts.ready; });
    await page.waitForFunction(() => document.getAnimations().every((animacion) => animacion.playState !== 'running'));
    const dock = (await page.getByRole('navigation', { name: 'Principal' }).boundingBox())!;
    const guardar = await cajaVisible(page, 'Guardar medida');
    expect(guardar.y).toBeGreaterThanOrEqual(0);
    expect(guardar.y + guardar.height).toBeLessThanOrEqual(dock.y);
    expect(guardar.height).toBeGreaterThanOrEqual(56);
    const titulo = (await punto.getByRole('heading', { level: 2 }).boundingBox())!;
    expect(titulo.y).toBeGreaterThanOrEqual(0);
    expect(titulo.y + titulo.height).toBeLessThanOrEqual(guardar.y);
    await sinDesborde(page, ancho);
    await capturar(page, `${ancho}x${alto}-primera-vista-tunel`);
    // Con el teclado, el campo de la medida queda visible por encima de la franja.
    const campo = punto.getByRole('textbox', { name: 'Medida en bar' });
    await campo.focus();
    await expect(campo).toBeFocused();
    // Primero se aplica el scroll nativo y en el siguiente cuadro se corrige contra la franja real.
    const geometria = await campo.evaluate(async (entrada) => {
      await new Promise<void>((resolver) => requestAnimationFrame(() => requestAnimationFrame(() => resolver())));
      const campo = entrada.getBoundingClientRect();
      const franja = entrada.closest('.punto')!.querySelector('.accion-fija')!.getBoundingClientRect();
      return { arriba: campo.top, abajo: campo.bottom, franja: franja.top, altoFranja: franja.height,
        reserva: parseFloat(getComputedStyle(entrada).scrollMarginBlockEnd) };
    });
    expect(geometria.reserva).toBeGreaterThanOrEqual(geometria.altoFranja);
    expect(geometria.abajo).toBeLessThanOrEqual(geometria.franja + 1);
    expect(geometria.arriba).toBeGreaterThanOrEqual(-1);
  });
}

// P1-4 (TMP-52): con el texto al 200 % la acción no cabe en la primera vista, pero el campo con foco no queda tapado
// por la franja ni por el dock, la acción se alcanza y nada desborda a lo ancho.
test('a 320 × 640 en Modo Túnel con el texto al 200 %, el campo con foco y «Guardar medida» quedan a la vista', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await dobleDelRegistro(page);
  await page.goto(`/inspeccion/${INTERVENCION}`);
  await page.getByRole('button', { name: 'Modo túnel' }).click();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  const punto = page.getByRole('article');
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Presión de descarga de la bomba 1 (bar)');
  await sinDesborde(page, 320);
  const campo = punto.getByRole('textbox', { name: 'Medida en bar' });
  await page.keyboard.press('Tab');
  await campo.focus();
  await page.waitForFunction(() => document.getAnimations().every((animacion) => animacion.playState !== 'running'));
  const caja = (await campo.boundingBox())!;
  const franja = await cajaVisible(page, 'Guardar medida');
  const dock = (await page.getByRole('navigation', { name: 'Principal' }).boundingBox())!;
  expect(caja.y).toBeGreaterThanOrEqual(-1);
  expect(caja.y + caja.height).toBeLessThanOrEqual(franja.y + 1);
  expect(franja.y + franja.height).toBeLessThanOrEqual(dock.y);
});

// P2-8 (TMP-52): el ítem de texto pide su resultado escrito; «Cumple» ya no se guarda como literal.
test('un punto de texto guarda el resultado que pide el plan y lo muestra al volver', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { datosRecibidos } = await dobleDelRegistro(page, {
    checklist: [{ codigoActividad: 'ACT-S-PRUEBA', orden: 1, item: 'Registrar el resultado de la prueba', tipoRespuesta: 'texto', critico: false }],
  });
  await page.goto(`/inspeccion/${INTERVENCION}`);
  const punto = page.getByRole('article');
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Registrar el resultado de la prueba');
  await expect(punto.getByRole('button', { name: /^Cumple\b/ })).toHaveCount(0);
  const guardar = punto.getByRole('button', { name: 'Guardar resultado' });
  await guardar.press('Enter');
  const resultado = punto.getByRole('textbox', { name: 'Resultado' });
  await expect(resultado).toBeFocused();
  await expect(resultado).toHaveAttribute('aria-invalid', 'true');
  await resultado.fill('Presión estable a 3 bar durante 5 min');
  await guardar.click();
  await expect(page.getByRole('status').filter({ hasText: 'Recibido en el servidor' })).toBeVisible();
  await expect(punto.getByText('Resultado guardado:')).toContainText('Presión estable a 3 bar durante 5 min');
  await expect(page.getByText('1 de 1 respondidos', { exact: false })).toBeVisible();
  expect(datosRecibidos).toEqual([{ orden: 1, valor: 'Presión estable a 3 bar durante 5 min' }]);
});

// P2-3 (TMP-52): una recarga no borra el hallazgo a medias: nota, severidad y foto vuelven como borrador local, y la
// carcasa conserva el rol simulado y el Modo Túnel, así el mantenedor recupera su borrador sin rehacer el contexto.
test('un mantenedor en Túnel recarga sin red y recupera rol, modo, nota y foto; el borrador se descarta al volver al punto', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { recibidos, cambiarRed } = await dobleDelRegistro(page);
  await page.goto(`/inspeccion/${INTERVENCION}`);
  await elegirRol(page, 'Mantenedor');
  await page.getByRole('button', { name: 'Modo túnel' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
  const punto = page.getByRole('article');
  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Arranque automático por flotador');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await cambiarRed(false);
  await punto.getByRole('button', { name: /^No cumple\b/ }).click();
  await page.locator('input[type="file"][capture="environment"]').setInputFiles({
    name: 'foto-sintetica.png', mimeType: 'image/png', buffer: await fotoSintetica(page),
  });
  await expect(page.getByRole('figure')).toContainText('1200 × 900 px');
  await page.getByLabel('Nota (opcional)').fill('No arranca al subir el flotador');
  await expect(punto.getByText(/^Borrador guardado en este teléfono/)).toBeVisible();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
  await rolActivo(page, 'Mantenedor');
  await expect(page.getByRole('button', { name: 'Modo túnel' })).toHaveAttribute('aria-pressed', 'true');
  await expect(punto.getByRole('heading', { name: 'Hallazgo en este punto' })).toBeVisible();
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Arranque automático por flotador');
  await expect(page.getByLabel('Nota (opcional)')).toHaveValue('No arranca al subir el flotador');
  await expect(page.getByRole('figure')).toContainText('1200 × 900 px');
  await expect(punto.getByText(/^Borrador guardado en este teléfono/)).toBeVisible();

  await page.getByRole('button', { name: 'Volver al punto' }).click();
  await page.reload();
  await expect(punto.getByRole('heading', { level: 2 })).toBeVisible();
  await expect(punto.getByRole('heading', { name: 'Hallazgo en este punto' })).toHaveCount(0);
  expect(recibidos).toEqual([]);
});

// P2-6 (TMP-52): la ruta `demo` es un ensayo de solo lectura; no ofrece guardar ni responde a los atajos.
test('la ruta demo es un ensayo de solo lectura sin «Guardar medida»', async ({ page }) => {
  await page.goto('/inspeccion/demo');
  await expect(page.getByRole('heading', { level: 1, name: /^Inspección/ })).toBeFocused();
  await elegirRol(page, 'Mantenedor');
  const punto = page.getByRole('article');
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Presión de descarga de la bomba 1 (bar)');
  await expect(punto.getByText(/^Ensayo de solo lectura/)).toBeVisible();
  await expect(punto.getByRole('link', { name: 'Trabajos' })).toHaveAttribute('href', '/trabajos');
  await expect(punto.getByRole('button', { name: 'Guardar medida' })).toHaveCount(0);
  await expect(punto.getByRole('button', { name: /^No aplica\b/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Siguiente punto' }).click();
  await expect(punto.getByRole('heading', { level: 2 })).toHaveText('Arranque automático por flotador');
  await expect(punto.getByRole('button', { name: /^Cumple\b/ })).toHaveCount(0);
  await page.keyboard.press('1');
  await expect(page.getByRole('status').filter({ hasText: 'Guardado en este teléfono' })).toHaveCount(0);
  await expect(page.locator('.indicador-red')).not.toContainText('en cola');
});

test('un rol simulado guardado que no existe vuelve al supervisor', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('ventana-segura:rol-simulado', 'administrador'));
  await page.goto('/inspeccion/demo');
  await rolActivo(page, 'Supervisor');
  await expect(page.locator('html')).not.toHaveAttribute('data-modo', 'tunel');
});
