import { expect, test } from '@playwright/test';
import { iniciarServidorVite } from './fixtures/servidor-vite.js';

// Prueba de componente: monta Evidencia sin la ficha, el registro ni el sondeo de Entrega.
test('las dos fotos tardan 11 s y una lectura a los 8 s no reinicia su descarga', async ({ page }) => {
  const web = await iniciarServidorVite();
  try {
    await page.clock.install({ time: new Date('2026-12-11T06:00:00Z') });
    await page.clock.pauseAt(new Date('2026-12-11T06:00:01Z'));
    await page.goto(`${web.origen}/test-e2e/fixtures/entrega-fotos.html`);
    await expect(page.locator('html')).toHaveAttribute('data-lista', 'si');
    await page.evaluate(() => {
      const intentos = new Map<string, number>();
      const peticiones: AbortSignal[] = [];
      window.addEventListener('medir-fotos', (evento) => {
        Object.assign((evento as CustomEvent).detail, {
          pedidas: peticiones.length,
          canceladas: peticiones.filter((signal) => signal.aborted).length,
        });
      });
      window.fetch = async (entrada, opciones) => {
        const ruta = String(entrada);
        peticiones.push(opciones!.signal!);
        const numero = (intentos.get(ruta) ?? 0) + 1;
        intentos.set(ruta, numero);
        if (numero === 1) throw new TypeError('Servidor sintético sin respuesta');
        const respuesta = new Response('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>', {
          headers: { 'Content-Type': 'image/svg+xml' },
        });
        const leerCuerpo = respuesta.blob.bind(respuesta);
        respuesta.blob = () => new Promise((resolver) => setTimeout(() => resolver(leerCuerpo()), 11_000));
        return respuesta;
      };
    });
    const leer = (segundo: number, revision = '1') =>
      page.evaluate((detail) => window.dispatchEvent(new CustomEvent('lectura', { detail })), { segundo, revision });
    const medir = () => page.evaluate(() => {
      const detail = { pedidas: 0, canceladas: 0 };
      window.dispatchEvent(new CustomEvent('medir-fotos', { detail }));
      return detail;
    });

    await leer(0);
    await expect(page.getByText('Evidencia no disponible')).toHaveCount(2);
    await leer(8);
    await expect.poll(async () => (await medir()).pedidas).toBe(4);
    await page.clock.runFor(8000);
    await leer(16);
    await page.clock.runFor(3100);
    await expect(page.getByRole('img')).toHaveCount(2);
    await expect.poll(() => page.getByRole('img').evaluateAll((fotos) => fotos.map((foto) => (foto as HTMLImageElement).naturalWidth))).toEqual([1, 1]);
    const fuentes = () => page.getByRole('img').evaluateAll((fotos) => fotos.map((foto) => (foto as HTMLImageElement).src));
    const cargadas = await fuentes();
    await leer(24);
    await page.clock.runFor(100);
    expect(await fuentes()).toEqual(cargadas);
    expect(await medir()).toEqual({ pedidas: 4, canceladas: 0 });

    await leer(24, '2');
    await expect(page.getByRole('img')).toHaveCount(0);
    await expect.poll(medir).toEqual({ pedidas: 6, canceladas: 0 });
    await leer(24, '3');
    await expect.poll(medir).toEqual({ pedidas: 8, canceladas: 2 });
    await page.evaluate(() => window.dispatchEvent(new Event('salir-de-entrega')));
    expect(await medir()).toEqual({ pedidas: 8, canceladas: 4 });
  } finally {
    await web.cerrar();
  }
});
