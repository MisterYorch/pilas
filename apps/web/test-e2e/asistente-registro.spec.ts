import { expect, test } from '@playwright/test';

for (const [codigo, iot] of [['ORD-S-007', 'IOT-S-007'], ['IOT-S-003', 'IOT-S-003']] as const) {
  test(`la guía consulta el índice real y abre solo ${codigo}`, async ({ page }) => {
    await page.goto('/noche');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
    await page.keyboard.press('Control+j');
    const dialogo = page.getByRole('dialog', { name: 'Guía de la noche' });
    const entrada = dialogo.getByRole('textbox', { name: 'Pregunta u orden', exact: true });
    await expect(entrada).toBeFocused();

    const busqueda = page.waitForResponse((respuesta) => {
      const url = new URL(respuesta.url());
      return url.pathname === '/api/busqueda' && url.searchParams.get('q') === codigo.toLowerCase();
    });
    await entrada.fill(`¿Qué consta sobre ${codigo}?`);
    await entrada.press('Enter');
    const respuesta = await busqueda;
    expect(respuesta.ok()).toBe(true);
    const { modo } = await respuesta.json();
    await expect(dialogo.getByRole('heading', { name: 'Identificador exacto' })).toBeVisible();
    if (modo === 'lexico') await expect(dialogo.getByRole('status')).toContainText('Búsqueda local con BM25.');
    const enlaces = dialogo.getByRole('link', { name: /Ver entrega del trabajo/u });
    await expect(enlaces).toHaveCount(1);
    await expect(enlaces.first()).toHaveAttribute('href', `/entrega/${iot}`);
    await expect(dialogo.getByText(new RegExp(`^Intervención · ${iot}`, 'u'))).toBeVisible();
    await enlaces.first().press('Enter');
    await expect(dialogo).not.toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/entrega/${iot}$`, 'u'));
    const entrega = page.getByRole('main').locator('.entrega');
    await expect(entrega.getByText(iot, { exact: true })).toBeVisible();
  });
}
