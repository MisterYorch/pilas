import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { abrirEntornoImportacion } from './importar-entorno.js';

test.use({ serviceWorkers: 'block' });

function libro(nombre: string) {
  return fileURLToPath(new URL(`../../../fixtures/sinteticos/plantilla-v1/${nombre}.xlsx`, import.meta.url));
}

test('revisa el error y la advertencia, aplica las aptas y registra la fila corregida una sola vez', async ({ page }) => {
  const { app, origen, cerrar } = await abrirEntornoImportacion();
  try {
    const sesion = await app.request('/v2/sesion', { headers: { 'X-Actor-Id': 'supervisor' } });
    test.skip(sesion.status === 501, 'El recorrido integrado necesita el adaptador de sesión de C-SYNC.');
    expect(sesion.ok).toBe(true);
    const { servidorId, revisionPermisos } = await sesion.json();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // Playwright activa la intercepción en Chromium al suscribirse. Hazlo antes de preparar
    // el botón; el flujo SSE puede seguir abierto durante toda la interacción.
    const [selector] = await Promise.all([
      page.waitForEvent('filechooser'),
      (async () => {
        await page.goto(`${origen}/importar`);
        const seleccionar = page.getByRole('button', { name: 'Seleccionar archivo' });
        await expect(seleccionar).toBeEnabled();
        await seleccionar.focus();
        await expect(seleccionar).toBeFocused();
        await page.keyboard.press('Enter');
      })(),
    ]);
    await selector.setFiles(libro('ventana-segura-sintetico-errores'));
    await expect(page.getByRole('heading', { name: 'Vista previa' })).toBeFocused();
    const tabla = page.getByRole('table', { name: 'Observaciones del Excel' });
    await expect(tabla.getByText('La hora de fin es anterior al inicio.')).toBeVisible();
    await expect(tabla).toHaveCSS('font-variant-numeric', 'tabular-nums');
    // CRITICA-FIX P2-4: la prosa va en la letra de lectura; solo los nombres de columna van en la de datos.
    const fuenteDato = await tabla.evaluate((elemento) => getComputedStyle(elemento).getPropertyValue('--fuente-dato').trim());
    await expect(tabla).not.toHaveCSS('font-family', fuenteDato);
    await expect(tabla.locator('code').first()).toHaveCSS('font-family', fuenteDato);
    const vistaPrevia = page.getByRole('region', { name: 'Vista previa' });
    await expect(vistaPrevia).toHaveCSS('animation-name', 'importar-mostrar-informe');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(vistaPrevia).toHaveCSS('animation-name', 'none');
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(tabla).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await expect(page.getByText('Aptas con avisos', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Aplicar [0-9]+ filas aptas/ }).click();
    await expect(page.getByRole('heading', { name: 'Importación aplicada' })).toBeFocused();
    const rutaNoche = '/noche?fecha=2026-12-16&cierre=22:00&apertura=05:00&confianza=baja';
    const antes = await app.request(rutaNoche);
    if (antes.status !== 501) {
      expect(antes.ok).toBe(true);
      expect((await antes.json()).trabajos).not.toEqual(expect.arrayContaining([
        expect.objectContaining({ numeroIot: 'IOT-S-056' }),
      ]));
    }
    const bytes = await readFile(libro('ventana-segura-fila-corregida'));
    const dataTransfer = await page.evaluateHandle((valores) => {
      const transferencia = new DataTransfer();
      transferencia.items.add(new File([new Uint8Array(valores)], 'fila-corregida.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }));
      return transferencia;
    }, [...bytes]);
    await page.locator('.importar-carga').dispatchEvent('drop', { dataTransfer });
    await page.getByRole('button', { name: 'Aplicar 1 fila apta' }).click();
    await expect(page.getByText('1 fila guardada en la planificación.')).toBeVisible();
    const feed = await app.request('/v2/eventos?despues=0', {
      headers: { 'X-Actor-Id': 'supervisor', 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos },
    });
    expect(feed.ok).toBe(true);
    const { eventos } = await feed.json() as {
      eventos: Array<{ intervencionId: string; datos: { plan?: { numeroIot?: string } } }>;
    };
    const corregidas = eventos.filter(({ datos }) => datos.plan?.numeroIot === 'IOT-S-056');
    expect(corregidas).toHaveLength(1);
    const noche = await app.request(rutaNoche);
    if (noche.status !== 501) {
      expect(noche.ok).toBe(true);
      expect((await noche.json()).trabajos).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: corregidas[0]!.intervencionId, numeroIot: 'IOT-S-056' }),
      ]));
    }
    await page.getByRole('link', { name: 'Ver la noche en Trabajos' }).click();
    // ADR 0011: /noche es el alias de la vista Línea del tablero.
    await expect(page).toHaveURL(/\/trabajos\?vista=linea$/);
    if (noche.status !== 501) {
      await page.goto(`${origen}/noche?noche=2026-12-16&cierre=22:00&apertura=05:00&confianza=baja`);
      const unifilar = page.getByRole('region', { name: /Línea unifilar de/ });
      await expect(unifilar.getByRole('button', { name: /^IOT-S-056/ })).toBeVisible();
    }
  } finally {
    await page.close();
    await cerrar();
  }
});
