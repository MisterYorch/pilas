import { expect, test, type APIRequestContext } from '@playwright/test';
import { comprobarFecha, escribirFecha } from './fixtures/fecha-segmentada.js';

const noche = '2031-01-09';
const siguiente = '2031-01-10';
const fuente = { referencia: 'Historial sintético de pruebas', desde: '2031-01-01', hasta: '2031-01-08' };

async function prepararNoche(request: APIRequestContext) {
  const intervenciones = [
    { id: 'auditar-sintetica-plan', descripcion: 'Revisión de ventilación sintética', sistema: 'ventilacion', categoriaRiesgo: 'alta', fecha: noche },
    { id: 'auditar-sintetica-fallas', descripcion: 'Revisión de bombeo sintética', sistema: 'bombeo', categoriaRiesgo: 'baja', fecha: noche },
    { id: 'auditar-sintetica-sin-dato', descripcion: 'Ajuste de luces sintético', sistema: undefined, categoriaRiesgo: undefined, fecha: noche, hora: '22:00' },
    { id: 'auditar-sintetica-otra', descripcion: 'Revisión de drenaje sintética', sistema: 'bombeo', categoriaRiesgo: 'media', fecha: siguiente },
  ];
  for (const { id, descripcion, sistema, categoriaRiesgo, fecha, hora } of intervenciones) {
    const evento = await request.post('/api/eventos', { data: {
      id,
      tipo: 'intervencion-programada',
      payload: {
        numeroIot: id, empresa: 'Empresa sintética', tipo: 'inspeccion', descripcion, sistema, categoriaRiesgo,
        inicio: { fecha, hora },
        zona: { codigo: 'Z-AUDITAR', nombre: 'Zona sintética', tipo: 'estacion', ordenLineal: 1 },
        fuente: { documento: 'Plan sintético' },
      },
    } });
    expect(evento.ok()).toBe(true);
  }
  const carga = await request.post('/api/riesgo/cargas', { headers: { 'X-Actor-Id': 'supervisor' }, data: { historico: [
    { zona: 'Z-AUDITAR', sistema: 'ventilacion', factor: 'fallas', valor: 0, fuente },
    { zona: 'Z-AUDITAR', sistema: 'bombeo', factor: 'fallas', valor: 5, fuente },
  ] } });
  expect(carga.ok()).toBe(true);
}

test('explica la prioridad, reordena con pesos y noche, y abre la inspección por ID', async ({ page, request }) => {
  await prepararNoche(request);
  let consultasParecidos = 0;
  await page.route('**/api/busqueda/parecidos/*', (ruta) => {
    consultasParecidos += 1;
    return ruta.fulfill({ json: { modo: consultasParecidos === 1 ? 'lexico' : 'semantico', resultados: [{
      id: 'falla:LAB-AUD-1', tipo: 'falla', titulo: 'Ventilador de ensayo',
      referencia: 'Acta sintética', puntaje: 0.83,
    }] } });
  });
  await page.goto('/auditar');
  await expect(page.getByRole('heading', { name: 'Qué revisar primero', level: 1 })).toBeVisible();
  await expect(page.getByText('Tienes pocas horas de campo: empieza por aquí', { exact: true })).toBeVisible();

  const fecha = page.getByRole('group', { name: 'Inicio de la noche' });
  const lista = page.getByRole('list', { name: 'Intervenciones', exact: true });
  const tarjetas = lista.getByRole('listitem');
  await escribirFecha(fecha, noche);
  await page.getByRole('button', { name: 'Consultar noche' }).click();
  await expect(tarjetas).toHaveCount(3);
  await expect(tarjetas.first()).toContainText('Revisión de ventilación sintética');
  await expect(tarjetas.first()).toContainText('Cobertura 60');
  await expect(tarjetas.first().locator('.auditar-motivo')).toHaveText(
    'Va primero porque el plan indica riesgo alto.',
  );
  await expect(tarjetas.first().locator('.auditar-valor')).toHaveText('58');
  await expect(tarjetas.first().locator('.auditar-fuente-motivo')).toContainText('Plan sintético');
  await expect(tarjetas.nth(1).locator('.auditar-motivo')).toHaveText(
    'Va en el puesto 2 porque hubo 5 fallas recientes en su zona y sistema, aunque el plan indica riesgo bajo.',
  );
  await expect(tarjetas.nth(1).locator('.auditar-fuente-motivo')).toContainText('Historial sintético de pruebas');
  const tipografia = await tarjetas.first().locator('.auditar-valor').evaluate((cifra) => {
    const estilo = getComputedStyle(cifra);
    const fuentePrincipal = (familias: string) => familias.split(',')[0]?.replace(/['"]/g, '').trim();
    return {
      usaFuenteDato: fuentePrincipal(estilo.fontFamily) === fuentePrincipal(estilo.getPropertyValue('--fuente-dato')),
      numerales: estilo.fontVariantNumeric,
    };
  });
  expect(tipografia).toEqual({ usaFuenteDato: true, numerales: 'tabular-nums' });
  await expect(tarjetas.last()).toContainText('Sin puntaje');
  await expect(tarjetas.last()).toContainText('Inicio 22:00');
  await expect(tarjetas.last().locator('.auditar-motivo')).toHaveText(
    'Va en el puesto 3 porque le faltan datos para calcular su puntaje; esos trabajos van al final, por hora de inicio.',
  );

  const detalle = tarjetas.first().getByRole('button', { name: 'Ver fuentes y fallas parecidas', exact: true });
  expect(consultasParecidos).toBe(0);
  await detalle.focus();
  await page.keyboard.press('Enter');
  await expect(tarjetas.first().locator('dl').getByText('Historial sintético de pruebas', { exact: false })).toBeVisible();
  await expect(tarjetas.first().getByText('Sin dato', { exact: true }).first()).toBeVisible();
  const parecidos = tarjetas.first().getByRole('region', { name: 'Fallas parecidas' });
  const antecedente = parecidos.getByRole('listitem').filter({ hasText: 'Ventilador de ensayo' });
  await expect(antecedente.getByText('Fuente: Acta sintética', { exact: true })).toBeVisible();
  await expect(antecedente.getByText('Parecido, revisar', { exact: true })).toBeVisible();
  await expect(parecidos.getByText('Búsqueda por palabras', { exact: true })).toBeVisible();
  await expect(parecidos).not.toContainText(/0[.,]83|coseno/);
  await expect(tarjetas.first().getByRole('button', { name: 'Fallas parecidas', exact: true })).toHaveCount(0);
  expect(consultasParecidos).toBe(1);
  await detalle.press('Enter');
  await expect(antecedente).toBeHidden();
  await detalle.press('Enter');
  await expect(antecedente.getByText('Parecido, revisar · Similitud 0,830', { exact: true })).toBeVisible();
  await expect(antecedente.getByText('Fuente: Acta sintética', { exact: true })).toBeVisible();
  await expect(parecidos.getByText(/similitud del coseno/)).toBeVisible();
  expect(consultasParecidos).toBe(2);
  await detalle.press('Enter');

  await page.getByRole('button', { name: 'Ajustar cálculo' }).click();
  await page.getByLabel('Peso del plan').fill('10');
  await page.getByLabel('Peso de fallas').fill('90');

  const movimientoEsperado = await page.evaluate(() => {
    const muestra = document.body.appendChild(document.createElement('div'));
    muestra.style.animation = 'none var(--mov-reordenar)';
    const estilo = getComputedStyle(muestra);
    const duracion = Number.parseFloat(estilo.animationDuration) * 1000;
    const curva = estilo.animationTimingFunction;
    muestra.remove();

    const original = Element.prototype.animate;
    Element.prototype.animate = function (...args: Parameters<Element['animate']>) {
      const animation = original.apply(this, args);
      if (this instanceof HTMLElement && this.dataset.intervencion) {
        const tiempo = animation.effect?.getTiming();
        this.closest('ul')?.setAttribute('data-movimiento-observado', `${tiempo?.duration} ${tiempo?.easing}`);
      }
      return animation;
    };
    return { duracion, curva };
  });
  expect(movimientoEsperado.duracion).toBeGreaterThan(0);
  const movimiento = `${movimientoEsperado.duracion} ${movimientoEsperado.curva}`;

  const aplicar = page.getByRole('button', { name: 'Aplicar ajustes' });
  await aplicar.click();
  await expect(tarjetas.first()).toContainText('Revisión de bombeo sintética');
  await expect(tarjetas.first().locator('.auditar-motivo')).toHaveText('Va primero porque hubo 5 fallas recientes en su zona y sistema, aunque el plan indica riesgo bajo.');
  await expect(lista).toHaveAttribute('data-movimiento-observado', movimiento);
  await expect(aplicar).toBeFocused();

  await lista.evaluate((elemento) => elemento.removeAttribute('data-movimiento-observado'));
  await escribirFecha(fecha, siguiente);
  await page.getByRole('button', { name: 'Consultar noche' }).click();
  await expect(tarjetas).toHaveCount(1);
  await expect(tarjetas.first()).toContainText('Revisión de drenaje sintética');
  await expect(tarjetas.first().locator('.auditar-motivo')).toHaveText(
    'Va primero porque hubo 5 fallas recientes en su zona y sistema y el plan indica riesgo medio.',
  );
  await expect(lista).toHaveAttribute('data-movimiento-observado', movimiento);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await lista.evaluate((elemento) => elemento.removeAttribute('data-movimiento-observado'));
  await escribirFecha(fecha, noche);
  await page.getByRole('button', { name: 'Consultar noche' }).click();
  await expect(tarjetas).toHaveCount(3);
  await expect(lista).not.toHaveAttribute('data-movimiento-observado');

  await page.getByRole('button', { name: 'Ajustar cálculo' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Modo túnel' }).click();
  const inspeccionar = tarjetas.first().getByRole('link', { name: /^Inspeccionar Revisión de bombeo sintética/ });
  expect((await inspeccionar.boundingBox())?.height).toBe(44);
  expect((await inspeccionar.boundingBox())?.width).toBeLessThan((await tarjetas.first().boundingBox())!.width);
  await inspeccionar.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/inspeccion\/auditar-sintetica-fallas$/);
});

test('distingue una noche vacía de un error de conexión y permite reintentar', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/riesgo?*', (ruta) => ruta.abort());
  await page.goto('/auditar');
  await expect(page.getByRole('status')).toContainText('No se pudo consultar');
  await page.unroute('**/api/riesgo?*');
  await escribirFecha(page.getByRole('group', { name: 'Inicio de la noche' }), '2031-01-01');
  await page.getByRole('button', { name: 'Consultar noche' }).click();
  await expect(page.getByText('Aún no hay trabajos para esta noche')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cargar plan' })).toHaveAttribute('href', '/importar');
});

test('TMP-77 P2-1 abre Qué revisar primero con la fecha elegida en Noche', async ({ page }) => {
  await page.goto('/noche?noche=2026-12-10&confianza=baja');
  await page.getByRole('link', { name: 'Ver qué revisar primero' }).click({ timeout: 5_000 });
  await expect(page).toHaveURL(/\/auditar\?noche=2026-12-10$/);
  await comprobarFecha(page.getByRole('group', { name: 'Inicio de la noche' }), '2026-12-10');
  await expect(page.getByRole('list', { name: 'Intervenciones', exact: true })).toContainText('IOT-S-001');
});

test('explica en español qué falta y enfoca el segmento vacío antes de consultar', async ({ page }) => {
  await page.goto('/auditar?noche=2026-12-10');
  const fecha = page.getByRole('group', { name: 'Inicio de la noche' });
  const mes = fecha.getByRole('spinbutton', { name: 'mes', exact: true });
  const consultar = page.getByRole('button', { name: 'Consultar noche' });
  const aviso = 'Completa el día, el mes y el año.';
  await mes.press('Delete');
  await consultar.click();
  await expect(mes).toHaveAccessibleDescription(aviso);
  await expect(mes).toHaveAttribute('aria-valuetext', 'vacío');
  await expect(fecha).toHaveAttribute('aria-invalid', 'true');
  await expect(fecha).toHaveAccessibleDescription(aviso);
  await expect(mes).toBeFocused();
  await page.keyboard.type('12');
  await expect(fecha).not.toHaveAttribute('aria-invalid', 'true');
  const respuesta = page.waitForResponse((respuesta) => respuesta.url().endsWith('/api/riesgo?noche=2026-12-10'));
  await consultar.click();
  expect((await respuesta).ok()).toBe(true);
});
