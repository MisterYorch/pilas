import { execFile, fork } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import { elegirRol } from './fixtures/rol.js';
import { nochePrueba } from './fixtures/asistente/datos.js';
import { escribirFecha } from './fixtures/fecha-segmentada.js';

const servidor = fileURLToPath(new URL('../../api/test/cumplimiento.servidor.ts', import.meta.url));
const leerCeldas = promisify(execFile);

async function conInformeSintetico(page: Page, probar: (api: ReturnType<typeof fork>) => Promise<void>, escenario?: 'tres-de-cuatro') {
  const api = fork(servidor, {
    execArgv: ['--import', 'tsx'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    env: { ...process.env, ESCENARIO_CUMPLIMIENTO: escenario },
  });
  try {
    const [puerto] = await Promise.race([
      once(api, 'message'),
      once(api, 'exit').then(([codigo]) => { throw new Error(`La API sintética terminó con código ${codigo}.`); }),
    ]);
    await page.route(/\/api\/v2\/(sesion|indicadores|exportar)(\?|$)/, async (ruta) => {
      const url = new URL(ruta.request().url());
      const respuesta = await ruta.fetch({ url: `http://127.0.0.1:${puerto}${url.pathname.slice(4)}${url.search}` });
      await ruta.fulfill({ response: respuesta });
    });
    await probar(api);
  } finally {
    // Suelta las consultas de sesión en vuelo antes de cerrar la API de prueba.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    if (api.connected) api.disconnect();
  }
}

const pregunta = 'De los trabajos que debían hacerse en este período, ¿cuántos quedaron aprobados con lo que exigíamos?';

test('la demo responde 3 de 4 y deja abrir los trabajos de cada cifra', async ({ page }) => {
  await conInformeSintetico(page, async () => {
    await page.goto('/cumplimiento?desde=2026-12-09&hasta=2026-12-11');
    await expect(page.getByRole('heading', { name: pregunta, exact: true })).toBeVisible();
    const resumen = page.getByRole('region', { name: pregunta });
    await expect(resumen.getByText('Aprobados / programados elegibles', { exact: true })).toBeVisible();
    await expect(resumen.getByText(/Se excluyen los trabajos cancelados y los que no tienen hora de inicio/)).toBeVisible();
    await expect(resumen.getByText(/Corte n.º 17/)).toBeVisible();
    const cifras = [
      ['3 de 4 aprobados · 75 %', ['0001', '0006', '0007']],
      ['4 programados elegibles', ['0001', '0002', '0006', '0007']],
      ['1 cancelado', ['0003']],
      ['1 sin aprobar', ['0002']],
      ['1 sin hora de inicio', ['0004']],
    ] as const;
    for (const [nombre, referencias] of cifras) {
      const cifra = resumen.getByRole('button', { name: nombre, exact: true });
      await expect(cifra).toBeVisible();
      await cifra.press('Enter');
      await expect(cifra).toHaveAttribute('aria-expanded', 'true');
      const trabajos = resumen.getByRole('list').getByRole('listitem');
      await expect(trabajos).toHaveCount(referencias.length);
      for (const [indice, referencia] of referencias.entries()) {
        await expect(trabajos.nth(indice)).toContainText(referencia);
        await expect(trabajos.nth(indice).getByRole('link')).toHaveAttribute('href', `/trabajo/${referencia}?desde=2026-12-08&hasta=2026-12-11`);
      }
      if (nombre === '1 sin aprobar') await expect(trabajos.first()).toContainText('Sin entregar');
      await cifra.press('Enter');
      await expect(cifra).toHaveAttribute('aria-expanded', 'false');
      await expect(trabajos).toHaveCount(0);
    }

    const filtro = page.getByRole('combobox', { name: 'Empresa', exact: true });
    await filtro.click();
    await page.getByRole('option', { name: 'Compañía Ejemplo' }).click();
    const cifraFiltrada = resumen.getByRole('button', { name: 'Compañía Ejemplo · 1 de 1 aprobado · 100 %', exact: true });
    await expect(cifraFiltrada).toBeVisible();
    expect((await filtro.boundingBox())!.y).toBeLessThan((await cifraFiltrada.boundingBox())!.y);
    await expect(resumen.getByText('En el Excel se incluyen todas las empresas y sistemas del corte. En total, 3 de 4 aprobados · 75 %.')).toBeVisible();
  }, 'tres-de-cuatro');
});

test('concilia cumplimiento, hallazgos y no conformidades con el Excel al mismo corte', async ({ page }) => {
  await conInformeSintetico(page, async (api) => {
    await page.route('**/api/noche?*', (ruta) => ruta.fulfill({ json: nochePrueba }));
    await page.goto('/cumplimiento');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir guía de Pilas', exact: true }).click();
    const guia = page.getByRole('dialog', { name: 'Guía de la noche' });
    const orden = guia.getByRole('textbox', { name: 'Orden' });
    await orden.fill('parte de la noche');
    await orden.press('Enter');
    const enlace = guia.getByRole('link', { name: 'Cumplimiento', exact: true });
    await expect(enlace).toHaveAttribute('href', '/cumplimiento?desde=2026-12-09&hasta=2026-12-11&corte=14#cumplimiento-criterio');
    const informeDelCorte = page.waitForResponse((respuesta) => {
      const url = new URL(respuesta.url());
      return url.pathname === '/api/v2/indicadores' && url.searchParams.get('corte') === '14';
    });
    await enlace.click();
    expect((await informeDelCorte).status()).toBe(200);
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page.getByRole('heading', { name: pregunta })).toBeVisible();
    await expect(page.getByRole('region', { name: pregunta })).toBeVisible();

    for (const [nombre, fecha] of [['Desde', '2026-12-09'], ['Hasta (sin incluir)', '2026-12-11']]) {
      await escribirFecha(page.getByRole('group', { name: nombre, exact: true }), fecha);
    }
    const consultaDelPeriodo = page.waitForResponse((respuesta) => {
      const url = new URL(respuesta.url());
      return url.pathname === '/api/v2/indicadores' && !url.searchParams.has('corte')
        && url.searchParams.get('desde') === '2026-12-09' && url.searchParams.get('hasta') === '2026-12-11';
    });
    await page.getByRole('button', { name: 'Consultar período' }).click();
    expect((await consultaDelPeriodo).ok()).toBe(true);
    await expect(page.getByRole('button', { name: 'Exportar a Excel' })).toBeEnabled();
    const efectividad = page.getByRole('region', { name: '¿Cuántas no conformidades siguen abiertas?' });
    // r4 P2-1: la cifra visible ya no es región viva; la locución va en una sola región oculta junto a los filtros.
    const cifras = efectividad.locator('.cumplimiento-resultado');
    await expect(cifras).toHaveText(/2 abiertas de 3 registradas.*4 hallazgos/);
    await expect(efectividad.getByRole('status')).toHaveCount(0);
    const anuncio = page.locator('.cumplimiento-filtros + [aria-live="polite"][aria-atomic="true"]');
    await expect(anuncio).toHaveClass('visualmente-oculto');
    await expect(anuncio).toHaveText(/^\d+ grupos? visibles?\. Todas las empresas y sistemas\. .*No conformidades: 2 abiertas de 3 registradas\.$/);
    await expect(page.getByText('Criterio propuesto (versión 1), a validar con el Metro.', { exact: false })).toBeVisible();
    const filtro = page.getByRole('combobox', { name: 'Empresa', exact: true });
    await filtro.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('option', { name: 'Empresa Ficticia' }).click();
    await expect(page.getByRole('button', { name: /Compañía Ejemplo/ })).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Sistema', exact: true }).click();
    await page.getByRole('option', { name: 'Sistema A', exact: true }).click();
    await expect(cifras).toHaveText(/1 abierta de 2 registradas.*3 hallazgos/);
    // r2 P2-1: con filtro, la cifra vecina nombra el alcance y el total del Excel.
    await expect(cifras.locator('.cumplimiento-cifra')).toHaveText('Empresa Ficticia · Sistema A · 1 abierta de 2 registradas');
    await expect(cifras.getByText('En el Excel: 2 abiertas de 3 registradas y 4 hallazgos.', { exact: true })).toBeVisible();
    // Una sola cadena: alcance, cifra filtrada de no conformidades y, detrás, los totales del Excel.
    await expect(anuncio).toHaveText(new RegExp('^1 grupo visible\\. Empresa Ficticia · Sistema A\\. 1 de 2 aprobados · 50\\s%\\. '
      + 'No conformidades: 1 abierta de 2 registradas\\. En el Excel: 2 abiertas de 3 registradas, 4 hallazgos y 1 de 3 aprobados · 33,33\\s%\\.$'));
    await expect(page.locator('.cumplimiento [aria-live]')).toHaveCount(1);
    // Árbol de accesibilidad de Chromium: la frase está en un único nodo vivo, cortés y atómico.
    const cdp = await page.context().newCDPSession(page);
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const propiedad = (nodo: typeof nodes[number], nombre: string) => nodo.properties?.find(({ name }) => name === nombre)?.value.value;
    const frases = nodes.filter((nodo) => nodo.role?.value === 'StaticText' && String(nodo.name?.value ?? '').includes('No conformidades:'));
    expect(frases).toHaveLength(1);
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.cumplimiento-filtros + [aria-live]' });
    const { nodes: [region] } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    expect([region!.ignored, propiedad(region!, 'live'), propiedad(region!, 'atomic')]).toEqual([false, 'polite', true]);
    expect(String(frases[0]!.name?.value)).toMatch(/Empresa Ficticia · Sistema A\. .*No conformidades: 1 abierta de 2 registradas\. En el Excel:/);
    await cdp.detach();
    await expect(page.getByRole('button', { name: 'Empresa Ficticia · Sistema A · 1 de 2 aprobados · 50 %', exact: true })).toBeVisible();
    await expect(page.getByText('Corte n.º 14', { exact: false })).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText('plan-aprobado-v1');

    const grupo = page.getByRole('region', { name: 'Por empresa y sistema' })
      .getByRole('button', { name: /Empresa Ficticia.*Sistema A/ });
    await grupo.focus();
    await page.keyboard.press('Enter');
    await expect(grupo).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText('Suspensión sintética')).toBeVisible();
    await expect(page.getByText('1 ÷ 2 = 50 %', { exact: true })).toBeVisible();
    const panel = page.locator('.cumplimiento-panel:visible');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(panel).toHaveCSS('transition-property', 'height, opacity');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(panel).toHaveCSS('transition-duration', '0s');
    await expect(page.getByText('=1+1', { exact: true })).toBeVisible();

    const reapertura = once(api, 'message');
    api.send('reabrir');
    await expect(reapertura).resolves.toEqual(['reabierta']);
    const descarga = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar a Excel' }).click();
    const archivo = await descarga;
    expect(archivo.suggestedFilename()).toBe('pilas-cumplimiento-2026-12-09.xlsx');
    await expect(page.getByText('Descarga iniciada: pilas-cumplimiento-2026-12-09.xlsx.')).toBeVisible();
    const { stdout } = await leerCeldas(process.execPath, ['--input-type=module', '-e', `
      import ExcelJS from 'exceljs';
      const libro = new ExcelJS.Workbook();
      await libro.xlsx.readFile(process.argv[1]);
      const hoja = libro.getWorksheet('Cumplimiento');
      const fila = hoja.getRow(3).values.slice(1);
      const total = hoja.lastRow.values.slice(1);
      const trabajo = libro.getWorksheet('Trabajos').getRow(2).values.slice(1);
      const { values } = libro.getWorksheet('Metadatos').getRow(2);
      const delGrupo = (hoja) => libro.getWorksheet(hoja).getRows(2, libro.getWorksheet(hoja).rowCount - 1)
        .filter((fila) => fila.getCell(3).value === 'Empresa Ficticia' && fila.getCell(4).value === 'Sistema A');
      const noConformidades = delGrupo('NoConformidades');
      console.log(JSON.stringify({ fila, total, trabajo, periodo: [values[1], values[2]], corte: values[4],
        abiertas: noConformidades.filter((fila) => fila.getCell(7).value === 'abierto').length,
        registradas: noConformidades.length, hallazgos: delGrupo('Hallazgos').length }));
    `, await archivo.path()]);
    const { abiertas, registradas, hallazgos, ...resumen } = JSON.parse(stdout);
    expect(resumen).toEqual({
      fila: ['Empresa Ficticia', 'Sistema A', 1, 2, 1, 1, 0.5, 'plan-aprobado-v1', '14'],
      total: ['Total', '', 1, 3, 2, 1, 1 / 3, 'plan-aprobado-v1', '14'],
      trabajo: ['0001', '0001', 'Trabajo sintético', 'Empresa Ficticia', 'Sistema A', 'Aprobado'],
      periodo: ['2026-12-09T05:00:00.000Z', '2026-12-11T05:00:00.000Z'], corte: '14',
    });
    await expect(cifras).toHaveText(new RegExp(`${abiertas} abierta de ${registradas} registradas.*${hallazgos} hallazgos`));

    await elegirRol(page, 'Operador');
    await expect(page.getByText('Cumplimiento lo consulta el Supervisor. Cambia a Supervisor en el selector de rol de la cabecera.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Exportar a Excel' })).toHaveCount(0);
  });
});

test('conserva el informe anterior al fallar otra consulta y permite reintentar al volver la red', async ({ page, context }) => {
  await page.goto('/cumplimiento?desde=2026-12-09&hasta=2026-12-11');
  const criterio = page.getByRole('region', { name: pregunta });
  const fechaConsultada = criterio.locator('time').first();
  await expect(fechaConsultada).toHaveAttribute('datetime', '2026-12-09');

  const desde = page.getByRole('group', { name: 'Desde', exact: true });
  await desde.getByRole('spinbutton').first().focus();
  await page.keyboard.press('ArrowUp');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Consultar período' }).click();
  const estado = page.getByRole('status').filter({ hasText: /Informe del/ });
  await expect(estado).toContainText(/Informe del 9 dic 2026 al 11 dic 2026 \(sin incluir\), leído a las \d{2}:\d{2} · sin conexión/);
  await expect(fechaConsultada).toHaveAttribute('datetime', '2026-12-09');
  await expect(page.getByRole('button', { name: 'Exportar a Excel' })).toHaveAttribute('aria-disabled', 'true');

  await context.setOffline(false);
  await page.getByRole('button', { name: 'Volver a consultar' }).click();
  await expect(fechaConsultada).toHaveAttribute('datetime', '2026-12-10');
  await expect(page.getByRole('heading', { name: 'Cumplimiento' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Exportar a Excel' })).toBeEnabled();
  await expect(page.getByText(/^Informe actualizado a las \d{2}:\d{2}\.$/)).toBeVisible();
});

test('señala las fechas incompletas y consulta al completarlas', async ({ page }) => {
  await page.goto('/cumplimiento?desde=2026-12-09&hasta=2026-12-11');
  const fecha = page.getByRole('group', { name: 'Hasta (sin incluir)', exact: true });
  const dia = fecha.getByRole('spinbutton', { name: 'día', exact: true });
  const consultar = page.getByRole('button', { name: 'Consultar período' });
  await expect(page.getByRole('heading', { name: pregunta })).toBeVisible();
  await expect(page.getByRole('region', { name: pregunta })).toBeVisible();
  await dia.press('Delete');
  await consultar.click();
  await expect(dia).toHaveAccessibleDescription('Completa el día, el mes y el año.');
  await expect(dia).toHaveAttribute('aria-invalid', 'true');
  await expect(dia).toBeFocused();

  await page.keyboard.type('12');
  await expect(dia).not.toHaveAttribute('aria-invalid', 'true');
  const respuesta = page.waitForResponse((respuesta) => respuesta.url().endsWith('/api/v2/indicadores?desde=2026-12-09&hasta=2026-12-12'));
  await consultar.click();
  expect((await respuesta).ok()).toBe(true);
});

test.describe('con puntero táctil', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('las fechas y los filtros del informe ofrecen 44 px', async ({ page }) => {
    await page.goto('/cumplimiento?desde=2026-12-09&hasta=2026-12-11');
    const desde = page.getByRole('group', { name: 'Desde', exact: true });
    const filtro = page.getByRole('combobox', { name: 'Empresa', exact: true });
    for (const control of [desde, filtro, page.getByRole('button', { name: 'Consultar período' })]) {
      await expect(control).toBeVisible();
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole('button', { name: 'Modo túnel' }).click();
    const exportar = page.getByRole('button', { name: 'Exportar a Excel', exact: true });
    for (const control of [desde, filtro, exportar, page.getByRole('button', { name: 'Consultar período' })]) {
      expect((await control.boundingBox())?.height).toBe(44);
    }
    expect((await exportar.boundingBox())?.width).toBeLessThan(250);
  });
});
