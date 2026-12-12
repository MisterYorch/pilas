import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { expect, test, type Page } from '@playwright/test';
import { elegirRol } from './fixtures/rol.js';
import { iniciarServidorVite } from './fixtures/servidor-vite.js';
import { entornoEntrega, fotosEntrega } from '../../api/test/entrega-fixture.js';

function grupo(page: Page, titulo: string) {
  return page.getByRole('region', { name: new RegExp(`^${titulo} `) });
}

async function observarResaltados(page: Page, id: string) {
  const resaltados = new Map<string, string>();
  await page.exposeFunction('registrarResaltado', (estado: string, animacion: string) => {
    resaltados.set(estado, animacion);
  });
  await page.locator('.trabajos-grupos').evaluate((grupos, id) => {
    const { registrarResaltado } = window as typeof window & {
      registrarResaltado: (estado: string, animacion: string) => Promise<void>;
    };
    // Una consulta posterior puede quitar data-movido. Registra la marca cuando React la aplica.
    new MutationObserver(() => {
      const fila = document.getElementById(`trabajo-${id}`);
      if (!fila?.hasAttribute('data-movido')) return;
      const estado = fila.closest('[data-estado]')?.getAttribute('data-estado');
      if (estado) void registrarResaltado(estado, getComputedStyle(fila).animationName);
    }).observe(grupos, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-movido'] });
  }, id);
  return resaltados;
}

/** API de entrega en memoria con lo que planifique `preparar`, y la web servida contra ella. */
async function montarTurno(preparar: (entorno: ReturnType<typeof entornoEntrega>) => Promise<unknown>) {
  const entorno = entornoEntrega();
  const api = serve({ fetch: entorno.fetch, hostname: '127.0.0.1', port: 0 });
  const cerrarApi = async () => {
    await new Promise<void>((resolver) => api.close(() => resolver()));
    entorno.cerrar();
  };
  try {
    await preparar(entorno);
    if (!api.listening) await new Promise<void>((resolver) => api.once('listening', resolver));
    const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
    const web = await iniciarServidorVite([{
      name: 'api-de-trabajos',
      config: () => ({ server: { proxy: {
        '/api': { target: apiUrl, rewrite: (ruta) => ruta.replace(/^\/api/, '') },
      } } }),
    }]);
    return { entorno, origen: web.origen, cerrar: async () => { await web.cerrar(); await cerrarApi(); } };
  } catch (error) {
    await cerrarApi();
    throw error;
  }
}

/** Escucha desde ya la animación de cambio de grupo de las filas y devuelve lo registrado («tipo segundos»). */
async function registrarAnimaciones(page: Page) {
  await page.evaluate(() => {
    const registro: string[] = [];
    Object.assign(window, { animacionesFila: registro });
    for (const tipo of ['animationstart', 'animationend', 'animationcancel']) {
      document.addEventListener(tipo, (evento) => {
        const { animationName, elapsedTime, type } = evento as AnimationEvent;
        if (animationName === 'trabajos-cambio-estado') registro.push(`${type} ${elapsedTime}`);
      }, true);
    }
  });
  return () => page.evaluate(() => (window as unknown as { animacionesFila: string[] }).animacionesFila);
}

test('el mantenedor inicia y entrega, el supervisor ve los cambios y el operador ve la recepción pendiente', async ({ page, browser }) => {
  const turno = await montarTurno(async ({ confirmar, propuesta, plan }) => {
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan: {
      ...plan, codigoActividad: 'ACT-DEMO', sistema: 'Soportes de prueba',
    } } }));
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan: {
      ...plan, empresa: 'Otra empresa ficticia', numeroIot: 'IOT-DEMO-08',
      sistema: 'Señalización de prueba', descripcion: 'Medición de señal de prueba',
      inicio: { fecha: '2026-12-09' }, fin: undefined, confianza: undefined,
    } } }, randomUUID()));
  });
  try {
    const { confirmar, propuesta, plan, id } = turno.entorno;
    // ADR 0011: Mi turno vive en la sección «Míos» del tablero; /turno es su alias.
    const ruta = `${turno.origen}/turno?noche=2026-12-09`;

    const supervisor = await browser.newPage({ reducedMotion: 'no-preference' });
    try {
      const flujo = new Set<string>();
      const cdp = await supervisor.context().newCDPSession(supervisor);
      await cdp.send('Network.enable');
      cdp.on('Network.eventSourceMessageReceived', ({ eventName, data }) => {
        if (eventName === 'listo') flujo.add(eventName);
        if (eventName === 'message') {
          const evento = JSON.parse(data) as { intervencionId: string; tipo: string };
          if (evento.intervencionId === id) flujo.add(evento.tipo);
        }
      });
      await supervisor.goto(ruta);
      await expect.poll(() => flujo.has('listo')).toBe(true);
      await expect(supervisor.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Trabajos' }))
        .toHaveAttribute('aria-current', 'page');
      await expect(grupo(supervisor, 'Planificados').getByRole('heading', { name: 'Planificados 2' })).toBeVisible();
      await supervisor.getByLabel('Empresa', { exact: true }).selectOption({ label: 'Otra empresa ficticia' });
      await expect(grupo(supervisor, 'Planificados').getByText('Hora no consta')).toBeVisible();
      await expect(grupo(supervisor, 'Planificados').getByText('IOT-DEMO-07')).toHaveCount(0);
      await supervisor.getByLabel('Sistema', { exact: true }).selectOption({ label: 'Soportes de prueba' });
      await expect(supervisor.getByRole('status').filter({ hasText: 'Ningún trabajo' })).toHaveText('Ningún trabajo coincide con los filtros.');
      await supervisor.getByLabel('Empresa', { exact: true }).selectOption({ label: 'Todas' });
      const resaltados = await observarResaltados(supervisor, id);

      const escrituras: Array<{ ruta: string; tipo: string }> = [];
      page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().includes('/api/') && !request.url().includes('/api/v2/relevo/')) {
          escrituras.push({ ruta: new URL(request.url()).pathname, tipo: request.postDataJSON().tipo });
        }
      });
      await page.setViewportSize({ width: 390, height: 900 });
      await page.goto(ruta);
      await elegirRol(page, 'Mantenedor');
      await expect(grupo(page, 'Planificados').getByText('IOT-DEMO-08')).toHaveCount(0);
      const iniciar = grupo(page, 'Planificados').getByRole('button', { name: 'Iniciar IOT-DEMO-07' });
      await expect(iniciar).toBeVisible();
      await page.context().setOffline(true);
      const aviso = page.getByRole('status').filter({ hasText: 'Sin conexión. Se muestra la última consulta.' });
      await expect(aviso).toBeVisible();
      await expect(iniciar).toHaveAttribute('aria-disabled', 'true');
      await expect(iniciar).toHaveAccessibleDescription('Sin conexión. Se muestra la última consulta.');
      await expect(iniciar).toHaveCSS('border-top-style', 'dashed');
      await page.context().setOffline(false);
      await expect(iniciar).toBeEnabled();
      // r2 P2-4: los eventos de animación se escuchan desde antes de «Iniciar». Una relectura idéntica durante el
      // movimiento lo cancelaba (animationcancel) al quitar la marca; ahora la fila termina su animación entera.
      const animaciones = await registrarAnimaciones(page);
      await iniciar.focus();
      await page.keyboard.press('Enter');
      await expect(grupo(page, 'En curso').getByRole('heading', { name: plan.descripcion })).toBeFocused();
      await expect.poll(() => flujo.has('intervencion-iniciada')).toBe(true);
      await expect.poll(() => resaltados.get('en_curso')).toBe('trabajos-cambio-estado');
      const filaMovida = grupo(page, 'En curso').getByRole('listitem');
      await expect.poll(animaciones).toEqual(['animationstart 0', 'animationend 0.6']);
      // Terminada la animación, la marca se retira.
      await expect(filaMovida).not.toHaveAttribute('data-movido');
      // Movimiento reducido, por separado: con la marca puesta, la fila no se anima.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect(await filaMovida.evaluate((fila) => {
        fila.setAttribute('data-movido', '');
        const nombre = getComputedStyle(fila).animationName;
        fila.removeAttribute('data-movido');
        return nombre;
      })).toBe('none');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      const confirmacion = page.getByRole('status').filter({ hasText: 'Inicio de IOT-DEMO-07 confirmado' });
      await expect(confirmacion).toBeVisible();
      await page.context().setOffline(true);
      await expect(aviso).toBeVisible();
      await expect(confirmacion).toBeVisible();
      await expect.poll(() => page.evaluate(() => {
        const foco = document.activeElement?.getBoundingClientRect();
        const dock = document.querySelector('nav[aria-label="Principal"]')?.getBoundingClientRect();
        return !!foco && !!dock && foco.bottom <= dock.top && foco.top >= 0;
      })).toBe(true);
      await page.route('**/api/v2/trabajos?**', (ruta) => ruta.fulfill({
        status: 503, json: { error: { codigo: 'REINTENTAR', mensaje: 'Registro ocupado.' } },
      }));
      await page.context().setOffline(false);
      const avisoFallo = page.getByRole('status').filter({ hasText: 'Datos sin actualizar. Registro ocupado.' });
      await expect(avisoFallo).toBeVisible();
      await page.unroute('**/api/v2/trabajos?**');
      await page.getByRole('button', { name: 'Reintentar consulta' }).click();
      await expect(avisoFallo).toHaveCount(0);
      // r2 P2-4: las relecturas idénticas (vuelta a red y «Reintentar») no vuelven a animar la fila.
      expect(await animaciones()).toEqual(['animationstart 0', 'animationend 0.6']);
      const encabezado = grupo(page, 'En curso').getByRole('heading', { level: 2 });
      await expect(encabezado.locator('svg[aria-hidden="true"]')).toBeVisible();
      const tamano = (tag: string) => page.locator(`.trabajos ${tag}`).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(await tamano('h2')).toBeGreaterThan(await tamano('h3'));
      await supervisor.bringToFront();
      await expect(grupo(supervisor, 'En curso').getByText('IOT-DEMO-07')).toBeVisible({ timeout: 7000 });
      await expect(grupo(supervisor, 'En curso').getByText('Falta 1 punto de la lista de chequeo')).toBeVisible();

      await page.bringToFront();
      const checklist = grupo(page, 'En curso').getByRole('link', { name: 'Continuar lista de chequeo: IOT-DEMO-07' });
      await expect(checklist).toHaveAttribute('href', `/inspeccion/${id}`);
      await checklist.click();
      await expect(page).toHaveURL(new RegExp(`/inspeccion/${id}$`));
      // La pantalla de Inspección se integra en otro corte. La prueba confirma su captura en la misma API.
      await confirmar('mantenedor', propuesta(2, { tipo: 'respuesta-checklist', datos: { orden: 4, valor: true } }));
      await page.goBack();
      const entregar = grupo(page, 'En curso').getByRole('link', { name: 'Entregar: IOT-DEMO-07' });
      await expect(entregar).toBeFocused();
      await entregar.click();
      await expect(page).toHaveURL(new RegExp(`/entrega/${id}$`));
      await expect(page.getByRole('region', { name: 'Cadena de custodia' }).getByText('En curso', { exact: true })).toBeVisible();
      await page.getByLabel('Evidencia de la entrega').setInputFiles(fileURLToPath(fotosEntrega.antes));
      await supervisor.emulateMedia({ reducedMotion: 'reduce' });
      await page.getByRole('button', { name: 'Entregar trabajo' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Acción confirmada por el servidor.' })).toBeVisible();

      await expect.poll(() => flujo.has('entrega-registrada')).toBe(true);
      await supervisor.bringToFront();
      const entregaReducida = grupo(supervisor, 'Entregados').getByRole('listitem').filter({ hasText: 'IOT-DEMO-07' });
      await expect(entregaReducida).toBeVisible({ timeout: 7000 });
      await expect(entregaReducida).not.toHaveAttribute('data-movido');
      await expect(entregaReducida).toHaveCSS('animation-name', 'none');
      expect(resaltados.has('entregada')).toBe(false);
      await supervisor.emulateMedia({ reducedMotion: 'no-preference' });
      await expect(grupo(supervisor, 'En curso').getByRole('heading', { name: 'En curso 0' })).toBeVisible();

      await page.bringToFront();
      await page.goBack();
      await elegirRol(page, 'Operador');
      await expect(grupo(page, 'Por recibir').getByText('Vía 1')).toBeVisible();
      await expect(grupo(page, 'Por recibir').getByRole('link', { name: 'Revisar recepción: IOT-DEMO-07' }))
        .toHaveAttribute('href', `/entrega/${id}`);
      await expect(page.locator('.trabajos h2')).toHaveText([
        'Por recibir 1', 'Planificados 1', 'En curso 0', 'Recibidos 0', 'Verificados 0', 'Aprobados 0', 'Cancelados 0',
      ]);
      await expect(grupo(page, 'Planificados').getByRole('link', { name: 'Ver custodia: IOT-DEMO-08' })).toBeVisible();
      await expect(grupo(page, 'Planificados').getByText('Recepción pendiente')).toHaveCount(0);
      expect(escrituras).toEqual([
        { ruta: '/api/v2/eventos', tipo: 'intervencion-iniciada' },
        { ruta: '/api/v2/eventos', tipo: 'entrega-registrada' },
      ]);

      const custodia = grupo(supervisor, 'Entregados').getByRole('link', { name: 'Ver custodia: IOT-DEMO-07' });
      await custodia.click();
      await supervisor.getByRole('button', { name: 'Volver a Mis trabajos' }).click();
      await expect(supervisor.getByLabel('Noche del')).toHaveValue('2026-12-09');
      await expect(supervisor.getByLabel('Sistema', { exact: true })).toHaveValue('Soportes de prueba');
      await expect(custodia).toBeFocused();
      await supervisor.getByLabel('Sistema', { exact: true }).selectOption({ label: 'Todos' });
      for (const width of [320, 390, 768, 1280]) {
        await supervisor.setViewportSize({ width, height: 950 });
        expect(await supervisor.locator('.trabajos').evaluate((elemento) => elemento.scrollWidth)).toBeLessThanOrEqual(width);
        expect(await supervisor.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      }
      await supervisor.setViewportSize({ width: 390, height: 900 });
      await supervisor.getByRole('button', { name: 'Modo túnel' }).click();
      await expect(supervisor.locator('html')).toHaveAttribute('data-modo', 'tunel');
      const recepcion = grupo(supervisor, 'Entregados').getByRole('link', { name: 'Ver custodia: IOT-DEMO-07' });
      expect((await recepcion.boundingBox())?.height).toBeGreaterThanOrEqual(56);
      await supervisor.emulateMedia({ reducedMotion: 'reduce' });
      await expect(recepcion).toHaveCSS('transition-duration', '0s');
      await supervisor.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      expect(await supervisor.locator('.trabajos').evaluate((elemento) => elemento.scrollWidth)).toBeLessThanOrEqual(390);
      await supervisor.evaluate(() => { document.documentElement.style.fontSize = ''; });

      await supervisor.getByLabel('Noche del').fill('2026-12-10');
      await supervisor.getByRole('button', { name: 'Ver noche' }).click();
      await expect(supervisor.getByRole('heading', { name: 'Mis trabajos' })).toBeFocused();
      await expect(supervisor.getByRole('status').filter({ hasText: 'No hay trabajos' })).toHaveText('No hay trabajos para esta noche. Puedes consultar otra fecha.');
    } finally {
      await supervisor.close();
    }
  } finally {
    await turno.cerrar();
  }
});

test('una fila que cambia de grupo con movimiento reducido no se anima después al quitar la preferencia (r3 P2-2)', async ({ page }) => {
  const turno = await montarTurno(async ({ confirmar, propuesta, plan }) => {
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan } }));
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan: {
      ...plan, numeroIot: 'IOT-DEMO-09', descripcion: 'Ajuste del soporte de prueba',
    } } }, randomUUID()));
  });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(`${turno.origen}/turno?noche=2026-12-09`);
    await elegirRol(page, 'Mantenedor');
    const animaciones = await registrarAnimaciones(page);
    await grupo(page, 'Planificados').getByRole('button', { name: 'Iniciar IOT-DEMO-07' }).click();
    const fila = grupo(page, 'En curso').getByRole('listitem').filter({ hasText: 'IOT-DEMO-07' });
    await expect(fila).toBeVisible();
    // Con la preferencia reducida no hay animación que esperar: la fila no queda marcada.
    await expect(fila).not.toHaveAttribute('data-movido');
    // Una relectura idéntica y, después, el movimiento normal: nada se anima tarde.
    const relectura = page.waitForResponse((respuesta) => respuesta.url().includes('/api/v2/trabajos?'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await relectura;
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // Sin marca no hay animación posible: se comprueba tras dos fotogramas con el estilo ya recalculado.
    await page.evaluate(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))));
    await expect(fila).not.toHaveAttribute('data-movido');
    expect(await fila.evaluate((elemento) => getComputedStyle(elemento).animationName)).toBe('none');
    expect(await animaciones()).toEqual([]);

    // Si la preferencia pasa a reducida a mitad del movimiento, la marca se descarta: al volver al movimiento normal la
    // fila no repite la animación. La animación se alarga aquí para cambiar la preferencia con seguridad a mitad.
    await page.addStyleTag({ content: '.trabajos-fila[data-movido] { animation-duration: 10s !important; }' });
    await grupo(page, 'Planificados').getByRole('button', { name: 'Iniciar IOT-DEMO-09' }).click();
    const segunda = grupo(page, 'En curso').getByRole('listitem').filter({ hasText: 'IOT-DEMO-09' });
    await expect.poll(animaciones).toEqual(['animationstart 0']);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(segunda).not.toHaveAttribute('data-movido');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))));
    await expect(segunda).not.toHaveAttribute('data-movido');
    expect((await animaciones()).filter((evento) => evento.startsWith('animationstart'))).toHaveLength(1);
  } finally {
    await turno.cerrar();
  }
});
