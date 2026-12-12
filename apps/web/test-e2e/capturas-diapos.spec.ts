import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { expect, test as base, type Page } from '@playwright/test';
import { Hono } from 'hono';
import { fotosEntrega } from '../../api/test/entrega-fixture.js';
import {
  descripcionCorreccion, descripcionHallazgo, prepararEscenario,
} from '../../../fixtures/sinteticos/guion-demo/escenario.js';
import { bomba, corte, fuente, noche } from '../../../fixtures/sinteticos/guion-demo/libro.js';
import type { PlanEntradaV2 } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { elegirRol } from './fixtures/rol.js';

const habilitado = process.env.CAPTURAS_DIAPOS === '1';
const diapos = new URL('../../../docs/producto/diapositivas/v2/', import.meta.url);
const salidaVideo = process.env.CAPTURAS_VIDEO_DIR
  ?? fileURLToPath(new URL('../../../test-results/capturas-video/', import.meta.url));
const fotoAntes = fileURLToPath(fotosEntrega.antes);
const fotoDespues = fileURLToPath(fotosEntrega.despues);
const ejecutar = promisify(execFile);
const ocultarBarra = '.barra { visibility: hidden; }';
const esFicha = (ruta: string) => /^\/(trabajo|inspeccion|entrega)\//.test(ruta);

type Estado = 'conflicto' | 'replanificado' | 'foto' | 'cola' | 'recibo' | 'bloqueado' | 'aprobado' | 'importacion';
interface Toma {
  archivo: string;
  ruta: string;
  viewport: { width: number; height: number };
  tema: 'claro' | 'tunel';
  estado: Estado;
  selector: string;
  recortar?: boolean;
  omitir?: string;
}

type Escenario = Awaited<ReturnType<typeof prepararEscenario>> & { origen: string; origenCampo: string };
const test = base.extend<{ escenario: Escenario }>({
  escenario: async ({ page }, usar) => {
    const preparado = await prepararEscenario();
    const dist = new URL('../dist/', import.meta.url);
    // Igual que el E2E del guion: PWA compilada y API aislada, con la misma base para ambos dispositivos.
    const app = new Hono()
      .all('/api/*', (c) => preparado.entorno.fetch(new Request(c.req.url.replace('/api/', '/'), c.req.raw)))
      .use('*', serveStatic({ root: fileURLToPath(dist) }))
      .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
    const servidor = serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: app.fetch,
    });
    try {
      await once(servidor, 'listening');
      const direccion = servidor.address();
      if (!direccion || typeof direccion === 'string') throw new Error('Falta el puerto local del escenario.');
      // El tramo de campo y el tablero comparten registro, como dos dispositivos, con copias locales separadas.
      await usar({
        ...preparado,
        origen: `http://127.0.0.1:${direccion.port}`,
        origenCampo: `http://localhost:${direccion.port}`,
      });
    } finally {
      await page.close();
      if ('closeAllConnections' in servidor) servidor.closeAllConnections();
      await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
      preparado.entorno.cerrar();
    }
  },
});

test.skip(!habilitado, 'Las capturas del pitch requieren CAPTURAS_DIAPOS=1.');
test.use({ serviceWorkers: 'block', reducedMotion: 'reduce', deviceScaleFactor: 2 });

const boton = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
// Las teclas de campo llevan su consecuencia dentro del nombre accesible («Guardar medida Queda en este teléfono…»):
// se buscan por la acción al inicio del nombre (TMP-96).
const tecla = (page: Page, accion: string) => page.getByRole('button', { name: new RegExp(`^${accion}(?:\\s|$)`) });
const ordenBomba = (page: Page) => page.getByRole('link', { name: /^IOT-DEMO-BOMBA\b/ });
const colaCampo = (page: Page) => page.getByRole('dialog', { name: 'Cola de este teléfono' });

async function comprobarServidor(page: Page) {
  await expect(page.getByRole('button', { name: 'Sincronización: Sincronizado', exact: true })).toBeVisible();
}

async function rotular(page: Page, detalle?: string, selector?: string) {
  await page.evaluate(({ detalle, selector }) => {
    const sello = document.createElement('span');
    sello.id = 'rotulo-captura';
    sello.textContent = detalle ? `Datos sintéticos · ${detalle}` : 'Datos sintéticos';
    document.getElementById(sello.id)?.remove();
    const recorte = selector ? document.querySelector<HTMLElement>(selector) : null;
    const cabecera = (recorte ?? document).querySelector('.tb-cabecera-titulo');
    if (cabecera) {
      sello.className = 'tb-chip';
      cabecera.append(sello);
    } else {
      const posicion = recorte
        ? 'display:table;margin:.5rem .5rem .5rem auto;grid-column:1 / -1;justify-self:end;'
        : 'position:fixed;inset:auto auto 5rem 1rem;z-index:1000;';
      sello.style.cssText = posicion + 'pointer-events:none;'
        + 'background:var(--color-superficie);color:var(--color-tinta);border:1px solid var(--color-linea);'
        + 'border-radius:var(--radio-pildora);font:inherit;font-size:12px;padding:.25rem .6rem';
      (recorte ?? document.body).append(sello);
    }
  }, { detalle, selector });
}

async function aplicarTema(page: Page, tema: Toma['tema']) {
  const tunel = boton(page, 'Modo Túnel');
  const activo = tema === 'tunel' ? 'true' : 'false';
  await expect(tunel).toBeVisible();
  if (await tunel.getAttribute('aria-pressed') !== activo) await tunel.click();
  await expect(tunel).toHaveAttribute('aria-pressed', activo);
}

async function prepararFoto(page: Page) {
  await expect(page.getByRole('article', { name: bomba.control })).toContainText('Punto 1 de 3');
  await page.context().setOffline(true);
  await expect(page.locator('.indicador-red')).toContainText('Sin red');
  await page.getByRole('textbox', { name: 'Medida en cm' }).fill('20');
  await tecla(page, 'Guardar medida').click();
  await page.locator('input[type="file"][capture="environment"]').setInputFiles(fotoAntes);
  await expect(page.getByRole('img', { name: 'Foto del hallazgo recién tomada' })).toBeVisible();
  await page.getByLabel('Nota (opcional)').fill(descripcionHallazgo);
}

async function guardarFoto(page: Page, escenario: Escenario) {
  await tecla(page, 'Guardar hallazgo').click();
  await expect(page.getByRole('status').filter({ hasText: /^Guardado en este teléfono/ })).toBeVisible();
  expect(await escenario.eventos()).not.toEqual(expect.arrayContaining([
    expect.objectContaining({ tipo: 'hallazgo-registrado' }),
  ]));
}

async function abrirCola(page: Page, texto: string) {
  await page.locator('.indicador-red').click();
  await expect(colaCampo(page).getByRole('listitem').filter({ hasText: 'Hallazgo crítico · con foto' })).toContainText(texto);
}

async function reconectar(page: Page) {
  await boton(page, 'Cerrar').click();
  await page.context().setOffline(false);
  await expect(page.locator('.indicador-red')).toHaveText('Con red · al día');
}

async function cerrarHallazgo(page: Page, escenario: Escenario) {
  // El ID de una captura de campo real se genera en el teléfono.
  const hallazgo = (await escenario.eventos()).find(({ tipo }) => tipo === 'hallazgo-registrado');
  if (hallazgo?.tipo !== 'hallazgo-registrado') throw new Error('No se recibió el hallazgo de la bomba.');
  await elegirRol(page, 'Mantenedor');
  await page.getByRole('region', { name: 'Después' }).getByRole('button', { name: 'Subir evidencia', exact: true }).click();
  await page.getByLabel('Corrección realizada').fill(descripcionCorreccion);
  await page.getByLabel('Foto de la corrección').setInputFiles(fotoDespues);
  await boton(page, 'Guardar corrección').click();
  await expect(page.getByText('Pendiente de cierre · Severidad crítica')).toBeVisible();
  await elegirRol(page, 'Supervisor');
  await boton(page, 'Aceptar cierre del hallazgo n.º 1').click();
  await expect(page.getByText('Cerrado · Severidad crítica')).toBeVisible();
  await escenario.responder('mantenedor', (await escenario.eventos()).at(-1)!.version, 40);
}

async function prepararEntrega(page: Page) {
  await elegirRol(page, 'Mantenedor');
  await page.getByLabel('Evidencia de la entrega').setInputFiles(fotoDespues);
  await expect(boton(page, 'Entregar trabajo')).toBeEnabled();
}

async function entregar(page: Page) {
  await boton(page, 'Entregar trabajo').click();
  await expect(boton(page, 'Entregar trabajo')).toHaveCount(0);
}

async function aprobar(page: Page, escenario: Escenario) {
  await elegirRol(page, 'Operador');
  await boton(page, 'Recibir vía').click();
  await expect(boton(page, 'Recibir vía')).toHaveCount(0);
  await escenario.responder('supervisor', (await escenario.eventos()).at(-1)!.version, 40);
  await page.reload();
  await elegirRol(page, 'Supervisor');
  await boton(page, 'Verificar trabajo').click();
  await expect(page.getByRole('heading', { name: 'Lista para aprobar el trabajo' })).toBeVisible();
  await boton(page, 'Aprobar el trabajo').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Confirmar aprobación' }).click();
  await expect(page.getByRole('heading', { name: 'Aprobación registrada' })).toBeVisible();
}

async function abrir(page: Page, escenario: Escenario, ruta: string) {
  const origen = esFicha(ruta) ? escenario.origenCampo : escenario.origen;
  await page.goto(origen + ruta.replace('{id}', escenario.id));
}

async function ampliarEncuadreTablero(page: Page) {
  // Solo en la grabación y en la lámina del tablero. Da espacio a las tres primeras columnas.
  await page.addStyleTag({ content: '.pantalla.tb[data-vista="tablero"] { --carcasa-ancho: 100%; }' });
}

async function prepararVista(page: Page, ruta: string) {
  if (ruta.startsWith('/cumplimiento')) {
    await page.getByRole('button', { name: new RegExp(`${bomba.empresa}.*${bomba.sistema}`) }).click();
    await expect(page.getByText('1 ÷ 1 = 100 %', { exact: true })).toBeVisible();
  }
  if (ruta.startsWith('/importar')) {
    const libro = new URL('../../../fixtures/sinteticos/plantilla-v1/ventana-segura-sintetico-errores.xlsx', import.meta.url);
    await page.getByLabel('Archivo del reporte').setInputFiles(fileURLToPath(libro));
    await expect(page.getByText('La hora de fin es anterior al inicio.')).toBeVisible();
  }
  if (ruta.startsWith('/entrega')) {
    // /entrega/:id abre la ficha en su sección (FICHA-MOVIL): la referencia sale en la miga, la cabecera y el panel.
    await expect(page.getByText(bomba.iot, { exact: true }).first()).toBeVisible();
  }
  if (ruta.startsWith('/trabajo/')) {
    await expect(page.getByRole('heading', { name: bomba.descripcion })).toBeVisible();
  }
  if (ruta.includes('seccion=avisos')) {
    await expect(page.getByRole('group', { name: 'Lista de avisos' }).getByRole('listitem').first()).toBeVisible();
  }
  if (/^\/noche|vista=linea/.test(ruta)) {
    await expect(page.getByRole('region', { name: /^Línea unifilar de / })).toBeVisible();
    if (ruta.includes('conflicto=')) {
      const regla = page.getByRole('region', { name: /^Conflictos/ });
      await expect(regla.getByText(/R02/).first()).toBeVisible();
    }
  }
  if (ruta.startsWith('/trabajos') && !/seccion=avisos|vista=linea/.test(ruta)) {
    await expect(ordenBomba(page)).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(`^${corte.iot}\\b`) })).toBeVisible();
  }
  if (ruta.includes('agrupar=estado')) {
    await ampliarEncuadreTablero(page);
    for (const nombre of [/^IOT-DEMO-SENAL\b.*En curso/, /^IOT-DEMO-PORTON\b.*Entregada/]) {
      await expect(page.getByRole('link', { name: nombre })).toBeInViewport({ ratio: 1 });
    }
  }
}

async function prepararTrabajosDeApoyo({ entorno }: Escenario) {
  // La lámina del tablero muestra actividad en varios estados. Estos planes no se cruzan con la bomba.
  for (const trabajo of [
    { clave: 'SENAL', descripcion: 'Revisión de señalización de prueba', sistema: 'Señalización', inicio: '23:35', fin: '23:45' },
    { clave: 'PORTON', descripcion: 'Inspección del portón de prueba', sistema: 'Portones', inicio: '23:50', fin: '23:55', entregar: true },
  ]) {
    const id = randomUUID();
    const plan: PlanEntradaV2 = {
      numeroIot: `IOT-DEMO-${trabajo.clave}`, empresa: bomba.empresa, descripcion: trabajo.descripcion,
      sistema: trabajo.sistema, tipo: 'inspeccion', zona: 'DEMO-A', via: '1', confianza: 'alta',
      inicio: { fecha: noche, hora: trabajo.inicio }, fin: { fecha: noche, hora: trabajo.fin },
      requiereCorteTraccion: false, requiereEnergia: false, fuente: { documento: fuente },
    };
    const alta = await entorno.confirmar('supervisor', entorno.propuesta(0, { tipo: 'intervencion-planificada', datos: { plan } }, id));
    const iniciada = await entorno.confirmar('mantenedor', entorno.propuesta(alta.version, { tipo: 'intervencion-iniciada', datos: {} }, id));
    if (trabajo.entregar) {
      const foto = await entorno.subir('mantenedor', fotosEntrega.despues, id);
      await entorno.confirmar('mantenedor', entorno.propuesta(iniciada.version, {
        tipo: 'entrega-registrada', datos: { evidencias: [foto] },
      }, id));
    }
  }
}

test('regenera las tomas del manifiesto', async ({ page, escenario }) => {
  test.setTimeout(120_000);
  expect(await page.evaluate(() => devicePixelRatio)).toBe(2);
  const { directorio, capturas } = JSON.parse(await readFile(new URL('capturas.json', diapos), 'utf8')) as {
    directorio: string; capturas: Toma[];
  };
  const destino = fileURLToPath(new URL(directorio, diapos));
  await mkdir(destino, { recursive: true });
  const temporal = await mkdtemp(join(destino, '.capturas-'));
  const pendientes = new Set(capturas);

  async function tomar(estado: Estado, enCampo = false) {
    for (const toma of capturas.filter((entrada) => entrada.estado === estado)) {
      await test.step(toma.archivo, async () => {
        await page.setViewportSize(toma.viewport);
        if (!enCampo) {
          await abrir(page, escenario, toma.ruta);
          await prepararVista(page, toma.ruta);
          await aplicarTema(page, toma.tema);
        } else {
          await expect(page).toHaveURL(escenario.origenCampo + toma.ruta.replace('{id}', escenario.id));
          await expect(page.locator('html')).toHaveAttribute('data-tema', toma.tema === 'tunel' ? 'oscuro' : 'claro');
        }
        const encuadre = page.locator(toma.selector);
        await expect(encuadre).toBeVisible();
        if (estado === 'conflicto' && toma.ruta.startsWith('/trabajo/')) {
          await expect(page.getByRole('region', { name: 'Conflictos' })).toContainText('R02');
        }
        if (estado === 'replanificado') {
          await expect(encuadre.getByRole('heading', { name: 'Conflictos (0)' })).toBeVisible();
        }
        if (estado === 'aprobado' && toma.ruta.startsWith('/entrega/')) {
          await expect(page.getByRole('region', { name: 'Cadena de custodia' })).toContainText('Confirmada en servidor');
        }
        if (toma.selector === '.entrega-hallazgos' || toma.selector === '.tb-ficha-seccion:has(#tb-entrega)') {
          for (const nombre of ['Antes', 'Después']) {
            const foto = encuadre.getByRole('region', { name: nombre, exact: true }).getByRole('img');
            await expect(foto).toBeVisible();
          }
        }
        const rotuloEnEncuadre = toma.recortar || estado === 'cola' || estado === 'recibo';
        await rotular(page, undefined, rotuloEnEncuadre ? toma.selector : undefined);
        await expect(page.locator('#rotulo-captura')).toBeVisible();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        await page.evaluate(() => {
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        });
        await page.mouse.move(0, 0);
        if (toma.recortar) {
          await encuadre.locator('img').evaluateAll(async (imagenes) => {
            await Promise.all(imagenes.map(async (imagen) => {
              const foto = imagen as HTMLImageElement;
              foto.loading = 'eager';
              await foto.decode();
            }));
          });
        }
        if (!esFicha(toma.ruta)) await comprobarServidor(page);
        const opciones = {
          path: join(temporal, toma.archivo), animations: 'disabled', caret: 'hide', scale: 'device',
          style: [
            '.avisos-pila, .en-curso { visibility: hidden; }',
            toma.recortar || enCampo ? ocultarBarra : '',
            toma.selector === '.noche-conflictos' ? '.noche-panel { contain: none; overflow: visible; }' : '',
            toma.omitir ? `${toma.omitir} { display: none; }` : '',
          ].join('\n'),
        } as const;
        if (toma.recortar) {
          await encuadre.screenshot(opciones);
        } else {
          if (toma.selector === '.tb-principal') {
            await page.evaluate(() => window.scrollTo(0, 0));
          } else {
            await encuadre.evaluate((elemento) => elemento.scrollIntoView({ block: 'nearest' }));
          }
          await page.screenshot(opciones);
        }
        pendientes.delete(toma);
        console.log(toma.archivo);
      });
    }
  }

  try {
    await prepararTrabajosDeApoyo(escenario);
    await tomar('conflicto');
    await escenario.separarTrabajos();
    await tomar('replanificado');

    await page.setViewportSize({ width: 390, height: 844 });
    await abrir(page, escenario, '/inspeccion/{id}');
    await aplicarTema(page, 'tunel');
    await elegirRol(page, 'Mantenedor');
    await prepararFoto(page);
    await tomar('foto', true);
    await guardarFoto(page, escenario);
    await abrirCola(page, 'En cola en este teléfono');
    await tomar('cola', true);
    await reconectar(page);
    await abrirCola(page, 'Recibido en el servidor');
    await tomar('recibo', true);
    await boton(page, 'Cerrar').click();

    await abrir(page, escenario, '/entrega/{id}');
    await elegirRol(page, 'Supervisor');
    await tomar('bloqueado');
    await abrir(page, escenario, '/entrega/{id}');
    await cerrarHallazgo(page, escenario);
    await prepararEntrega(page);
    await entregar(page);
    await aprobar(page, escenario);
    await tomar('aprobado');
    await tomar('importacion');
    expect([...pendientes]).toEqual([]);
    for (const { archivo } of capturas) await rename(join(temporal, archivo), join(destino, archivo));
  } finally {
    await rm(temporal, { recursive: true, force: true });
  }
});

async function escribirVideo(webm: string, nombre: string, publicar: boolean) {
  const archivo = join(salidaVideo, `${nombre}.mp4`);
  await ejecutar('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', webm, '-vf', 'tpad=stop_mode=clone:stop_duration=1',
    '-t', '60', '-an',
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '21', '-maxrate', '1500k',
    '-bufsize', '3000k', '-threads', '2', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', archivo,
  ]);
  if (publicar) {
    expect((await stat(archivo)).size).toBeLessThanOrEqual(15_000_000);
    const dir = fileURLToPath(new URL('video/', diapos));
    await mkdir(dir, { recursive: true });
    await copyFile(archivo, join(dir, 'gavel-1280.mp4'));
  }
  console.log(archivo);
}

for (const width of [1280, 390]) {
  test(`graba Gavel durante 60 s a ${width} px`, async ({ browser, escenario }) => {
    test.setTimeout(120_000);
    const escritorio = width === 1280;
    // Playwright reduce el encuadre CSS de escritorio a 1280 × 720.
    const viewport = escritorio ? { width: 1440, height: 810 } : { width, height: 844 };
    await mkdir(salidaVideo, { recursive: true });
    const contexto = await browser.newContext({
      viewport, reducedMotion: 'reduce', serviceWorkers: 'block', deviceScaleFactor: 1,
      recordVideo: { dir: salidaVideo, size: escritorio ? { width, height: 720 } : viewport },
    });
    const telefono = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', deviceScaleFactor: 1 });
    const inicio = performance.now();
    const page = await contexto.newPage();
    const campo = await telefono.newPage();
    const video = page.video()!;
    // El ritmo sigue el guion. Las condiciones de la app se esperan con aserciones, independientes del reloj.
    const alSegundo = (segundo: number) => new Promise<void>((resolver) =>
      setTimeout(resolver, Math.max(0, inicio + segundo * 1000 - performance.now())));
    const tablero = '/trabajos?seccion=noche&vista=tablero&completados=todos&desde=2026-12-10&hasta=2026-12-11';
    try {
      await abrir(page, escenario, tablero);
      await comprobarServidor(page);
      if (escritorio) await ampliarEncuadreTablero(page);
      await expect(ordenBomba(page)).toBeVisible();
      await rotular(page);
      await alSegundo(7);
      const ficha = await ordenBomba(page).getAttribute('href');
      if (!ficha) throw new Error('Falta el enlace a la ficha de la bomba.');
      await abrir(page, escenario, ficha);
      await page.addStyleTag({ content: ocultarBarra });
      const conflicto = page.getByRole('region', { name: 'Conflictos' });
      await expect(conflicto).toContainText('R02');
      await expect(conflicto).toContainText('corte de tracción');
      await conflicto.scrollIntoViewIfNeeded();
      await rotular(page);

      await alSegundo(18);
      await escenario.separarTrabajos();
      const versionPlan = (await escenario.eventos()).at(-1)!.version;
      await escenario.entorno.confirmar('mantenedor', escenario.entorno.propuesta(
        versionPlan, { tipo: 'intervencion-iniciada', datos: {} }, escenario.id,
      ));
      await alSegundo(19);
      await abrir(page, escenario, '/inspeccion/{id}');
      await rotular(page);
      await aplicarTema(page, 'tunel');
      await elegirRol(page, 'Mantenedor');
      // En campo, el guion muestra el estado de la cola de Inspección.
      await page.addStyleTag({ content: ocultarBarra });
      await prepararFoto(page);
      await page.getByRole('img', { name: 'Foto del hallazgo recién tomada' }).scrollIntoViewIfNeeded();
      await alSegundo(24);
      await guardarFoto(page, escenario);
      await abrirCola(page, 'En cola en este teléfono');
      await rotular(page, undefined, '.cola-hoja');
      await alSegundo(29);
      await reconectar(page);
      await abrirCola(page, 'Recibido en el servidor');
      await rotular(page, undefined, '.cola-hoja');
      await alSegundo(33);
      await boton(page, 'Cerrar').click();
      await abrir(page, escenario, '/entrega/{id}');
      await elegirRol(page, 'Supervisor');
      await page.addStyleTag({ content: ocultarBarra });
      await rotular(page);
      await expect(boton(page, 'Aprobar el trabajo')).toHaveCount(0);
      const bloqueo = page.getByRole('heading', { name: 'Verificación técnica bloqueada' });
      await bloqueo.evaluate((elemento) => elemento.scrollIntoView({ block: 'center' }));
      await expect(bloqueo).toBeInViewport({ ratio: 1 });

      await alSegundo(37);
      await abrir(campo, escenario, '/entrega/{id}');
      await cerrarHallazgo(campo, escenario);
      await prepararEntrega(campo);
      await abrir(page, escenario, tablero);
      await comprobarServidor(page);
      const columnas = page.getByRole('group', { name: 'Columna del tablero' });
      if (escritorio) await ampliarEncuadreTablero(page);
      else await columnas.getByRole('radio', { name: /^En curso/ }).check();
      await expect(ordenBomba(page)).toHaveAccessibleName(/En curso/);
      await rotular(page, escritorio ? 'Corrección preparada' : undefined);

      await alSegundo(45);
      await entregar(campo);
      await expect.poll(async () => (await escenario.eventos()).map(({ tipo }) => tipo)).toContain('entrega-registrada');
      if (!escritorio) await columnas.getByRole('radio', { name: /^Entregada/ }).check();
      await expect(ordenBomba(page)).toHaveAccessibleName(/Entregada/);
      await ordenBomba(page).scrollIntoViewIfNeeded();
      await expect(ordenBomba(page)).toBeInViewport({ ratio: 1 });
      if (escritorio) {
        await expect(page.getByRole('link', { name: new RegExp(`^${corte.iot}\\b`) })).toBeInViewport({ ratio: 1 });
      }
      const recibirEn = escritorio ? (performance.now() - inicio) / 1000 + 5 : 48;
      await alSegundo(recibirEn);
      await aprobar(campo, escenario);
      await alSegundo(52);
      await abrir(page, escenario, '/entrega/{id}');
      await page.addStyleTag({ content: ocultarBarra });
      const aprobacion = page.getByRole('heading', { name: 'Aprobación registrada' });
      await expect(aprobacion).toBeVisible();
      const cadena = page.getByRole('region', { name: 'Cadena de custodia' });
      const confirmadas = cadena.getByText('Confirmada en servidor', { exact: false });
      await expect(confirmadas).toHaveCount(4);
      if (escritorio) {
        await cadena.evaluate((elemento) => elemento.scrollIntoView({ block: 'end' }));
        await expect(aprobacion).toBeInViewport({ ratio: 1 });
        await expect(confirmadas.last()).toBeInViewport({ ratio: 1 });
      } else {
        await cadena.scrollIntoViewIfNeeded();
      }
      await rotular(page, 'Aprobación preparada');
      await alSegundo(55);
      await rotular(page, 'Hipótesis: reducir la demora de apertura');
      expect(performance.now() - inicio, 'El guion debe llegar a la hipótesis antes del segundo 57.').toBeLessThan(57_000);
      await alSegundo(60);
    } finally {
      await Promise.all([contexto.close(), telefono.close()]);
    }
    const nombre = `gavel-${width}`;
    const webm = join(salidaVideo, `${nombre}.webm`);
    await rename(await video.path(), webm);
    await escribirVideo(webm, nombre, width === 1280);
  });
}
