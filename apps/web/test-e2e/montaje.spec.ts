import { expect, test } from '@playwright/test';

const herramientas = [
  { titulo: 'Buscar trabajos o preguntar a Pilas', tecla: 'K', campo: 'Texto de búsqueda', tipo: 'searchbox' },
  { titulo: 'Guía de la noche', tecla: 'J', campo: 'Pregunta u orden', tipo: 'textbox' },
] as const;

for (const { titulo, tecla, campo, tipo } of herramientas) {
  test(`${titulo}: los atajos abren el diálogo y Escape devuelve el foco`, async ({ page }) => {
    await page.goto('/importar');
    const buscar = page.getByRole('banner').getByRole('button', { name: 'Buscar', exact: true });
    await expect(buscar).toBeVisible();
    await expect(buscar).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K');
    const dialogo = page.getByRole('dialog', { name: titulo });
    const entrada = dialogo.getByRole(tipo, { name: campo });
    const origen = page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Trabajos', exact: true });

    for (const modificador of ['Control', 'Meta']) {
      await origen.focus();
      await page.keyboard.press(`${modificador}+${tecla.toLowerCase()}`);
      await expect(entrada).toBeFocused();
      await entrada.fill('prueba sintética');
      await page.keyboard.press('Escape');
      await expect(dialogo).toBeHidden();
      await expect(origen).toBeFocused();
    }

    await buscar.click();
    if (tecla === 'J') await page.getByRole('button', { name: 'Abrir guía de Pilas', exact: true }).click();
    await expect(entrada).toBeFocused();
    await dialogo.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(dialogo).toBeHidden();
    await expect(buscar).toBeFocused();
  });
}

test('los atajos respetan los campos editables y la hoja Más', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/noche');
  const mas = page.getByRole('button', { name: 'Más', exact: true });
  await mas.click();
  const hoja = page.getByRole('dialog', { name: 'Más destinos' });
  await expect(hoja.getByText('Buscar con Ctrl+K o Cmd+K')).toBeVisible();
  await expect(hoja.getByText('Abrir guía con Ctrl+J o Cmd+J')).toBeVisible();
  await expect(hoja.getByRole('link', { name: 'Iconos de Streamline' })).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await expect(hoja).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Buscar trabajos o preguntar a Pilas' })).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(mas).toBeFocused();

  await page.locator('main').evaluate((principal) => {
    for (const etiqueta of ['input', 'textarea', 'div']) {
      const campo = document.createElement(etiqueta);
      campo.setAttribute('aria-label', `Campo de prueba ${etiqueta}`);
      if (etiqueta === 'div') campo.contentEditable = 'true';
      principal.prepend(campo);
    }
  });
  for (const etiqueta of ['input', 'textarea', 'div']) {
    const campo = page.getByLabel(`Campo de prueba ${etiqueta}`);
    await campo.focus();
    for (const { tecla, titulo } of herramientas) {
      await page.keyboard.press(`Control+${tecla.toLowerCase()}`);
      await expect(page.getByRole('dialog', { name: titulo })).toBeHidden();
      await expect(campo).toBeFocused();
    }
  }
});
