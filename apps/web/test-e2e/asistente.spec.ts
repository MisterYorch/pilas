import { expect, test, type Page } from '@playwright/test';
import { elegirRol } from './fixtures/rol.js';
import { entregaPrueba, indicadoresPrueba, nochePrueba, sesionPrueba } from './fixtures/asistente/datos.js';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/noche') return route.fulfill({ json: nochePrueba });
    if (pathname === '/api/v2/sesion') {
      const id = route.request().headers()['x-actor-id'];
      const actor = sesionPrueba.actores.find((cuenta) => cuenta.id === id) ?? sesionPrueba.actor;
      return route.fulfill({ json: { ...sesionPrueba, actor } });
    }
    if (pathname === '/api/v2/indicadores') return route.fulfill({ json: indicadoresPrueba });
    if (pathname === '/api/entrega/ABC-1') return route.fulfill({ json: entregaPrueba });
    if (pathname === '/api/eventos') return route.fulfill({ json: [] });
    return route.fulfill({ status: 404 });
  });
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00Z'));
  await page.goto('/noche');
  await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
});

async function abrirPorTeclado(page: Page) {
  await page.keyboard.press('Control+j');
  const dialogo = page.getByRole('dialog', { name: 'Guía de la noche' });
  const entrada = dialogo.getByRole('textbox', { name: 'Pregunta u orden', exact: true });
  await expect(entrada).toBeFocused();
  return { dialogo, entrada };
}

test('teclado: consulta conflictos, comprueba los pasos y abre el dato de origen', async ({ page }) => {
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await page.keyboard.type('choques de esta noche');
  await entrada.press('Enter');
  await expect(dialogo.getByText('Conflictos por confianza: 1 alta, 0 media y 1 baja')).toBeVisible();
  await expect(dialogo.getByText('hecho', { exact: true })).toHaveCount(2);
  const enlace = dialogo.getByRole('link', { name: 'Línea · C-2' });
  await expect(enlace).toHaveAttribute('href', '/noche?confianza=baja&noche=2026-12-09&conflicto=C-2');
  await enlace.focus();
  await page.keyboard.press('Enter');
  await expect(dialogo).not.toBeVisible();
  await expect(page).toHaveURL(/conflicto=C-2/u);
  await expect(page.getByRole('main')).toBeFocused();
});

test('teclado: busca con el doble léxico y recupera la noche sin red', async ({ page, context }) => {
  const disparador = page.getByRole('button', { name: 'Buscar trabajos o preguntar a Pilas', exact: true });
  await disparador.focus();
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await page.keyboard.type('busca bomba');
  await entrada.press('Enter');
  await expect(dialogo.getByText('Revisar bomba de drenaje')).toBeVisible();
  await expect(dialogo.getByRole('link', { name: 'Línea' })).toHaveAttribute('href', '/noche?confianza=baja&noche=2026-12-09&trabajo=ABC-1');
  await page.keyboard.press('Escape');
  await expect(dialogo).not.toBeVisible();
  await expect(disparador).toBeFocused();

  // Playwright sirve las rutas interceptadas aun sin red; fuerza el fallo de transporte.
  await page.route('**/api/**', (route) => route.abort('internetdisconnected'));
  await context.setOffline(true);
  await abrirPorTeclado(page);
  await entrada.fill('busca bomba');
  await entrada.press('Enter');
  await expect(dialogo.getByText('Sin red', { exact: true })).toBeVisible();
  await expect(dialogo.locator('.asistente-mascota')).toHaveAttribute('data-estado', 'sin-red');
  await expect(dialogo.locator('.asistente-mascota .pilas-animada')).toHaveAttribute('data-estado', 'alerta');
  await expect(dialogo.getByText('Revisar bomba de drenaje')).toHaveCount(2);
  await expect(dialogo.getByText(/Lectura guardada/)).toBeVisible();
});

test('teclado: recupera las causas de bloqueo en una hoja móvil', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await page.keyboard.insertText('¿Qué falta para aprobar OT-1?');
  await entrada.press('Enter');
  await expect(dialogo.getByText('R05. Cierra el hallazgo crítico de la inspección.')).toBeVisible();
  await expect(dialogo.getByText('hecho', { exact: true })).toHaveCount(3);
  await expect(dialogo.getByRole('link', { name: /ABC-1/ }).first()).toHaveAttribute('href', '/entrega/ABC-1');
  const caja = await dialogo.boundingBox();
  expect(caja?.width).toBe(390);
  expect((caja?.y ?? 0) + (caja?.height ?? 0)).toBe(844);
});

test('la consulta de zona muestra etapas de los trabajos y una lectura pendiente', async ({ page }) => {
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await entrada.fill('Estado de');
  await dialogo.getByRole('button', { name: 'Estado de la zona…', exact: true }).click();
  await expect(entrada).toHaveValue('Estado de la zona ');
  await entrada.fill('Estado de la zona Z-1');
  await entrada.press('Enter');

  await expect(dialogo.getByRole('heading', { name: 'Estado de la zona · Zona Ámbar', exact: true })).toBeVisible();
  await expect(dialogo.getByText('OT-1 · Etapa registrada: verificada.', { exact: true })).toBeVisible();
  await expect(dialogo.getByText('OT-3 · Estado pendiente de consulta.', { exact: true })).toBeVisible();
  await expect(dialogo.getByRole('link', { name: 'Ver entrega del trabajo · ABC-1', exact: true }).last())
    .toHaveAttribute('href', '/entrega/ABC-1');
  await expect(dialogo).not.toContainText(/liberación de vía|compuertas liberadas/iu);
});

test('valida una pregunta vacía y deja elegir una sugerencia con teclado', async ({ page }) => {
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await entrada.press('Enter');
  await expect(dialogo.getByRole('alert')).toContainText('Escribe una pregunta o elige una sugerencia');
  await expect(entrada).toBeFocused();
  // Entre las sugerencias y la pregunta están los dos enlaces de créditos de los iconos.
  for (let i = 0; i < 5; i += 1) await page.keyboard.press('Shift+Tab');
  await expect(dialogo.getByRole('button', { name: 'Qué miro esta noche' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(entrada).toBeFocused();
  await expect(entrada).toHaveValue('Qué miro esta noche');
});

test('descarga un Excel solo después de confirmar el corte del informe', async ({ page }) => {
  await page.route('**/api/v2/exportar?**', (route) => {
    expect(new URL(route.request().url()).searchParams.get('corte')).toBe('7');
    expect(route.request().headers()['x-servidor-id']).toBe(sesionPrueba.servidorId);
    return route.fulfill({
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      body: Buffer.from('Archivo sintético de prueba'),
    });
  });
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await page.keyboard.type('exporta el cumplimiento');
  const descarga = page.waitForEvent('download');
  await entrada.press('Enter');
  expect((await descarga).suggestedFilename()).toBe('ventana-segura.xlsx');
  await expect(dialogo.getByText('Descarga de Excel iniciada · corte 7')).toBeVisible();
});


test('usa el índice del corte cuando está disponible y conserva la referencia del documento', async ({ page }) => {
  await page.route('**/api/busqueda?**', (route) => {
    expect(new URL(route.request().url()).searchParams.get('q')).toBe('bomba');
    expect(route.request().headers()['x-actor-id']).toBe('supervisor');
    return route.fulfill({ json: { modo: 'semantico', resultados: [{
      id: 'actividad:LAB-1', titulo: 'Revisar drenaje', referencia: 'LAB-1 · catálogo sintético',
    }] } });
  });
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await page.keyboard.type('busca bomba');
  await entrada.press('Enter');
  await expect(dialogo.getByRole('heading', { name: 'Coincidencias por significado' })).toBeVisible();
  await dialogo.getByRole('link', { name: 'Ver ficha del índice' }).click();
  await expect(dialogo.getByText('LAB-1 · catálogo sintético', { exact: true })).toBeVisible();
  await expect(dialogo.getByText('actividad:LAB-1', { exact: true })).toBeVisible();
});


test('el doble no cruza el alcance empresarial al cambiar a Mantenedor', async ({ page }) => {
  await elegirRol(page, 'Mantenedor');
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await page.keyboard.type('busca bomba');
  await entrada.press('Enter');
  await expect(dialogo.getByText(/El índice de tu empresa no está disponible/).first()).toBeVisible();
  await expect(dialogo.getByText('Revisar bomba de drenaje')).toHaveCount(0);
});

test('responde una pregunta libre con fuentes por ID y conserva la conversación al navegar', async ({ page }) => {
  const primera = '¿Qué se revisa cuando falla el drenaje?';
  const segunda = '¿Cuál es la capital de Japón?';
  await page.route('**/api/busqueda?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('limite')).toBe('3');
    expect(route.request().headers()['x-actor-id']).toBe('supervisor');
    return route.fulfill({ json: {
      modo: 'semantico',
      resultados: params.get('q') === primera ? [
        { id: 'intervencion:ABC-1', tipo: 'intervencion', titulo: 'Revisar drenaje', referencia: 'OT-1', intervencionId: 'ABC-1', puntaje: 0.91 },
        { id: 'checklist:LAB-2', tipo: 'checklist', titulo: 'Comprobar la presión', descripcion: 'Fuente sintética', puntaje: 0.86 },
        { id: 'falla:LAB-3', tipo: 'falla', titulo: 'Tapa floja', puntaje: 0.82 },
      ] : [{ id: 'falla:LAB-3', tipo: 'falla', titulo: 'Tapa floja', puntaje: 0.82 }],
    } });
  });
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await entrada.fill(primera);
  await entrada.press('Enter');
  await expect(dialogo.getByRole('heading', { name: 'Parecido por significado', exact: true })).toBeVisible();
  await expect(dialogo.getByText('Intervención · OT-1', { exact: true })).toBeVisible();
  await expect(dialogo.getByText('Punto de checklist', { exact: true })).toBeVisible();
  await expect(dialogo.getByText('Tapa floja')).toHaveCount(0);
  const ficha = dialogo.getByRole('link', { name: 'Ver ficha del índice' });
  const fragmento = await ficha.getAttribute('href');
  expect(await dialogo.locator('details.asistente-ficha').getAttribute('id')).toContain('checklist:LAB-2');
  expect(decodeURIComponent(fragmento!.slice(1))).toBe(await dialogo.locator('details.asistente-ficha').getAttribute('id'));
  await ficha.press('Enter');
  await expect(dialogo.getByText('Fuente sintética')).toBeVisible();
  await expect(dialogo.getByText('Ficha del índice', { exact: true })).toBeFocused();
  await dialogo.getByRole('link', { name: 'Ver entrega del trabajo · ABC-1' }).click();
  await expect(page).toHaveURL(/\/entrega\/ABC-1$/u);

  await abrirPorTeclado(page);
  await dialogo.getByText('Preguntas sugeridas', { exact: true }).click();
  await expect(dialogo.getByRole('button', { name: 'Estado de la zona…' })).toBeVisible();
  await expect(dialogo.getByText(primera, { exact: true })).toBeVisible();
  await entrada.fill(segunda);
  await entrada.press('Enter');
  await expect(dialogo.getByRole('status')).toContainText('No encontré coincidencias suficientes');
  await expect(dialogo.getByText(segunda, { exact: true })).toBeVisible();
  await expect(dialogo.getByText(primera, { exact: true })).toBeVisible();

  await page.keyboard.press('Escape');
  await elegirRol(page, 'Mantenedor');
  await abrirPorTeclado(page);
  await expect(dialogo.getByText(primera, { exact: true })).toHaveCount(0);
  await expect(dialogo.getByText(segunda, { exact: true })).toHaveCount(0);
});

test('avisa del criterio BM25 con resultados', async ({ page }) => {
  await page.route('**/api/busqueda?**', (route) => route.fulfill({ json: { modo: 'lexico', resultados: [
    { id: 'incidente:LAB-5', tipo: 'incidente', titulo: 'Válvula sin presión', referencia: 'Acta sintética', puntaje: 0.24 },
  ] } }));
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await entrada.fill('¿Qué pasó con la válvula?');
  await entrada.press('Enter');
  await expect(dialogo.getByRole('heading', { name: 'Coincidencia de palabras', exact: true })).toBeVisible();
  await expect(dialogo.getByText('Búsqueda local con BM25.', { exact: true })).toBeVisible();
  await expect(dialogo.getByRole('link', { name: 'Ver ficha del índice' })).toBeVisible();
});

test('avisa del criterio BM25 con un alcance vacío sin atribuirlo al modelo', async ({ page }) => {
  await elegirRol(page, 'Mantenedor');
  await page.route('**/api/busqueda?**', (route) => {
    expect(route.request().headers()['x-actor-id']).toBe('mantenedor');
    return route.fulfill({ json: { modo: 'lexico', resultados: [] } });
  });
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await entrada.fill('¿Qué trabajos hay sobre la válvula?');
  await entrada.press('Enter');
  await expect(dialogo.getByRole('status')).toContainText('No encontré coincidencias suficientes');
  await expect(dialogo.getByRole('status')).toContainText('Búsqueda local con BM25.');
  await expect(dialogo.getByText(/modelo semántico no disponible/iu)).toHaveCount(0);
});

test('TMP-136: Pilas piensa durante la consulta y celebra la respuesta con un gesto breve', async ({ page }) => {
  let entregar!: () => void;
  const consulta = new Promise<void>((resolve) => { entregar = resolve; });
  await page.route('**/api/busqueda?**', async (ruta) => {
    await consulta;
    await ruta.fulfill({ json: { modo: 'lexico', resultados: [
      { id: 'incidente:LAB-5', tipo: 'incidente', titulo: 'Válvula sin presión', referencia: 'Acta sintética', puntaje: 0.24 },
    ] } });
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const { dialogo, entrada } = await abrirPorTeclado(page);
  const mascota = dialogo.locator('.asistente-mascota .pilas-animada');
  await expect(mascota).toHaveAttribute('data-estado', 'reposo');
  try {
    await entrada.fill('¿Cómo se revisa la válvula sintética?');
    await entrada.press('Enter');
    await expect(mascota).toHaveAttribute('data-estado', 'pensando');
    await expect(dialogo.locator('.asistente-estado')).not.toHaveAttribute('aria-live');
    await expect(dialogo.getByText('Pensando…', { exact: true })).toBeVisible();
    const gesto = await mascota.locator('.m-ojos').evaluate((ojos) => {
      const estilo = getComputedStyle(ojos);
      return { nombre: estilo.animationName, segundos: parseFloat(estilo.animationDuration), vueltas: estilo.animationIterationCount };
    });
    expect(gesto.nombre).toBe('pilas-repaso');
    expect(gesto.segundos).toBeGreaterThan(0);
    expect(gesto.segundos).toBeLessThan(5);
    expect(gesto.vueltas).toBe('1');
  } finally {
    entregar();
  }
  await expect(dialogo.getByRole('heading', { name: 'Coincidencia de palabras', exact: true })).toBeVisible();
  await expect(mascota).toHaveAttribute('data-estado', 'celebra');
});

test('OF-CARCASA-P2 P2-1: sin coincidencias la guía no celebra', async ({ page }) => {
  await page.route('**/api/busqueda?**', (ruta) => ruta.fulfill({ json: { modo: 'lexico', resultados: [] } }));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const { dialogo, entrada } = await abrirPorTeclado(page);
  await entrada.fill('¿Qué falta para cerrar la noche?');
  await entrada.press('Enter');
  await expect(dialogo.getByRole('status')).toContainText('No encontré coincidencias suficientes');
  const mascota = dialogo.locator('.asistente-mascota');
  await expect(mascota).toHaveAttribute('data-estado', 'reposo');
  await expect(mascota.locator('.pilas-animada')).not.toHaveAttribute('data-estado', 'celebra');
  await expect(dialogo.getByText('Consulta lista', { exact: true })).toHaveCount(0);
});

for (const pausa of ['global', 'movimiento reducido']) {
  test(`TMP-136: la guía conserva la pose fija con ${pausa}`, async ({ page }) => {
    if (pausa === 'global') {
      await page.goto('/marca');
      await page.getByRole('button', { name: 'Pausar animaciones' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-animaciones-pausadas', '');
    } else {
      await page.emulateMedia({ reducedMotion: 'reduce' });
    }
    const { dialogo } = await abrirPorTeclado(page);
    const mascota = dialogo.locator('.asistente-mascota .pilas-animada');
    await expect(mascota).toHaveAttribute('data-estado', 'reposo');
    expect(await mascota.evaluate((tren) => tren.getAnimations({ subtree: true }).length)).toBe(0);
  });
}
