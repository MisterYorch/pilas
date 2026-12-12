import { expect, test } from '@playwright/test';
import { servirAvisos } from './fixtures/avisos.servidor.js';
import { esperarBandeja } from './fixtures/esperar-avisos.js';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

for (const alto of [480, 844]) {
  test(`TMP-145: el aviso y En curso dejan acceso a las acciones a 320 × ${alto} en Túnel al 200 %`, async ({ page }) => {
    const prueba = await servirAvisos();
    try {
      const plan = prueba.iniciarTrabajo(prueba.planificar('IOT-SINTETICO-CRITICO').intervencionId);
      await page.setViewportSize({ width: 320, height: alto });
      await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
      await page.goto(prueba.origen + '/trabajos?vista=lista&desde=2026-12-09&hasta=2026-12-10');
      await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await expect(page.getByRole('link', { name: /^En curso/ })).toHaveAttribute('href', new RegExp(plan.intervencionId));
      await esperarBandeja(page);
      await prueba.publicarHallazgo(plan);

      const pila = page.getByRole('region', { name: 'Avisos emergentes' });
      await expect(pila.getByRole('article')).toHaveCount(1);
      await expect(pila.getByRole('link', { name: /^y [0-9]+ más$/ })).toHaveCount(0);
      const corto = alto === 480;
      const enlace = pila.getByRole('link', { name: corto ? 'Ver aviso' : 'Abrir intervención IOT-SINTETICO-CRITICO' });
      if (!corto) {
        const mensaje = pila.getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.');
        await expect(mensaje).toBeVisible();
        await expect.poll(() => mensaje.evaluate((nodo) => nodo.clientHeight === nodo.scrollHeight)).toBe(true);
      }
      await enlace.focus();
      await expect(enlace).toBeFocused();
      await expect(enlace).toBeInViewport({ ratio: 1 });
      await expect.poll(() => enlace.evaluate((control) => {
        const caja = control.getBoundingClientRect();
        const dock = document.querySelector('.navegacion[data-fija]')?.getBoundingClientRect();
        return caja.left >= 0 && caja.right <= innerWidth && caja.bottom <= (dock?.top ?? innerHeight)
          && control.contains(document.elementFromPoint(caja.x + caja.width / 2, caja.y + caja.height / 2));
      })).toBe(true);
      await enlace.press('Enter');
      await expect(page).toHaveURL(corto ? /\/avisos$/ : new RegExp('/entrega/' + plan.intervencionId + '$'));
      if (corto) await expect(page.getByRole('listitem').getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.')).toBeVisible();
    } finally {
      await page.close();
      await prueba.cerrar();
    }
  });
}
