import { fork } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test as base, type Locator, type Page, type TestInfo } from '@playwright/test';
import { fotosEntrega } from '../../api/test/entrega-fixture.js';
import { descripcionHallazgo } from '../../../fixtures/sinteticos/guion-demo/escenario.js';
import { bomba, corte, fuente, LibroExcel, noche } from '../../../fixtures/sinteticos/guion-demo/libro.js';
import { catalogoReglasV1 } from '../../../packages/dominio/src/conflictos/catalogo.js';
import type { EventoConfirmadoV2 } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import {
  rutaCumplimiento, rutaEntrega, rutaFicha, rutaMios, rutaReglas, rutaTablero, type AccionGuion, type GuionListo,
} from './fixtures/guion-escenario.js';
import { elegirRol } from './fixtures/rol.js';

const presupuestoMs = 60_000;
const guardarVideo = process.env.PILAS_GUION_VIDEO === '1';

type Escenario = GuionListo & {
  eventos(): Promise<EventoConfirmadoV2[]>;
  separarTrabajos(): Promise<void>;
  prepararEntrega(hallazgoId: string): Promise<void>;
  responderSupervisor(): Promise<void>;
};

const test = base.extend<{ escenario: Escenario }>({
  escenario: async ({ context }, use) => {
    const url = new URL('./fixtures/guion-escenario.ts', import.meta.url);
    const api = fork(fileURLToPath(url), { execArgv: ['--import', 'tsx'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const fin = once(api, 'exit');
    const recibir = <T,>() => Promise.race([
      once(api, 'message').then(([mensaje]) => mensaje as T),
      fin.then(([codigo]) => { throw new Error(`La API del guion terminó con código ${codigo}.`); }),
    ]);
    try {
      const listo = await recibir<GuionListo>();
      async function pedir<T>(accion: AccionGuion) {
        const respuesta = recibir<{ resultado: T; error?: string }>();
        api.send(accion);
        const { resultado, error } = await respuesta;
        if (error) throw new Error(error);
        return resultado;
      }
      await use({
        ...listo,
        eventos: () => pedir({ tipo: 'eventos' }),
        separarTrabajos: () => pedir({ tipo: 'separarTrabajos' }),
        prepararEntrega: (hallazgoId) => pedir({ tipo: 'prepararEntrega', hallazgoId }),
        responderSupervisor: () => pedir({ tipo: 'responderSupervisor' }),
      });
    } finally {
      await context.close();
      if (api.connected) api.disconnect();
      await fin;
    }
  },
});

test.use({
  reducedMotion: 'reduce', serviceWorkers: 'block',
  video: guardarVideo ? 'on' : 'off',
  actionTimeout: 8_000,
});

function cronometro(info: TestInfo, ancho: number) {
  const tramos: Array<{ tramo: string; ms: number }> = [];
  const inicio = performance.now();
  let gavelMs: number | undefined;
  return {
    async medir<T>(tramo: string, accion: () => Promise<T>) {
      const inicioTramo = performance.now();
      try {
        return await test.step(tramo, accion);
      } finally {
        tramos.push({ tramo, ms: Math.round(performance.now() - inicioTramo) });
      }
    },
    cerrarGavel() {
      gavelMs = Math.round(performance.now() - inicio);
    },
    async guardar(completo: boolean) {
      const totalMs = Math.ceil(performance.now() - inicio);
      const datos = { ancho, completo, presupuestoMs, totalMs, gavelMs, tramos };
      const archivo = info.outputPath('guion-tiempos.json');
      await writeFile(archivo, JSON.stringify(datos, null, 2) + '\n');
      await info.attach('guion-tiempos', { path: archivo, contentType: 'application/json' });
      console.log(JSON.stringify(datos));
      return totalMs;
    },
  };
}

const boton = (page: Page | Locator, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const titulo = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const columnas = (page: Page) => page.getByRole('grid', { name: 'Trabajos por estado' });
const selectorColumna = (page: Page) => page.getByRole('group', { name: 'Columna del tablero' });
const cabecera = (page: Page, estado: string) => columnas(page).getByRole('columnheader', {
  name: new RegExp(`^${estado}\\b`),
});
// El nombre de la tarjeta es su texto visible (referencia, prioridad, título, avisos) con el estado en texto oculto.
const nombreTarjeta = (estado: string) => new RegExp(`^${bomba.iot}\\b.*\\b${estado}\\b`);
const tarjetaBomba = (page: Page, estado: string) => columnas(page).getByRole('link', { name: nombreTarjeta(estado) });

async function mostrarColumna(page: Page, estado: string) {
  await expect(columnas(page)).toBeVisible();
  const selector = selectorColumna(page);
  if (await selector.isVisible()) {
    await selector.getByRole('radio', { name: new RegExp(`^${estado}\\b`) }).check();
  }
  await expect(cabecera(page, estado)).toBeVisible();
}

async function abrirSeccion(page: Page, enlace: string, control: Locator) {
  // La ficha puede montar la sección dentro de la misma pantalla o abrir su ruta anterior.
  const anterior = page.getByRole('link', { name: enlace, exact: true });
  await expect(control.or(anterior).filter({ visible: true }).first()).toBeVisible();
  if (!await control.isVisible()) await anterior.click();
  await expect(control).toBeVisible();
}

function esperarFlujo(page: Page, actor: 'supervisor' | 'operador') {
  return page.waitForResponse((respuesta) => {
    const url = new URL(respuesta.url());
    return url.pathname === '/api/v2/flujo' && url.searchParams.get('actorId') === actor && respuesta.status() === 200;
  }, { timeout: 8_000 });
}

function contarNavegaciones(page: Page) {
  let total = 0;
  page.on('framenavigated', (marco) => { if (marco === page.mainFrame()) total++; });
  return () => total;
}

for (const width of [1280, 390]) {
  test.describe(`Guion Pilas · ${width} px`, () => {
    test.describe.configure({ mode: 'parallel' });
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

    test('del conflicto en Esta noche a la aprobación de la misma orden y su Excel', async ({ page, context, browser, escenario }, info) => {
      test.setTimeout(90_000); // El límite de 60 s se comprueba sobre el recorrido, con diagnóstico por tramo.
      const { origen, id, eventos, separarTrabajos, prepararEntrega, responderSupervisor } = escenario;
      const pantallaCampo = { width: 390, height: 844 };
      const contextoCampo = await browser.newContext({
        viewport: pantallaCampo, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce',
        ...(guardarVideo ? { recordVideo: { dir: info.outputPath('video-campo'), size: pantallaCampo } } : {}),
      });
      const campo = await contextoCampo.newPage();
      const operador = await context.newPage();
      const tiempo = cronometro(info, width);
      let completo = false;
      try {
        await tiempo.medir('1. Esta noche y ficha', async () => {
          await page.goto(origen + rutaTablero);
          await expect(titulo(page, 'Esta noche')).toBeVisible();
          await expect(cabecera(page, 'Planificada')).toBeVisible();
          const tarjeta = tarjetaBomba(page, 'Planificada');
          // El conflicto se lee como en la tarjeta: la regla R01 con su severidad vigente.
          // (Sin \b: el texto de la tarjeta junta sus piezas, «R02 bloqueaR01 alertaBombas pluviales».)
          await expect(tarjeta).toContainText(/R01 (?:alerta|bloquea)/);
          await expect(tarjeta).toHaveAccessibleName(/R01 (?:alerta|bloquea)/);
          await tarjeta.click();
          await expect(page).toHaveURL(new RegExp(`/trabajo/${id}(?:\\?|$)`));
          await expect(titulo(page, bomba.descripcion)).toBeVisible();
          // FICHA-MOVIL: el recuento de la lista vive en la sección Inspección de la ficha.
          await expect(page.getByRole('region', { name: 'Inspección', exact: true })).toContainText('3 puntos por responder');
        });

        await tiempo.medir('2. Conflicto, regla y fuente', async () => {
          const conflictos = page.getByRole('region', { name: 'Conflictos', exact: true });
          const regla = conflictos.getByRole('listitem').filter({ has: page.getByText('R01', { exact: true }) });
          await expect(regla).toContainText(/coinciden en horario/i);
          await expect(regla).toContainText(/validar con el Metro/i);
          await expect(regla.getByRole('link', { name: corte.iot, exact: true })).toBeVisible();
          await expect(conflictos.getByRole('listitem').filter({ has: page.getByText('R02', { exact: true }) }))
            .toContainText(/corte de tracción.*energía/i);
          await expect(page.getByRole('region', { name: 'Actividad del plan' })).toContainText(fuente);
          // La ficha muestra la fuente del plan. Las referencias de cada regla están en el detalle de Línea.
          await page.goto(origen + rutaReglas);
          const cruce = page.getByRole('article', { name: /^C-1 ·/ });
          await expect(cruce).toContainText(/22:30.*23:00/);
          for (const codigo of ['R01', 'R02']) {
            const fuenteRegla = catalogoReglasV1.reglas.find(({ id }) => id === codigo)!.fuente.referencia;
            await expect(cruce.getByRole('listitem').filter({ hasText: new RegExp(`^${codigo}\\b`) }))
              .toContainText(`Fuente: ${fuenteRegla}`);
          }
          await page.goBack();
          await expect(titulo(page, bomba.descripcion)).toBeVisible();
        });

        await tiempo.medir('2b. Qué revisar primero explica el corte', async () => {
          // CUMPLIMIENTO-CLARO r4, P1-1: con el plan bajo como único dato y 0 de 100, la tarjeta nombra el plan.
          await page.goto(`${origen}/auditar?noche=${noche}`);
          const tarjetaCorte = page.getByRole('list', { name: 'Intervenciones', exact: true }).getByRole('listitem')
            .filter({ hasText: corte.iot });
          await expect(tarjetaCorte.locator('.auditar-motivo')).toHaveText(
            'Va en el puesto 2 porque los datos disponibles le dan un puntaje de 0, aunque el plan indica riesgo bajo.',
          );
        });

        const critico = await tiempo.medir('3. Inspección sin red, recibo y bloqueo', async () => {
          await separarTrabajos();
          await campo.goto(origen + rutaFicha(id));
          await elegirRol(campo, 'Mantenedor');
          await abrirSeccion(campo, 'Abrir la inspección', titulo(campo, bomba.control));
          await expect(campo.getByRole('article', { name: bomba.control })).toContainText('Punto 1 de 3');
          await expect(campo.getByText('Punto crítico', { exact: true })).toBeVisible();
          await expect(campo.getByRole('button', { name: /^Con red · al día/ })).toBeVisible();
          const cola = campo.getByRole('dialog', { name: 'Cola de este teléfono' });
          const captura = cola.getByRole('listitem').filter({ hasText: 'Hallazgo crítico · con foto' });

          await contextoCampo.setOffline(true);
          await expect(boton(campo, /^Sin red/)).toBeVisible();
          await campo.getByRole('textbox', { name: 'Medida en cm' }).fill('20');
          await boton(campo, 'Guardar medida').click();
          await campo.getByLabel(/^Tomar foto/).setInputFiles(fileURLToPath(fotosEntrega.antes));
          await expect(campo.getByRole('img', { name: 'Foto del hallazgo recién tomada' })).toBeVisible();
          await campo.getByLabel('Nota (opcional)').fill(descripcionHallazgo);
          await boton(campo, 'Guardar hallazgo').click();
          await expect(campo.getByRole('status').filter({ hasText: 'Guardado en este teléfono' })).toBeVisible();
          await boton(campo, /^Sin red · \d+ en cola/).click();
          await expect(captura).toContainText('En cola en este teléfono');
          expect((await eventos()).some(({ tipo }) => tipo === 'hallazgo-registrado')).toBe(false);

          await contextoCampo.setOffline(false);
          await expect(captura).toContainText('Recibido en el servidor', { timeout: 8_000 });
          await expect.poll(eventos).toContainEqual(expect.objectContaining({
            tipo: 'respuesta-checklist', actor: expect.objectContaining({ rol: 'mantenedor' }),
            datos: expect.objectContaining({ orden: 1, valor: 20 }),
          }));
          const hallazgos = (await eventos()).filter(({ tipo }) => tipo === 'hallazgo-registrado');
          expect(hallazgos).toHaveLength(1);
          const hallazgo = hallazgos[0]!.datos;
          expect(hallazgo).toMatchObject({
            descripcion: descripcionHallazgo, ordenChecklist: 1, severidad: 'crítica',
            evidencias: [expect.stringMatching(/^[a-f0-9]{64}$/)],
          });
          const { hallazgoId } = hallazgo;
          if (typeof hallazgoId !== 'string') throw new Error('El recibo no contiene el ID del hallazgo.');

          // Consultar el bloqueo al abrir la entrega, después de que el servidor acuse recibo del hallazgo.
          await page.goto(origen + rutaEntrega(id));
          await expect(titulo(page, 'Verificación técnica bloqueada')).toBeVisible();
          await expect(boton(page, 'Aprobar el trabajo')).toHaveCount(0);
          await expect(page.locator('#motivos-compuerta')).toContainText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.');
          await expect(page.getByRole('link', { name: 'Ver hallazgo crítico n.º 1' })).toBeVisible();
          await expect(page.getByRole('article', { name: 'Hallazgo n.º 1', exact: true }))
            .toContainText(descripcionHallazgo);
          return hallazgoId;
        });

        await tiempo.medir('4. Entrega en vivo en tablero, Míos y Avisos', async () => {
          // Salto del guion al estado preparado con la corrección cerrada. La entrega se hace en la UI.
          await prepararEntrega(critico);
          await Promise.all([
            esperarFlujo(operador, 'operador'),
            esperarFlujo(page, 'supervisor'),
            operador.goto(origen + rutaMios).then(() => elegirRol(operador, 'Operador')),
            campo.goto(origen + rutaEntrega(id)),
            page.goto(origen + rutaTablero),
          ]);
          const enCurso = tarjetaBomba(page, 'En curso');
          const entregada = tarjetaBomba(page, 'Entregada');
          const enMios = operador.getByRole('region', { name: /^Por recibir/ }).getByRole('link', {
            name: `Revisar recepción: ${bomba.iot}`,
          });
          await mostrarColumna(page, 'En curso');
          await expect(enCurso).toBeVisible();
          await expect(operador.getByRole('heading', { name: /^(Mi turno|Mis trabajos)$/ })).toBeVisible();
          await expect(operador.getByRole('region', { name: /^En curso/ })).toContainText(bomba.iot);
          const ceroEntregadas = { name: 'Entregada 0', exact: true };
          await expect(columnas(page).getByRole('columnheader', ceroEntregadas).or(
            selectorColumna(page).getByRole('radio', ceroEntregadas),
          )).toBeAttached();
          await expect(enMios).toHaveCount(0);
          const navegacionesTablero = contarNavegaciones(page);
          const navegacionesMios = contarNavegaciones(operador);
          await campo.getByLabel('Evidencia de la entrega').setInputFiles(fileURLToPath(fotosEntrega.despues));
          await Promise.all([
            campo.waitForResponse((respuesta) => new URL(respuesta.url()).pathname === '/api/v2/eventos'
              && respuesta.request().method() === 'POST' && respuesta.request().postDataJSON()?.tipo === 'entrega-registrada',
            { timeout: 8_000 }).then((respuesta) => expect(respuesta.status(), 'Confirmación de la entrega').toBe(201)),
            boton(campo, 'Entregar trabajo').click(),
          ]);
          await expect(enCurso).toHaveCount(0, { timeout: 8_000 });
          await mostrarColumna(page, 'Entregada');
          await expect(entregada).toBeVisible({ timeout: 8_000 });
          const indice = await cabecera(page, 'Entregada').getAttribute('aria-colindex');
          expect(indice).not.toBeNull();
          await expect(columnas(page).getByRole('gridcell', { name: nombreTarjeta('Entregada') }))
            .toHaveAttribute('aria-colindex', indice!);
          await expect(enMios).toBeVisible({ timeout: 8_000 });
          const campana = operador.getByRole('banner').getByRole('button', { name: /^Avisos, [1-9]\d* sin leer/ });
          await campana.click();
          const aviso = operador.getByRole('dialog', { name: 'Avisos' }).getByRole('listitem')
            .filter({ hasText: 'Trabajo entregado. Falta recibirlo.' });
          await expect(aviso.getByRole('link', { name: `Abrir intervención ${bomba.iot}` })).toBeVisible();
          await operador.keyboard.press('Escape');
          expect(navegacionesTablero()).toBe(0);
          expect(navegacionesMios()).toBe(0);
          await enMios.click();
          await boton(operador, 'Recibir vía').click();
          await expect(boton(operador, 'Recibir vía')).toHaveCount(0);
        });

        await tiempo.medir('5. Verificación, aprobación y cadena de tres roles', async () => {
          await responderSupervisor();
          await mostrarColumna(page, 'Recibida');
          await tarjetaBomba(page, 'Recibida').click();
          const verificar = boton(page, 'Verificar trabajo');
          await abrirSeccion(page, 'Abrir la entrega', verificar);
          await verificar.click();
          await expect(titulo(page, 'Lista para aprobar el trabajo')).toBeVisible();
          await boton(page, 'Aprobar el trabajo').click();
          await boton(page.getByRole('alertdialog'), 'Confirmar aprobación').click();
          await expect(titulo(page, 'Aprobación registrada')).toBeVisible();
          const cadena = page.getByRole('region', { name: 'Cadena de custodia' });
          for (const [paso, firmante] of [['Entrega', 'Mantenedor'], ['Recepción', 'Operador / PCC'],
            ['Verificación', 'Supervisor'], ['Aprobación', 'Supervisor']]) {
            await expect(cadena.getByRole('listitem').filter({ hasText: paso! }))
              .toContainText(new RegExp(`Registrada.*${firmante}.*Confirmada en servidor`));
          }
          const serie = await eventos();
          for (const rol of ['mantenedor', 'supervisor']) {
            const respuestas = serie.filter(({ tipo, actor }) => tipo === 'respuesta-checklist' && actor.rol === rol);
            expect(respuestas.slice(-3).map(({ datos }) => [datos.orden, datos.valor])).toEqual([[1, 40], [2, true], [3, true]]);
          }
          expect(serie.filter(({ tipo }) => /^(entrega|recepcion|verificacion|aprobacion)-registrada$/.test(tipo))
            .map(({ tipo, actor }) => [tipo, actor.rol])).toEqual([
            ['entrega-registrada', 'mantenedor'], ['recepcion-registrada', 'operador'],
            ['verificacion-registrada', 'supervisor'], ['aprobacion-registrada', 'supervisor'],
          ]);
        });
        tiempo.cerrarGavel();

        await tiempo.medir('6. Cumplimiento y exportación', async () => {
          await page.goto(origen + rutaCumplimiento);
          await boton(page, new RegExp(`${bomba.empresa}.*${bomba.sistema}`)).click();
          await expect(page.getByText('1 ÷ 1 = 100 %', { exact: true })).toBeVisible();
          await expect(page.getByText(descripcionHallazgo, { exact: true })).toBeVisible();
          const [archivo] = await Promise.all([
            page.waitForEvent('download', { timeout: 8_000 }),
            page.waitForResponse((respuesta) => new URL(respuesta.url()).pathname === '/api/v2/exportar',
              { timeout: 8_000 }).then((respuesta) => expect(respuesta.status(), 'Respuesta de la exportación').toBe(200)),
            boton(page, 'Exportar a Excel').click(),
          ]);
          expect(archivo.suggestedFilename()).toBe(`pilas-cumplimiento-${noche}.xlsx`);
          const exportado = new LibroExcel();
          await exportado.xlsx.readFile(await archivo.path());
          const hallazgo = exportado.getWorksheet('NoConformidades')!.getRow(2);
          expect([hallazgo.getCell(1).value, hallazgo.getCell(2).value, hallazgo.getCell(7).value])
            .toEqual([critico, id, 'cerrado']);
          const resumen = exportado.getWorksheet('Cumplimiento')!;
          expect([resumen.getCell('C1').value, resumen.getCell('D1').value]).toEqual(['Aprobados', 'Programados elegibles']);
          const grupos = resumen.getRows(2, 2)!;
          const grupoBomba = grupos.find((fila) => fila.getCell(1).value === bomba.empresa && fila.getCell(2).value === bomba.sistema);
          expect([grupoBomba?.getCell(3).value, grupoBomba?.getCell(4).value]).toEqual([1, 1]);
        });
        completo = true;
      } finally {
        const totalMs = await tiempo.guardar(completo);
        await contextoCampo.close();
        if (completo) expect(totalMs, 'Presupuesto de interacción del guion completo').toBeLessThanOrEqual(presupuestoMs);
      }
    });
  });
}
