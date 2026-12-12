import { test, expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { elegirRol } from './fixtures/rol.js';
import { abrirEntornoImportacion } from './importar-entorno.js';

// TABLERO-INICIO (TMP-156): el Supervisor entra al Tablero, importa el reporte semanal y vuelve al período cargado.
test.use({ serviceWorkers: 'block', actionTimeout: 15_000 });

const libro = fileURLToPath(new URL('../../../fixtures/sinteticos/plantilla-v1/ventana-segura-sintetico.xlsx', import.meta.url));
const libroConRechazos = fileURLToPath(new URL('../../../fixtures/sinteticos/plantilla-v1/ventana-segura-sintetico-errores.xlsx', import.meta.url));

async function aplicarReporte(page: Page, archivo: string) {
  const [selector] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Seleccionar archivo' }).click(),
  ]);
  await selector.setFiles(archivo);
  await expect(page.getByRole('heading', { name: 'Vista previa' })).toBeFocused();
  await page.getByRole('button', { name: /^Aplicar [0-9]+ filas? aptas?$/ }).click();
}

async function vistasEnOrden(page: Page) {
  const selector = page.getByRole('group', { name: 'Vista' });
  await expect(selector.getByRole('radio')).toHaveCount(3);
  expect(await selector.getByRole('radio').evaluateAll((radios) => radios.map((radio) => (radio as HTMLInputElement).value)))
    .toEqual(['tablero', 'lista', 'linea']);
  await expect(selector.getByRole('radio', { name: 'Tablero' })).toBeChecked();
}

for (const { nombre, viewport } of [
  { nombre: 'escritorio', viewport: { width: 1280, height: 900 } },
  { nombre: 'teléfono', viewport: { width: 390, height: 844 } },
]) {
  test(`inicio → Tablero → Importar → aplicar → Tablero filtrado y resaltado (${nombre})`, async ({ page }) => {
    // Recorrido entero con lectura del Excel y aplicación real: más largo que una prueba de pantalla.
    test.slow();
    const { app, origen, cerrar } = await abrirEntornoImportacion();
    try {
      const sesion = await app.request('/v2/sesion', { headers: { 'X-Actor-Id': 'supervisor' } });
      test.skip(sesion.status === 501, 'El recorrido integrado necesita el adaptador de sesión de C-SYNC.');
      await page.setViewportSize(viewport);
      await page.goto(`${origen}/`);
      await expect(page).toHaveURL(/\/trabajos(\?|$)/);
      await vistasEnOrden(page);

      // El único enlace de carga está en la cabecera, incluso en el vacío.
      const vacio = page.locator('.tb-vacio[data-seccion]');
      await expect(vacio.getByText('Importa el reporte semanal para empezar.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Importar reporte semanal' })).toHaveCount(1);
      const cabecera = page.locator('.tb-cabecera');
      await expect(page.locator('[data-ultima-carga]')).toHaveCount(0);
      const importar = cabecera.getByRole('link', { name: 'Importar reporte semanal' });
      const caja = await importar.boundingBox();
      expect(caja!.height).toBeGreaterThanOrEqual(36);

      await importar.click();
      await expect(page).toHaveURL(/\/importar\?volver=tablero$/);
      await aplicarReporte(page, libro);

      // Vuelve sola al Tablero, filtrada por el período de la carga y con sus trabajos resaltados.
      await expect(page).toHaveURL(/\/trabajos\?.*importada=/);
      await expect(page).toHaveURL(/[?&]vista=tablero(&|$)/);
      await expect(page).toHaveURL(/[?&]seccion=todos(&|$)/);
      await expect(page).toHaveURL(/[?&]desde=2026-12-\d\d(&|$)/);
      await expect(page).toHaveURL(/[?&]hasta=2026-12-\d\d(&|$)/);
      await vistasEnOrden(page);
      const resaltadas = page.locator('.tb-tarjeta[data-carga="nuevo"]');
      await expect(resaltadas.first()).toBeVisible();
      await expect(resaltadas.first().getByText('Nuevo', { exact: true })).toBeVisible();
      const nota = page.locator('[data-carga-resaltada]');
      await expect(nota).toContainText(/Resaltados? (los [0-9]+ trabajos nuevos|el trabajo nuevo)/);
      const ultima = cabecera.locator('[data-ultima-carga]');
      await expect(ultima).toBeVisible();
      await expect(ultima.locator('summary')).toContainText(/^Última carga \d{1,2} [a-z]{3} · del \d{1,2} al \d{1,2} dic · 5 empresas$/);
      await ultima.locator('summary').focus();
      await page.keyboard.press('Enter');
      await expect(ultima.getByRole('listitem')).toHaveCount(5);
      await page.keyboard.press('Enter');
      await expect(ultima).not.toHaveAttribute('open', '');
      await expect(page.getByText('Importa el reporte semanal para empezar.')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);

      // Un encuadre explícito, obtenido al elegir Lista o al compartir el enlace, sobrevive al retorno y a recargar.
      const lista = page.getByRole('group', { name: 'Vista' }).getByRole('radio', { name: 'Lista' });
      await lista.check();
      await expect(page).toHaveURL(/[?&]vista=lista(&|$)/);
      const enlace = new URL(page.url());
      enlace.searchParams.set('seccion', 'planificados');
      enlace.searchParams.set('f.empresa', 'Empresa sin resultados');
      await page.goto(enlace.href);
      await expect(nota).toBeVisible();
      await expect(vacio).toContainText('Ningún trabajo cumple estos filtros.');
      await page.reload();
      await expect(nota).toBeVisible();
      await expect(lista).toBeChecked();
      expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual(Object.fromEntries(enlace.searchParams));
      await expect(importar).toBeInViewport();
      await expect(ultima).toBeVisible();

      // Quitar el resaltado conserva el período y deja las tarjetas sin marca.
      await nota.getByRole('button', { name: 'Quitar resaltado' }).click();
      await expect(page.locator('.tb-tarjeta[data-carga]')).toHaveCount(0);
      await expect(page).not.toHaveURL(/importada=/);
      await expect(page).toHaveURL(/[?&]desde=2026-12-\d\d(&|$)/);

      // Otros roles no ven el botón ni la última carga.
      await elegirRol(page, 'Operador');
      await expect(page.getByRole('link', { name: 'Importar reporte semanal' })).toHaveCount(0);
      await expect(page.locator('[data-ultima-carga]')).toHaveCount(0);
    } finally {
      // El Tablero mantiene abierto el flujo en vivo: sin cerrar la página, el servidor de ensayo no se apaga.
      await page.close();
      await cerrar();
    }
  });
}

test('el recibo parcial enlaza con el Tablero por el nombre «Ver trabajos importados»', async ({ page }) => {
  const { origen, cerrar } = await abrirEntornoImportacion();
  try {
    await page.goto(`${origen}/importar?volver=tablero`);
    await aplicarReporte(page, libroConRechazos);
    await expect(page.getByRole('heading', { name: 'Importación aplicada' })).toBeFocused();
    await page.getByRole('link', { name: 'Ver trabajos importados', exact: true }).click();
    await expect(page.locator('.tb-tarjeta[data-carga="nuevo"]').first()).toBeVisible();
    await expect(page).toHaveURL(/\/trabajos\?.*importada=/);
  } finally {
    await page.close();
    await cerrar();
  }
});

test('una vista guardada o la URL mandan sobre el Tablero inicial', async ({ page }) => {
  const { origen, cerrar } = await abrirEntornoImportacion();
  try {
    // Preferencia sin versión (la que se guardaba antes con la Lista implícita): abre en Tablero.
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('tablero-inicio-sembrado')) {
        sessionStorage.setItem('tablero-inicio-sembrado', '1');
        localStorage.setItem('pilas:tablero:preferencias', JSON.stringify({ vista: 'lista', agrupar: 'estado' }));
      }
    });
    await page.goto(`${origen}/trabajos`);
    await vistasEnOrden(page);
    // Elegir Lista la guarda: al volver sin parámetros, Trabajos abre en Lista.
    await page.getByRole('group', { name: 'Vista' }).getByRole('radio', { name: 'Lista' }).check();
    await expect(page).toHaveURL(/[?&]vista=lista(&|$)/);
    await page.goto(`${origen}/trabajos`);
    await expect(page.getByRole('group', { name: 'Vista' }).getByRole('radio', { name: 'Lista' })).toBeChecked();
    // La URL manda sobre lo guardado.
    await page.goto(`${origen}/trabajos?vista=tablero`);
    await expect(page.getByRole('group', { name: 'Vista' }).getByRole('radio', { name: 'Tablero' })).toBeChecked();
  } finally {
    await page.close();
    await cerrar();
  }
});
