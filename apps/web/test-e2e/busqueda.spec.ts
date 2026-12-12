import { expect, test } from '@playwright/test';
import { generar, NOCHE } from './fixtures/tablero-medidas.js';

test.use({ serviceWorkers: 'block' });

test('abre la paleta con el teclado, filtra y abre una intervención con Enter', async ({ page }) => {
  await page.route('**/api/busqueda?*', async (ruta) => {
    const query = new URL(ruta.request().url()).searchParams;
    await ruta.fulfill({
      json: { modo: 'lexico', parcial: true, resultados: query.get('tipo') === 'intervencion' ? [{
        id: 'intervencion:plan-sintetico', tipo: 'intervencion', titulo: 'Revisar motor del taller de pruebas', descripcion: 'Taller sintético · turno 2',
        referencia: 'FIC-081', intervencionId: 'plan-sintetico', puntaje: 1.4,
      }] : [] },
    });
  });
  await page.goto('/importar');
  await expect(page.getByRole('heading', { name: 'Importar', exact: true })).toBeVisible();
  const disparador = page.getByRole('button', { name: 'Buscar', exact: true });
  await expect(disparador).toBeVisible();
  await page.keyboard.press('Control+k');
  const paleta = page.getByRole('dialog', { name: 'Buscar trabajos o preguntar a Pilas' });
  const campo = paleta.getByRole('searchbox', { name: 'Texto de búsqueda' });
  await expect(campo).toBeFocused();
  await campo.fill('motor');
  await expect(paleta.getByRole('status')).toContainText('No hay coincidencias. Prueba con otra palabra o cambia el filtro.');
  await expect(paleta.getByRole('status')).toContainText('Se buscó en parte del historial.');
  const tipos = paleta.getByRole('group', { name: 'Tipo de resultado' });
  await expect(tipos.getByRole('button', { name: 'Todo', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const trabajos = tipos.getByRole('button', { name: 'Trabajos', exact: true });
  await trabajos.focus();
  await trabajos.press('Enter');
  await expect(trabajos).toHaveAttribute('aria-pressed', 'true');
  await expect(paleta.getByText('Búsqueda por palabras (BM25)')).toBeVisible();
  const grupo = paleta.getByRole('group', { name: 'Trabajos', exact: true });
  await expect(grupo.getByText('FIC-081')).toBeVisible();
  await expect(grupo.getByText('Taller sintético · turno 2')).toBeVisible();
  await expect(grupo.locator('mark')).toHaveText('motor');
  await campo.focus();
  await page.keyboard.press('ArrowDown');
  const enlace = paleta.getByRole('link', { name: /Revisar motor/ });
  await expect(enlace).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(campo).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  // ADR 0011 (TABLERO-UI-FIX, P1-4): un trabajo abre su ficha; los hallazgos siguen yendo a la entrega.
  await expect(page).toHaveURL(/\/trabajo\/plan-sintetico(\?|$)/);
  await expect(paleta).toBeHidden();

  await disparador.click();
  await expect(campo).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(paleta).toBeHidden();
  await expect(disparador).toBeFocused();
});

test('una avería de conexión permite reintentar sin presentar resultados anteriores', async ({ page }) => {
  let llamadas = 0;
  await page.route('**/api/busqueda?*', async (ruta) => {
    llamadas++;
    if (llamadas === 1) return ruta.abort();
    return ruta.fulfill({ json: { modo: 'lexico', resultados: [] } });
  });
  await page.goto('/importar');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  const paleta = page.getByRole('dialog', { name: 'Buscar trabajos o preguntar a Pilas' });
  await paleta.getByRole('searchbox', { name: 'Texto de búsqueda' }).fill('interruptor');
  await expect(paleta.getByRole('status')).toHaveText('No se pudo consultar la búsqueda local.');
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(paleta.getByRole('status')).toContainText('No hay coincidencias. Prueba con otra palabra o cambia el filtro.');
  await expect(page.getByRole('searchbox', { name: 'Texto de búsqueda' })).toBeFocused();
});

test('muestra el puntaje de un antecedente solo al abrir Fallas parecidas', async ({ page }) => {
  const trabajo = generar(6, 'Plan sintético').find(({ estado }) => estado === 'aprobada')!;
  const idPlan = trabajo.id;
  await page.route('**/api/v2/tablero?*', (ruta) => ruta.fulfill({
    json: { desde: NOCHE, hasta: NOCHE, rol: 'supervisor', generadoEn: trabajo.actualizadoEn, trabajos: [trabajo] },
  }));
  let consultas = 0;
  await page.route(`**/api/busqueda/parecidos/${idPlan}`, async (ruta) => {
    consultas++;
    await ruta.fulfill({
      json: { modo: 'semantico', resultados: [{
        id: 'falla:FIC-13', tipo: 'falla', titulo: 'Motor de ensayo inmóvil',
        referencia: 'Acta sintética FIC-13', puntaje: 0.86,
      }] },
    });
  });
  await page.route('**/api/busqueda?*', (ruta) => ruta.fulfill({
    json: { modo: 'semantico', resultados: [{
      id: `intervencion:${idPlan}`, tipo: 'intervencion', titulo: 'Motor de prueba',
      intervencionId: idPlan, puntaje: 0.9,
    }] },
  }));
  await page.goto('/importar');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  const campo = page.getByRole('searchbox', { name: 'Texto de búsqueda' });
  await campo.fill('motor');
  await expect(page.getByRole('link', { name: /Motor de prueba/ })).toBeVisible();
  await campo.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/trabajo/${idPlan}$`));
  const ficha = page.getByRole('region', { name: trabajo.titulo });
  await expect(ficha.getByRole('group', { name: 'Acción del trabajo' })).toContainText('Trabajo aprobado');
  const sugerencias = ficha.getByRole('button', { name: 'Fallas parecidas', exact: true });
  await expect(sugerencias).toBeVisible();
  await expect(sugerencias).toHaveAttribute('aria-expanded', 'false');
  await expect(ficha.getByText('Motor de ensayo inmóvil')).toBeHidden();
  expect(consultas).toBe(0);
  await sugerencias.press('Enter');
  const antecedente = ficha.getByRole('listitem').filter({ hasText: 'Motor de ensayo inmóvil' });
  await expect(antecedente.getByText('Parecido, revisar · Similitud 0,860', { exact: true })).toBeVisible();
  await expect(antecedente.getByText('Fuente: Acta sintética FIC-13', { exact: true })).toBeVisible();
  await expect(ficha.getByText(/similitud del coseno/)).toBeVisible();
  expect(consultas).toBe(1);
  await sugerencias.press('Enter');
  await expect(antecedente).toBeHidden();
});

test('Documentos busca en sus tipos y agrupa las coincidencias', async ({ page }) => {
  await page.route('**/api/busqueda?*', async (ruta) => {
    const tipo = new URL(ruta.request().url()).searchParams.get('tipo');
    const resultados = tipo === 'regla' || tipo === 'falla' || tipo === 'checklist' ? [{
      id: `${tipo}:FIC-10`, tipo, titulo: `Motor de ensayo · ${tipo}`, referencia: 'FIC-10', puntaje: 1,
    }] : [];
    await ruta.fulfill({ json: { modo: 'lexico', resultados } });
  });
  await page.goto('/importar');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  const paleta = page.getByRole('dialog', { name: 'Buscar trabajos o preguntar a Pilas' });
  await paleta.getByRole('button', { name: 'Documentos', exact: true }).click();
  await paleta.getByRole('searchbox').fill('motor');
  await expect(paleta.getByRole('group', { name: 'Fallas', exact: true })).toContainText('Motor de ensayo · falla');
  await expect(paleta.getByRole('group', { name: 'Reglas', exact: true })).toContainText('Motor de ensayo · regla');

  await paleta.getByRole('button', { name: 'Lista de chequeo', exact: true }).click();
  await expect(paleta.getByRole('group', { name: 'Reglas', exact: true })).toHaveCount(0);
  const campo = paleta.getByRole('searchbox');
  const punto = paleta.getByRole('button', { name: /Motor de ensayo · checklist/ });
  await expect(punto).toBeVisible();
  await campo.press('ArrowDown');
  await expect(punto).toBeFocused();
  await punto.press('Enter');
  await expect(punto).toHaveAttribute('aria-expanded', 'true');
});

test('TMP-136: la segunda fila enfocada queda entera a 320 × 640 al 200 %', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route('**/api/busqueda?*', (ruta) => ruta.fulfill({
    json: { modo: 'lexico', resultados: ['Revisar', 'Probar'].map((accion, i) => ({
      id: `intervencion:bomba-${i}`, tipo: 'intervencion',
      titulo: `${accion} la bomba de drenaje en el taller de pruebas`,
      descripcion: 'Intervención sintética para comprobar el recorrido con teclado',
      intervencionId: `bomba-${i}`, referencia: `FIC-0${i}`, puntaje: 1,
    })) },
  }));
  await page.goto('/importar');
  await expect(page.getByRole('button', { name: 'Buscar', exact: true })).toBeVisible();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await page.keyboard.press('Control+k');
  const paleta = page.getByRole('dialog', { name: 'Buscar trabajos o preguntar a Pilas' });
  const campo = paleta.getByRole('searchbox');
  await campo.fill('bomba');
  const segunda = paleta.getByRole('link', { name: /Probar la bomba/ });
  await expect(segunda).toBeVisible();
  await campo.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(segunda).toBeFocused();
  await expect.poll(() => segunda.evaluate((fila) => {
    const { left, right, top, bottom } = fila.getBoundingClientRect();
    const borde = fila.closest('.busqueda-paleta')!.getBoundingClientRect();
    const x = (left + right) / 2;
    return top >= borde.top && bottom <= borde.bottom && left >= borde.left && right <= borde.right
      && [top + 2, (top + bottom) / 2, bottom - 2].every((y) => fila.contains(document.elementFromPoint(x, y)));
  })).toBe(true);
  await page.keyboard.press('Home');
  await expect(paleta.getByRole('link', { name: /Revisar la bomba/ })).toBeFocused();
  await page.keyboard.press('End');
  await expect(paleta.getByRole('button', { name: /Preguntar a Pilas/ })).toBeFocused();
});
