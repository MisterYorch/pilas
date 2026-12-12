import { expect, type Page } from '@playwright/test';

export async function esperarBandeja(page: Page) {
  const campana = page.getByRole('button', { name: /^Avisos,/ });
  await campana.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Avisos', exact: true });
  await expect(panel.getByRole('status')).toHaveText(/^(?:Sin avisos\..*)?$/);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
}
