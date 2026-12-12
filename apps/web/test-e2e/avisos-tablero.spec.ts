import { expect, test } from '@playwright/test';
import { servirAvisos } from './fixtures/avisos.servidor.js';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });

test('Trabajos monta los avisos del proveedor de cabecera como página', async ({ page }) => {
  const prueba = await servirAvisos();
  try {
    const plan = prueba.planificar('FIC-TABLERO-PREFLIGHT');
    prueba.registrarHallazgo(plan.intervencionId, 'crítica');
    await page.goto(prueba.origen + '/trabajos?seccion=avisos&vista=lista');
    const lateral = page.getByRole('navigation', { name: 'Secciones del tablero' });
    await expect(lateral.getByRole('link', { name: 'Avisos 2 sin leer' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'Avisos', level: 1 })).toHaveCount(1);
    await expect(page.getByRole('region', { name: 'Avisos emergentes' })).toBeHidden();
    const lista = page.getByRole('group', { name: 'Lista de avisos' });
    await expect(lista.getByRole('link', { name: 'Abrir intervención FIC-TABLERO-PREFLIGHT' })).toHaveCount(2);
    const marcar = page.getByRole('button', { name: 'Marcar todos como leídos' });
    await marcar.focus();
    await page.keyboard.press('Enter');
    await expect(lateral.getByRole('link', { name: 'Avisos 0 sin leer' })).toBeVisible();
    await page.getByRole('banner').getByRole('button', { name: 'Avisos, 0 sin leer' }).click();
    await expect(page.getByRole('dialog', { name: 'Avisos' }).getByText('Leído', { exact: true })).toHaveCount(2);
  } finally {
    await page.close();
    await prueba.cerrar();
  }
});
