import { test as base, expect } from '@playwright/test';
import { reportePdf, pdfSintetico } from '../../api/test/reporte-pdf-sintetico.js';
import { avisosSinteticos, libroSoloAvisos } from '../../api/test/importacion-registro-fixture.js';
import { abrirEntornoImportacion } from './importar-entorno.js';

const test = base.extend<{ origen: string }>({
  origen: async ({ page }, usar) => {
    const { origen, cerrar } = await abrirEntornoImportacion();
    try {
      await usar(origen);
    } finally {
      await page.close();
      await cerrar();
    }
  },
});

test.use({ serviceWorkers: 'block' });

test('Línea muestra tres trabajos con solo aviso de la misma noche', async ({ page, origen }) => {
  await page.goto(`${origen}/importar`);
  await page.locator('input[type=file]').setInputFiles({
    name: 'tres-avisos.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await libroSoloAvisos()),
  });
  await page.getByRole('button', { name: 'Aplicar 4 filas aptas' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Importación aplicada' })).toBeFocused();
  await page.goto(`${origen}/trabajos?vista=linea&noche=2026-12-09`);
  const rotulos = page.locator('.unifilar-orden');
  await expect(rotulos).toHaveCount(3);
  expect((await rotulos.allTextContents()).sort()).toEqual(avisosSinteticos.map((aviso) => `Aviso ${aviso}`));
});

for (const width of [1280, 390]) {
  test.describe(`Importar a ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('descarga, revisa y aplica el Excel del estándar', async ({ page, origen }) => {
      await page.goto(`${origen}/importar`);
      await page.screenshot({ animations: 'disabled', path: test.info().outputPath(`importar-${width}-claro.png`) });
      const tunel = page.getByRole('button', { name: 'Modo Túnel' });
      await tunel.press('Enter');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({ animations: 'disabled', path: test.info().outputPath(`importar-${width}-tunel.png`) });
      await tunel.press('Enter');
      const [descarga] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('link', { name: 'Descargar plantilla estándar' }).press('Enter'),
      ]);
      expect(descarga.suggestedFilename()).toBe('plantilla-estandar-pilas-v1.1.xlsx');
      const seleccion = page.getByRole('button', { name: 'Seleccionar archivo', exact: true });
      const [selector] = await Promise.all([page.waitForEvent('filechooser'), seleccion.press('Enter')]);
      const archivo = test.info().outputPath(descarga.suggestedFilename());
      await descarga.saveAs(archivo);
      await selector.setFiles(archivo);
      await expect(page.getByRole('heading', { name: 'Vista previa' })).toBeFocused();
      await expect(page.getByText('Fila de ejemplo de la plantilla.', { exact: true }).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const aplicar = page.getByRole('button', { name: 'Aplicar 5 filas aptas' });
      await expect(aplicar).toBeVisible();
      await aplicar.press('Enter');
      await expect(page.getByText('5 filas guardadas en la planificación.')).toBeVisible();
      await page.goto(`${origen}/turno?noche=2026-12-11`);
      const cola = page.getByRole('region', { name: 'Mis trabajos' });
      await expect(cola.getByRole('heading', { name: 'Mis trabajos' })).toBeVisible();
      await expect(cola.locator('.trabajos-referencia')).toContainText('EJ-AV-002');
    });

    test('revisa el mapeo y la página del PDF, aplica y pide el Excel cuando no hay texto tabular', async ({ page, origen }) => {
      await page.goto(`${origen}/importar`);
      const entrada = page.locator('input[type=file]');
      const [selector] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByRole('button', { name: 'Seleccionar archivo', exact: true }).press('Enter'),
      ]);
      await selector.setFiles({ name: 'reporte.pdf', mimeType: 'application/pdf', buffer: reportePdf(`ORD-PDF-${width}`, true) });
      await expect(page.getByRole('heading', { name: 'Vista previa' })).toBeFocused();
      const tablas = page.getByRole('heading', { name: 'Columnas detectadas en el PDF' });
      await expect(tablas).toBeVisible();
      await expect(page.getByRole('columnheader', { name: 'En tu PDF' }).first()).toBeVisible();
      await expect(page.getByRole('columnheader', { name: 'En la plantilla' }).first()).toBeVisible();
      await expect(page.getByText('Nº orden', { exact: true })).toBeVisible();
      const lineasIgnoradas = page.getByRole('region', { name: 'Líneas ignoradas del PDF' });
      await expect(lineasIgnoradas.getByText('Página 2')).toBeVisible();
      await expect(lineasIgnoradas.getByText(/«Pagina 2 de 2»/)).toBeVisible();
      await expect(page.locator('summary').filter({ hasText: 'Apta con avisos' })).toHaveCount(2);
      await page.locator('summary').filter({ hasText: 'intervenciones · Página 1 · Fila 2' }).press('Enter');
      await expect(page.getByText(`ORD-PDF-${width}`, { exact: true })).toBeVisible();
      const observaciones = page.getByRole('table', { name: 'Observaciones del PDF' });
      await expect(observaciones.getByText('La fecha no existe o tiene otro formato.')).toBeVisible();
      await expect(observaciones.getByText('Página 1 · Fila 3')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await tablas.scrollIntoViewIfNeeded();
      await page.screenshot({ animations: 'disabled', path: test.info().outputPath(`importar-${width}-pdf.png`) });
      await page.getByRole('button', { name: 'Aplicar 3 filas aptas' }).press('Enter');
      await expect(page.getByRole('heading', { name: 'Importación aplicada' })).toBeFocused();
      await entrada.setInputFiles({
        name: 'escaneado.pdf', mimeType: 'application/pdf',
        buffer: pdfSintetico(['q 900 0 0 700 0 0 cm /Im0 Do Q'], true),
      });
      await expect(page.getByRole('alert').filter({ hasText: 'Página 1. No hay texto que se pueda copiar' })).toBeVisible();
      await expect(page.getByRole('alert').filter({ hasText: 'escribe el nombre del PDF en la columna referencia_checklist' })).toBeVisible();
    });
  });
}
