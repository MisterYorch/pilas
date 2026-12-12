import { test } from '@playwright/test';
import { comprobarFecha } from './fixtures/fecha-segmentada.js';

// TMP-168 r2 (P3-1): sin fecha en la URL, «Qué revisar primero» abre la noche de la sala y, si no hay, la noche
// operativa del dominio (ADR 0014), como el Tablero. El reloj del navegador marca las 09:00 del 11.
for (const caso of [
  { sala: '2026-12-08', esperada: '2026-12-08' },
  { sala: undefined, esperada: '2026-12-10' },
]) {
  test(`Auditar sin fecha abre la noche ${caso.sala ? 'de la sala' : 'operativa'} (${caso.esperada})`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-11T09:00:00-05:00'));
    if (caso.sala) {
      await page.route('**/api/v2/sesion', async (ruta) => {
        const respuesta = await ruta.fetch();
        await ruta.fulfill({ response: respuesta, json: { ...await respuesta.json(), nocheDemo: caso.sala } });
      });
    }
    const consulta = page.waitForRequest((peticion) => new URL(peticion.url()).pathname === '/api/riesgo'
      && new URL(peticion.url()).searchParams.get('noche') === caso.esperada);
    await page.goto('/auditar');
    await consulta;
    await comprobarFecha(page.getByRole('group', { name: 'Inicio de la noche' }), caso.esperada);
  });
}
