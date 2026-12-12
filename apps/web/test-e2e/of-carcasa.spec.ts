import { expect, test } from '@playwright/test';

test('TMP-146: cinco destinos directos desde 1000 px y tres controles en el dock', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Principal' });
  await page.setViewportSize({ width: 999, height: 900 });
  await page.goto('/trabajos?vista=tablero');
  await expect(nav.getByRole('link')).toHaveText(['Trabajos', 'Cumplimiento']);
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect(nav.getByRole('link')).toHaveText(['Trabajos', 'Línea', 'Importar', 'Cumplimiento', 'Qué revisar primero']);
  await nav.getByRole('link', { name: 'Línea', exact: true }).click();
  await expect(page).toHaveURL(/\/trabajos\?.*vista=linea/);
  await expect(nav.getByRole('link', { name: 'Línea', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveTitle(/^Línea ·/);
  await expect(nav.getByRole('link', { name: 'Trabajos', exact: true })).not.toHaveAttribute('aria-current');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(nav.getByRole('link')).toHaveText(['Trabajos', 'Cumplimiento']);
  await expect(nav.getByRole('button', { name: 'Más', exact: true })).toBeVisible();
});

test('TMP-120: el Tab sigue el orden de la cabecera de escritorio', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/trabajos');
  const nav = page.getByRole('navigation', { name: 'Principal' });
  await expect(nav).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Saltar al contenido' })).toBeFocused();
  const enlaces = ['Trabajos', 'Línea', 'Importar', 'Cumplimiento', 'Qué revisar primero']
    .map((name) => nav.getByRole('link', { name, exact: true }));
  const mandos = [
    nav.getByRole('button', { name: 'Más', exact: true }),
    page.getByRole('button', { name: /^Sincronización/ }),
    page.getByRole('button', { name: /^Avisos/ }),
    page.getByRole('button', { name: 'Modo Túnel' }),
    page.getByRole('button', { name: 'Supervisor', exact: true }),
  ];
  for (const control of [...enlaces, ...mandos]) {
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
  }
});

for (const nocheDemo of [undefined, '2026-12-10']) {
  test(`TMP-136: la cabecera evita huecos grandes ${nocheDemo ? 'con' : 'sin'} PILAS_NOCHE_DEMO`, async ({ page }) => {
    if (nocheDemo) {
      await page.route('**/api/v2/sesion', async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json(), nocheDemo } });
      });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/trabajos?vista=tablero');
    await expect(page.locator('.pantalla.tb')).toBeVisible();
    if (nocheDemo) {
      await expect(page.locator('.chip-rol time:visible')).toHaveAttribute('datetime', nocheDemo);
    }
    expect(await page.locator('.pantalla.tb').boundingBox()).toMatchObject({ x: 0, width: 1280 });

    for (const ancho of [1440, 1280, 1100, 1024, 1000, 999, 900, 721, 390, 320]) {
      await page.setViewportSize({ width: ancho, height: 900 });
      for (const modo of ['claro', 'tunel']) {
        await page.evaluate((modo) => {
          const html = document.documentElement;
          if ((html.dataset.modo === 'tunel') !== (modo === 'tunel')) {
            document.querySelector<HTMLButtonElement>('.pilas-tren-toggle')!.click();
          }
        }, modo);
        await expect(page.getByRole('banner').getByRole('button', { name: /^(Supervisor|Sup\.)( Demo.*)?$/ })).toBeVisible();
        if (modo === 'tunel') await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
        else await expect(page.locator('html')).not.toHaveAttribute('data-modo', 'tunel');
        for (const escala of [100, 200]) {
          await page.evaluate((escala) => { document.documentElement.style.fontSize = `${escala}%`; }, escala);
          if (nocheDemo && ancho === 1280 && escala === 200) {
            await expect(page.locator('.chip-rol-fecha-corta')).toBeVisible();
          }
          await expect.poll(() => page.getByRole('banner').evaluate((barra) => {
            const { left, right } = barra.getBoundingClientRect();
            const controles = [...barra.querySelectorAll('.marca, nav a, nav button, .barra-controles button')]
              .map((elemento) => elemento.getBoundingClientRect()).filter(({ width, height }) => width && height);
            let hueco = 0;
            for (const { top, height } of controles) {
              const centro = top + height / 2;
              const fila = controles.filter((caja) => caja.top <= centro && caja.bottom >= centro).sort((a, b) => a.left - b.left);
              let borde = left;
              for (const caja of fila) {
                hueco = Math.max(hueco, caja.left - borde);
                borde = Math.max(borde, caja.right);
              }
              hueco = Math.max(hueco, right - borde);
            }
            const rol = barra.querySelector('.chip-rol')!.getBoundingClientRect();
            const marca = barra.querySelector('.marca')!.getBoundingClientRect();
            const mismaFila = innerWidth <= 390 ? controles.every(({ top, bottom }) => (
              top <= marca.top + marca.height / 2 && bottom >= marca.top + marca.height / 2
            )) && rol.width < innerWidth * 0.6 : true;
            return {
              tieneControles: controles.length >= 5,
              exceso: Math.max(0, Math.ceil(hueco) - 160),
              anchoDocumento: document.documentElement.scrollWidth,
              mismaFila,
              cajasSeparadas: hueco > 160
                ? controles.map(({ top, left, width }) => [top, left, width].map(Math.round))
                : [],
            };
          }), `${ancho} px en ${modo} al ${escala} %`).toEqual({
            tieneControles: true, exceso: 0, anchoDocumento: ancho, mismaFila: true, cajasSeparadas: [],
          });
        }
      }
    }
  });
}

for (const tunel of [false, true]) {
  test(`TMP-120: el mismo menú de rol funciona con teclado en ${tunel ? 'Túnel' : 'claro'}`, async ({ page }) => {
    await page.goto('/trabajos');
    if (tunel) await page.getByRole('button', { name: 'Modo Túnel' }).click();
    const supervisor = page.getByRole('button', { name: 'Supervisor', exact: true });
    await expect(supervisor).toHaveAttribute('aria-haspopup', 'menu');
    await supervisor.press('ArrowDown');
    const menu = page.getByRole('menu', { name: 'Rol simulado' });
    await expect(menu.getByRole('menuitemradio', { name: 'Supervisor', checked: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitemradio', { name: 'Mantenedor' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(supervisor).toBeFocused();
    await supervisor.press('Enter');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    const operador = page.getByRole('button', { name: 'Operador', exact: true });
    await expect(operador).toBeFocused();
    await expect(menu).toBeHidden();
    await page.reload();
    await expect(operador).toBeVisible();
  });
}

test('TMP-120: Túnel conserva contraste de lectura y de controles', async ({ page }) => {
  await page.goto('/trabajos');
  await page.getByRole('button', { name: 'Modo Túnel' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
  const pares = await page.locator('html').evaluate((html) => {
    const estilos = getComputedStyle(html);
    const color = (nombre: string) => estilos.getPropertyValue('--color-' + nombre).trim();
    const luminancia = (hex: string) => [0.2126, 0.7152, 0.0722].reduce((total, peso, i) => {
      const s = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
      return total + peso * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
    }, 0);
    const medir = (a: string, b: string, minimo: number) => {
      const l = luminancia(color(a)) + 0.05;
      const r = luminancia(color(b)) + 0.05;
      return { par: a + ' / ' + b, ratio: Math.max(l, r) / Math.min(l, r), minimo };
    };
    return [
      medir('tinta', 'fondo', 4.5),
      medir('tinta-suave', 'superficie-alta', 4.5),
      medir('activo-texto', 'activo-fondo', 4.5),
      medir('linea-control', 'superficie-alta', 3),
      medir('activo-borde', 'activo-fondo', 3),
      ...['conflicto', 'bloqueado', 'aprobado', 'pendiente'].flatMap((estado) => [
        medir(estado, estado + '-fondo', 4.5),
        medir(estado + '-borde', estado + '-fondo', 3),
      ]),
    ];
  });
  for (const { par, ratio, minimo } of pares) expect(ratio, par).toBeGreaterThanOrEqual(minimo);
});


// UI-0700: Más ya no lista páginas internas ni el crédito de los iconos; las direcciones siguen abiertas
// y la atribución CC BY queda en el pie de la carcasa y en el de la Guía.
test('UI-0700: Más no lista Marca Pilas, Relevo QR ni Sistema de diseño; el crédito vive en la Guía', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/trabajos');
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('button', { name: 'Más', exact: true }).press('Enter');
  const mas = page.getByRole('dialog', { name: 'Más destinos' });
  await expect(mas.getByRole('link', { name: 'API', exact: true })).toHaveAttribute('href', '/conectar-ia');
  for (const interna of ['Marca Pilas', 'Relevo QR', 'Sistema de diseño v4', 'Iconos de Streamline']) {
    await expect(mas.getByRole('link', { name: interna })).toHaveCount(0);
  }
  await page.keyboard.press('Escape');
  await expect(mas).toBeHidden();
  await page.goto('/sistema');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto('/trabajos');
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Trabajos', exact: true }).focus();
  await page.keyboard.press('Control+j');
  const guia = page.getByRole('dialog', { name: 'Guía de la noche' });
  await expect(guia.getByRole('link', { name: 'Iconos de Streamline' })).toHaveAttribute('href', 'https://streamlinehq.com');
  await expect(guia.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
});

for (const vista of ['Lista', 'Tablero']) {
  test(`TMP-136: Trabajos vuelve a ${vista} desde Línea`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/trabajos');
    const opcion = page.getByRole('radio', { name: vista, exact: true });
    const guardarVista = async (nombre: string) => {
      await page.getByRole('radio', { name: nombre, exact: true }).check();
      await expect.poll(() => page.evaluate(() => JSON.parse(
        localStorage.getItem('pilas:tablero:preferencias') ?? '{}',
      ).vista)).toBe(nombre.toLowerCase().replace('í', 'i'));
    };
    // TABLERO-INICIO (TMP-156): Trabajos abre en Tablero; para guardar Tablero hay que salir antes de él.
    if (vista === 'Tablero') await guardarVista('Lista');
    await guardarVista(vista);
    const nav = page.getByRole('navigation', { name: 'Principal' });
    for (const desdeCabecera of [true, false]) {
      if (desdeCabecera) await nav.getByRole('link', { name: 'Línea', exact: true }).click();
      else await guardarVista('Línea');
      await expect(page).toHaveTitle(/^Línea ·/);
      if (!desdeCabecera) await page.reload();
      const trabajos = nav.getByRole('link', { name: 'Trabajos', exact: true });
      await expect(trabajos).toHaveAttribute('href', new RegExp(`[?&]vista=${vista.toLowerCase()}`));
      await trabajos.click();
      await expect(page).toHaveTitle(/^Trabajos ·/);
      await expect(opcion).toBeChecked();
    }
  });
}

for (const { ancho, hasTouch } of [{ ancho: 1280, hasTouch: false }, { ancho: 390, hasTouch: true }]) {
  test(`TMP-146: Más y Rol comparten la pausa y los atajos se adaptan al puntero a ${ancho} px`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width: ancho, height: 844 }, hasTouch });
    try {
      const page = await context.newPage();
      await page.goto('/cumplimiento');
      const html = page.locator('html');
      const mas = page.getByRole('navigation', { name: 'Principal' }).getByRole('button', { name: 'Más', exact: true });
      const panel = page.getByRole('dialog', { name: 'Más destinos' });
      const rol = page.getByRole('button', { name: 'Supervisor', exact: true });
      const menu = page.getByRole('menu', { name: 'Rol simulado' });

      await mas.press('Enter');
      await expect(panel.getByRole('link', { name: 'Iconos de Streamline' })).toHaveCount(0);
      const atajos = panel.getByRole('list', { name: 'Atajos de teclado' });
      if (hasTouch) await expect(atajos).toBeHidden();
      else await expect(atajos).toBeVisible();
      const pausa = panel.getByRole('button', { name: 'Pausar animaciones' });
      await pausa.press('Enter');
      await expect(html).toHaveAttribute('data-animaciones-pausadas', '');
      await expect(panel.getByRole('button', { name: 'Reanudar animaciones' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(mas).toBeFocused();

      await page.reload();
      await rol.press('ArrowDown');
      await expect(menu).toHaveAccessibleDescription('Roles simulados: cambia lo que ves, no los permisos');
      await page.keyboard.press('End');
      await expect(menu.getByRole('menuitem', { name: 'Reanudar animaciones' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(html).not.toHaveAttribute('data-animaciones-pausadas');
      await expect(menu).toBeHidden();
      await expect(rol).toBeFocused();
    } finally {
      await context.close();
    }
  });
}

test('TMP-146: con la cola vacía el popover de sincronización no ofrece reintentar', async ({ page }) => {
  await page.goto('/cumplimiento');
  await page.getByRole('button', { name: 'Sincronización: Sincronizado' }).click();
  const popover = page.getByRole('dialog', { name: 'Sincronización' });
  await expect(popover.getByText(/Nada en cola/)).toBeVisible();
  await expect(popover.getByRole('button', { name: /Reintentar ahora/ })).toHaveCount(0);
});

test('TMP-146: la ruta conserva el alto y la posición de los mandos de cabecera', async ({ page }) => {
  await page.goto('/trabajos?vista=tablero');
  const banner = page.getByRole('banner');
  const nav = page.getByRole('navigation', { name: 'Principal' });
  const medir = () => banner.evaluate((barra) => {
    const medirCaja = (elemento: Element) => {
      const { x, y, width, height } = elemento.getBoundingClientRect();
      return [x, y, width, height].map((valor) => Math.round(valor * 10) / 10);
    };
    return [medirCaja(barra), ...[...barra.querySelectorAll(
      'nav a, nav button, .estado-sincronizacion__boton, .pilas-tren-toggle, .chip-rol',
    )].map(medirCaja)];
  });
  await page.getByRole('button', { name: 'Sincronización: Sincronizado' }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const ancho of [1440, 1280, 1100, 1024, 1000, 900, 390, 320]) {
    await page.setViewportSize({ width: ancho, height: 900 });
    await expect(nav.getByRole('link')).toHaveCount(ancho >= 1000 ? 5 : 2);
    const enTrabajos = await medir();
    await nav.getByRole('link', { name: 'Cumplimiento' }).click();
    await expect(page).toHaveTitle(/^Cumplimiento ·/);
    expect(await medir(), `cabecera a ${ancho} px`).toEqual(enTrabajos);
    await nav.getByRole('link', { name: 'Trabajos' }).click();
    await expect(page).toHaveTitle(/^Trabajos ·/);
  }
});
