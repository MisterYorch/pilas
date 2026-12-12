import { expect } from '@playwright/test';
import { ingresar, test } from './fixtures/sesion.js';

test('verifica credenciales, entra, cambia de cuenta y cierra el portal', async ({ page, acceso }) => {
  await page.addInitScript(() => {
    const actor = { id: 'supervisor', rol: 'supervisor' };
    localStorage.setItem('pilas:sesion-simulada', JSON.stringify({
      servidorId: crypto.randomUUID(), revisionPermisos: '1', modo: 'simulado', actor, actores: [actor],
    }));
  });
  await page.goto(acceso.origen + '/cumplimiento');
  await expect(page).toHaveURL(/\/iniciar-sesion$/);
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('pilas:sesion-simulada'))).toBeNull();
  await ingresar(page, { ...acceso.cuenta('supervisor'), contrasena: 'incorrecta' });
  await expect(page.getByRole('alert')).toHaveText('Revisa el usuario y la contraseña.');

  // La frase se ve antes de enviarla y el campo vuelve a ocultarse.
  const clave = page.getByLabel('Contraseña', { exact: true });
  const mostrar = page.getByRole('button', { name: 'Mostrar contraseña' });
  await expect(mostrar).toHaveAttribute('aria-pressed', 'false');
  await mostrar.click();
  await expect(clave).toHaveAttribute('type', 'text');
  await expect(mostrar).toHaveAttribute('aria-pressed', 'true');
  await mostrar.click();
  await expect(clave).toHaveAttribute('type', 'password');
  expect(acceso.cuenta('supervisor').contrasena).toMatch(/^[a-z]+( [a-z]+){3}$/);

  await ingresar(page, acceso.cuenta('supervisor'));
  await expect(page).toHaveURL(/\/trabajos$/);
  // La cabecera muestra rol y usuario, y el nombre accesible repite ese texto visible.
  const cuenta = page.getByRole('button', { name: 'Cuenta: Supervisor · supervisor' });
  await expect(cuenta).toContainText('Supervisor');
  await expect(cuenta).toContainText('supervisor');
  await cuenta.click();
  await page.getByRole('menuitem', { name: /^Cambiar de cuenta/ }).click();
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Entra con la otra cuenta.');
  await expect(page.getByLabel('Usuario', { exact: true })).toHaveValue('');
  await ingresar(page, acceso.cuenta('mantenedor'));
  await expect(page).toHaveURL(/\/trabajos$/);
  await page.getByRole('button', { name: 'Cuenta: Mantenedor · mantenedor' }).click();
  await expect(page.getByRole('menu').getByText('Empresa Ficticia')).toBeVisible();
  await page.getByRole('menuitem', { name: /^Cerrar sesión/ }).click();
  await expect(page).toHaveURL(/\/iniciar-sesion$/);
  // «Cerrar sesión» deja sugerido el mismo usuario; «Cambiar de cuenta» lo dejó vacío.
  await expect(page.getByRole('status')).toHaveText('Sesión cerrada. Vuelve a entrar cuando quieras.');
  await expect(page.getByLabel('Usuario', { exact: true })).toHaveValue('mantenedor');
  expect((await page.request.get(acceso.origen + '/api/v2/sesion')).status()).toBe(401);
  await page.goto(acceso.origen + '/trabajos');
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
});

test('la entrada refluye a 320–1440 en claro y Túnel y explica cuándo necesita conexión', async ({ page, acceso }) => {
  await page.goto(acceso.origen + '/');
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Usuario', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Contraseña', { exact: true })).toBeFocused();
  for (const tunel of [false, true]) {
    if (tunel) {
      await page.getByRole('button', { name: /modo túnel/i }).click();
      await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
    }
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 760 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await expect(page.getByLabel('Contraseña', { exact: true })).toBeVisible();
      if (tunel) {
        // Feedback v7 (PULIDO-PANTALLAS): 56 de campo en el teléfono; en tableta y escritorio, 44 como mucho.
        const alto = (await page.getByLabel('Contraseña', { exact: true }).boundingBox())!.height;
        if (width <= 720) expect(alto).toBeGreaterThanOrEqual(56);
        else expect(alto).toBeGreaterThanOrEqual(44);
        if (width > 720) expect(alto).toBeLessThanOrEqual(44.5);
      }
    }
    await page.setViewportSize({ width: 320, height: 600 });
    await page.locator('html').evaluate((html) => { html.style.fontSize = '200%'; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await expect(page.getByLabel('Usuario', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
    await page.locator('html').evaluate((html) => { html.style.removeProperty('font-size'); });
  }
  await page.context().setOffline(true);
  await expect(page.getByText('Conéctate para iniciar sesión.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeDisabled();
  await page.context().setOffline(false);
});

test('el teléfono conserva una cuenta abierta cuando recarga desde la PWA sin red', async ({ page, acceso }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(acceso.origen + '/');
  await ingresar(page, acceso.cuenta('mantenedor'));
  await expect(page).toHaveURL(/\/trabajos$/);
  const cuenta = page.getByRole('button', { name: 'Cuenta: Mantenedor · mantenedor' });
  await expect(cuenta).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.context().setOffline(true);
  try {
    await page.reload();
    await expect(cuenta).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toHaveCount(0);
  } finally {
    await page.context().setOffline(false);
  }
  await expect.poll(async () => (await page.request.get(acceso.origen + '/api/v2/sesion')).status()).toBe(200);
});

test('un turno sin red no expulsa y el reingreso se pide solo cuando el servidor responde 401', async ({ page, acceso }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(acceso.origen + '/');
  await ingresar(page, acceso.cuenta('operador'));
  await expect(page).toHaveURL(/\/trabajos$/);
  const cuenta = page.getByRole('button', { name: 'Cuenta: Operador · operador' });
  await expect(cuenta).toBeVisible();
  const turno = await page.evaluate(() => {
    const guardada = JSON.parse(localStorage.getItem('pilas:cuenta-abierta') ?? 'null') as { cuenta: { vence: number } };
    return guardada.cuenta.vence - Date.now();
  });
  expect(turno).toBeGreaterThan(11.9 * 60 * 60_000);

  await page.context().setOffline(true);
  try {
    // Trece horas en el túnel: el turno vence en el teléfono, pero la cuenta sigue abierta para capturar.
    await page.clock.fastForward('13:00:00');
    await page.clock.runFor(60_000);
    await expect(cuenta).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toHaveCount(0);
    // El servidor ya no reconoce la cookie (venció o se reinició). Al volver la red, pide entrar de nuevo.
    await page.context().clearCookies();
  } finally {
    await page.context().setOffline(false);
  }
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
  await ingresar(page, acceso.cuenta('operador'));
  await expect(cuenta).toBeVisible();
});
