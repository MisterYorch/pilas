import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { expect, test, type Page } from '@playwright/test';
import { Hono } from 'hono';
import { prepararAvisos } from '../../api/test/avisos.fixture.js';
import { zonaSintetica } from '../../api/test/catalogo-sincronizacion.js';
import { comprobarFecha, escribirFecha } from './fixtures/fecha-segmentada.js';

const fecha = '2026-12-09';
const actividad = 'Revisión imprevista de la señal de prueba';

const prueba = test.extend<{ origen: string; nocheSala: string | undefined }>({
  nocheSala: [undefined, { option: true }],
  origen: async ({ page, nocheSala }, use) => {
    // La API lee PILAS_NOCHE_DEMO al crearse: así se levanta una sala con `--noche` fija.
    const anterior = process.env.PILAS_NOCHE_DEMO;
    if (nocheSala) process.env.PILAS_NOCHE_DEMO = nocheSala;
    let datos: ReturnType<typeof prepararAvisos>;
    try {
      datos = prepararAvisos();
    } finally {
      if (anterior === undefined) delete process.env.PILAS_NOCHE_DEMO;
      else process.env.PILAS_NOCHE_DEMO = anterior;
    }
    const dist = new URL('../dist/', import.meta.url);
    const app = new Hono().route('/api', datos.app)
      .use('*', serveStatic({ root: fileURLToPath(dist) }))
      .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
    const servidor = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
    try {
      if (!servidor.listening) await once(servidor, 'listening');
      const direccion = servidor.address();
      if (!direccion || typeof direccion === 'string') throw new Error('Falta el puerto de la prueba.');
      await use(`http://127.0.0.1:${direccion.port}`);
    } finally {
      await page.close();
      await new Promise<void>((resolver) => servidor.close(() => resolver()));
      datos.db.close();
    }
  },
});

prueba.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

function segmentos(page: Page, nombre: string) {
  return page.getByRole('group', { name: nombre, exact: true }).getByRole('spinbutton');
}

async function escribir(page: Page, nombre: string, valor: string) {
  if (valor.includes('-')) {
    await escribirFecha(page.getByRole('group', { name: nombre, exact: true }), valor);
    return;
  }
  const primero = segmentos(page, nombre).first();
  await primero.focus();
  await primero.press('ControlOrMeta+a');
  await page.keyboard.type(valor.replace(':', ''));
}

async function completar(page: Page, horas = true, fechasManuales = true) {
  await page.getByLabel('Empresa', { exact: true }).fill('CAF');
  await page.getByLabel('Sistema', { exact: true }).fill('Señalización sintética');
  await page.getByLabel('Zona o estación').selectOption(zonaSintetica);
  await page.getByLabel('Vía', { exact: true }).selectOption('1');
  if (fechasManuales) {
    await escribir(page, 'Fecha de inicio', fecha);
    await escribir(page, 'Fecha de fin', fecha);
  }
  if (horas) {
    await escribir(page, 'Hora de inicio', '23:30');
    await escribir(page, 'Hora de fin', '23:50');
  }
  await page.getByLabel('Actividad del plan').fill(actividad);
  await page.getByLabel('Riesgo del plan').selectOption('alta');
  await page.getByLabel('Responsable').fill('Cuadrilla ficticia');
}

async function verFicha(page: Page) {
  await expect(page).toHaveURL(/\/trabajo\/[0-9a-f-]{36}\?/);
  await expect(page.getByRole('heading', { name: actividad, level: 1 })).toBeVisible();
}

// TMP-168: de las 14:00 del 10 a las 09:00 del 11 (ensayos y demo), la noche por defecto es la del 10.
for (const caso of [
  { reloj: '2026-12-10T14:00:00-05:00', inicio: '23:30', fin: '02:00', fechaInicio: '2026-12-10' },
  { reloj: '2026-12-10T22:00:00-05:00', inicio: '01:30', fin: '04:00', fechaInicio: '2026-12-11' },
  { reloj: '2026-12-10T23:30:00-05:00', inicio: '23:30', fin: '02:00', fechaInicio: '2026-12-10' },
  { reloj: '2026-12-11T00:30:00-05:00', inicio: '01:30', fin: '04:00', fechaInicio: '2026-12-11' },
  { reloj: '2026-12-11T03:00:00-05:00', inicio: '23:30', fin: '02:00', fechaInicio: '2026-12-10' },
  { reloj: '2026-12-11T05:00:00-05:00', inicio: '01:30', fin: '04:00', fechaInicio: '2026-12-11' },
  { reloj: '2026-12-11T06:00:00-05:00', inicio: '23:30', fin: '02:00', fechaInicio: '2026-12-10' },
  { reloj: '2026-12-11T09:00:00-05:00', inicio: '01:30', fin: '04:00', fechaInicio: '2026-12-11' },
]) {
  prueba(`a las ${caso.reloj.slice(11, 16)} del ${caso.reloj.slice(8, 10)}, guarda ${caso.inicio}–${caso.fin} en la noche operativa del 10 de diciembre`, async ({ page, origen }) => {
    await page.clock.setFixedTime(new Date(caso.reloj));
    await page.goto(`${origen}/trabajo/nuevo`);
    await completar(page, false, false);
    await escribir(page, 'Hora de inicio', caso.inicio);
    await escribir(page, 'Hora de fin', caso.fin);
    await expect(segmentos(page, 'Hora de inicio')).toHaveCount(2);
    await comprobarFecha(page.getByRole('group', { name: 'Fecha de inicio', exact: true }), caso.fechaInicio);
    await comprobarFecha(page.getByRole('group', { name: 'Fecha de fin', exact: true }), '2026-12-11');
    await expect(page.getByText('Noche del jue 10 al vie 11', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Guardar trabajo' }).click();
    await verFicha(page);
    await expect(page).toHaveURL(/desde=2026-12-10&hasta=2026-12-11/);
    await expect(page.getByText(`${caso.inicio}–${caso.fin}`, { exact: true }).filter({ visible: true })).toBeVisible();
    await page.getByRole('link', { name: 'Todos', exact: true }).click();
    await expect(page.getByRole('link', { name: new RegExp(actividad) })).toBeVisible();
  });
}

prueba('con la noche de la sala, el alta propone esa noche aunque el reloj marque otra', async ({ page, origen }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T09:00:00-05:00'));
  await page.route('**/api/v2/sesion', async (ruta) => {
    const respuesta = await ruta.fetch();
    await ruta.fulfill({ response: respuesta, json: { ...await respuesta.json(), nocheDemo: '2026-12-08' } });
  });
  await page.goto(`${origen}/trabajo/nuevo`);
  await escribir(page, 'Hora de inicio', '23:30');
  await expect(page.getByText('Noche del mar 8 al mié 9', { exact: true })).toBeVisible();
  await comprobarFecha(page.getByRole('group', { name: 'Fecha de inicio', exact: true }), '2026-12-08');
});

prueba.describe('sala con la noche del 8', () => {
  prueba.use({ nocheSala: '2026-12-08' });

  // TMP-168 r2 (P2-2): la noche de la sala viaja con la sesión guardada; al recargar sin API, Tablero y alta siguen en el 8.
  prueba('tras calentar Tablero y alta, sin API y al recargar, los dos siguen en la noche de la sala', async ({ page, origen }) => {
    await page.clock.setFixedTime(new Date('2026-12-11T09:00:00-05:00'));
    const tablero = page.waitForResponse((respuesta) => new URL(respuesta.url()).pathname === '/api/v2/tablero');
    await page.goto(`${origen}/trabajos`);
    expect(await (await tablero).json()).toMatchObject({ desde: '2026-12-08' });

    await page.goto(`${origen}/trabajo/nuevo`);
    await completar(page, false, false);
    await escribir(page, 'Hora de inicio', '23:30');
    await escribir(page, 'Hora de fin', '23:50');
    await expect(page.getByText('Noche del mar 8 al mié 9', { exact: true })).toBeVisible();
    await comprobarFecha(page.getByRole('group', { name: 'Fecha de inicio', exact: true }), '2026-12-08');
    await page.getByRole('button', { name: 'Guardar trabajo' }).click();
    await verFicha(page);
    await page.goto(`${origen}/trabajos`);
    const tarjeta = page.getByRole('link', { name: new RegExp(actividad) }).filter({ visible: true }).first();
    await expect(tarjeta).toBeVisible();

    // Se corta la API (la laptop sigue sirviendo la app) y se recarga.
    await page.route('**/api/**', (ruta) => ruta.abort('connectionrefused'));
    await page.reload();
    await expect(page.getByText(/^Sin conexión\. Copia guardada en este dispositivo/).filter({ visible: true }).first()).toBeVisible();
    await expect(tarjeta).toBeVisible();

    await page.goto(`${origen}/trabajo/nuevo`);
    await expect(page.getByRole('button', { name: 'Guardar trabajo' })).toBeVisible();
    await escribir(page, 'Hora de inicio', '23:30');
    await expect(page.getByText('Noche del mar 8 al mié 9', { exact: true })).toBeVisible();
    await comprobarFecha(page.getByRole('group', { name: 'Fecha de inicio', exact: true }), '2026-12-08');
  });
});

for (const width of [390, 1280]) {
  prueba.describe(`Alta rápida a ${width} px`, () => {
    prueba.use({ viewport: { width, height: 850 } });

    prueba('abre el formulario desde Importar y muestra el alta en la ficha y el tablero', async ({ page, origen }) => {
      await page.goto(`${origen}/importar`);
      const nuevo = page.getByRole('link', { name: 'Nuevo trabajo' });
      await expect(nuevo).toBeVisible();
      expect((await nuevo.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await nuevo.click();
      await completar(page);
      await page.getByRole('button', { name: 'Guardar trabajo' }).click();
      await verFicha(page);
      const titulo = page.getByRole('heading', { name: actividad, level: 1 });
      await expect(titulo).toBeFocused();
      await expect(titulo).toHaveAccessibleDescription('Trabajo guardado.');
      await expect(page.locator('.tb-ficha-ref')).toHaveText(/^MAN-[A-F0-9]{8}$/);
      await page.goto(`${origen}/trabajos?vista=tablero&seccion=todos&desde=${fecha}&hasta=2026-12-10`);
      await expect(page.getByRole('link', { name: new RegExp(actividad) })).toBeVisible();
    });

    prueba('anuncia datos incompletos e inconsistentes y enfoca el primer error', async ({ page, origen }) => {
      await page.clock.setFixedTime(new Date('2026-12-10T23:30:00-05:00'));
      await page.goto(`${origen}/trabajo/nuevo`);
      const empresa = page.getByLabel('Empresa', { exact: true });
      const guardar = page.getByRole('button', { name: 'Guardar trabajo' });
      await empresa.fill('Empresa Sintética');
      await page.getByLabel('Sistema', { exact: true }).focus();
      await expect(empresa).toHaveAccessibleDescription(/Advertencia.*La empresa no está en la lista./);
      await expect(page.locator('#alta-empresa-detalle [data-gravedad="advertencia"] svg')).toHaveCount(1);
      await empresa.fill('');
      await guardar.click();
      await expect(empresa).toBeFocused();
      await expect(empresa).toHaveAttribute('aria-invalid', 'true');
      await expect(empresa).toHaveAccessibleDescription('Error Falta un dato obligatorio. Completa este campo.');
      await expect(page.locator('#alta-empresa-detalle [data-gravedad="error"] svg')).toHaveCount(1);
      await expect(page.getByRole('alert')).toContainText('Revisa 7 campos');
      await completar(page);
      const fin = segmentos(page, 'Hora de fin').first();
      await escribir(page, 'Hora de fin', '22:30');
      await escribir(page, 'Fecha de fin', fecha);
      await guardar.click();
      await expect(fin).toBeFocused();
      await expect(fin).toHaveAccessibleDescription(/La hora de fin es anterior al inicio./);
      await expect(page).toHaveURL(/\/trabajo\/nuevo$/);
    });

    prueba('guarda sin red y sin horas, y abre la ficha al sincronizar', async ({ page, context, origen }) => {
      await page.goto(`${origen}/trabajo/nuevo`);
      await completar(page, false);
      await expect(segmentos(page, 'Hora de inicio').first()).toHaveAccessibleDescription(/Hora no consta./);
      await context.setOffline(true);
      await page.getByRole('button', { name: 'Guardar trabajo' }).click();
      await expect(page.getByText('En cola en este dispositivo', { exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Trabajo guardado', level: 1 })).toBeFocused();
      await context.setOffline(false);
      await verFicha(page);
      await expect(page.getByRole('heading', { name: actividad, level: 1 })).toBeFocused();
      await expect(page.getByText(/La hora no consta en el plan/)).toBeVisible();
    });

    prueba('muestra R01 en la ficha cuando otra empresa ocupa la misma vía y zona', async ({ page, request, origen }) => {
      const actor = { 'X-Actor-Id': 'supervisor' };
      const sesion = await request.get(`${origen}/api/v2/sesion`, { headers: actor });
      const { servidorId, revisionPermisos } = await sesion.json();
      const vecino = await request.post(`${origen}/api/v2/eventos`, {
        headers: { ...actor, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos },
        data: {
          id: randomUUID(), intervencionId: randomUUID(), dispositivoId: randomUUID(), versionBase: 0,
          capturadoEnDispositivo: new Date().toISOString(), tipo: 'intervencion-planificada',
          datos: { plan: { numeroOrden: 'SINT-CRUCE-114', empresa: 'Empresa Ficticia', descripcion: 'Cruce de prueba',
            tipo: 'mantenimiento', zona: zonaSintetica, via: '1',
            inicio: { fecha, hora: '23:20' }, fin: { fecha, hora: '23:45' },
            requiereCorteTraccion: true, requiereEnergia: false } },
        },
      });
      expect(vecino.status()).toBe(201);
      await page.goto(`${origen}/trabajo/nuevo`);
      await completar(page);
      await page.getByText('Tracción y energía (opcional)', { exact: true }).click();
      await page.getByLabel('¿Requiere energía?').selectOption('si');
      await page.getByRole('button', { name: 'Guardar trabajo' }).click();
      await verFicha(page);
      const conflictos = page.getByRole('region', { name: 'Conflictos' });
      await expect(conflictos.getByText('R01', { exact: true })).toBeVisible();
      await expect(conflictos.getByText('R02', { exact: true })).toBeVisible();
      await expect(conflictos.getByRole('link', { name: 'SINT-CRUCE-114' }).first()).toBeVisible();
    });
  });
}

prueba('con texto al 200 % en Túnel, el formulario cabe a 320 px y sus controles miden 56 px', async ({ page, origen }) => {
  await page.setViewportSize({ width: 320, height: 650 });
  await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
  await page.goto(`${origen}/trabajo/nuevo`);
  await expect(page.getByLabel('Zona o estación')).toBeEnabled();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  const form = page.getByRole('form', { name: 'Nuevo trabajo' });
  await expect(form).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const medidas = await form.locator('input:visible, select:visible, textarea:visible, button:visible').evaluateAll((controles) =>
    controles.map((control) => control.getBoundingClientRect().height));
  expect(Math.min(...medidas)).toBeGreaterThanOrEqual(56);
  const ventana = (await form.getByRole('group', { name: 'Ventana de trabajo' }).boundingBox())!;
  for (const nombre of ['Fecha de inicio', 'Fecha de fin']) {
    const control = (await form.getByRole('group', { name: nombre, exact: true }).boundingBox())!;
    expect(control.x).toBeGreaterThanOrEqual(ventana.x);
    expect(control.x + control.width).toBeLessThanOrEqual(ventana.x + ventana.width);
  }
});

prueba('pide completar una hora que se empezó a escribir y permite dejarla vacía', async ({ page, origen }) => {
  await page.goto(`${origen}/trabajo/nuevo`);
  await completar(page, false);
  const hora = segmentos(page, 'Hora de inicio').first();
  await expect(hora).toHaveAttribute('aria-valuetext', 'vacío');
  await hora.focus();
  await page.keyboard.type('23');
  const guardar = page.getByRole('button', { name: 'Guardar trabajo' });
  await guardar.click();
  await expect(page).toHaveURL(/\/trabajo\/nuevo$/);
  await expect(hora).toBeFocused();
  await expect(hora).toHaveAccessibleDescription(/Completa hora y minutos \(24 h\) o bórrala si no consta\./);
  await expect(hora).toHaveAttribute('aria-invalid', 'true');
  await hora.press('Delete');
  await guardar.click();
  await verFicha(page);
});

prueba('alinea los campos de fecha y hora con el resto del alta en escritorio', async ({ page, origen }) => {
  await page.goto(`${origen}/trabajo/nuevo`);
  const empresa = page.getByLabel('Empresa', { exact: true });
  await expect(empresa).toBeVisible();
  const altura = (await empresa.boundingBox())!.height;
  await expect(empresa).toHaveCSS('border-radius', '12px');
  for (const nombre of ['Fecha de inicio', 'Fecha de fin', 'Hora de inicio', 'Hora de fin']) {
    const campo = page.getByRole('group', { name: nombre, exact: true });
    expect((await campo.boundingBox())!.height).toBeCloseTo(altura, 0);
    await expect(campo).toHaveCSS('border-radius', '12px');
  }
});
