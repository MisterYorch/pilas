import { test, expect, type Page } from '@playwright/test';

/*
 * Tablero de trabajos (TMP-82, TABLERO-UI-FIX): reflujo con el texto al 200 % (P1-1), regreso de la ficha a la
 * fila y atajos con modificador (P2-2) y propiedades pintadas (P2-1). Datos sintéticos servidos con page.route,
 * como en tablero.spec.ts (copia mínima de su montaje: aquí no se escribe nada).
 */

type Estado = 'planificada' | 'en_curso' | 'entregada' | 'recibida' | 'verificada' | 'aprobada' | 'cancelada';
const ESTADOS: Estado[] = ['planificada', 'en_curso', 'entregada', 'recibida', 'verificada', 'aprobada', 'cancelada'];
const EMPRESAS = ['Empresa Vía', 'Empresa Señales', 'Empresa Energía', 'Empresa Catenaria', 'Empresa Estaciones'];
const SISTEMAS = ['Vía', 'Señalización', 'Energía', 'Catenaria', 'Estaciones', null];
const PRIORIDADES = ['critica', 'alta', 'media', 'baja', null] as const;
const TAREAS = ['Inspección de catenaria', 'Ajuste de fijaciones', 'Prueba de señal de bloqueo', 'Limpieza de drenaje',
  'Revisión de alimentación auxiliar', 'Cambio de balizas', 'Medición de aislamiento', 'Engrase de desvío'];
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOCHE = '2026-12-10';

function generar(total: number) {
  return Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    const estado = ESTADOS[i % 6]!;
    const inicio = new Date(Date.UTC(2026, 11, 11, 3, 0) + ((i * 17) % 360) * 60_000);
    const fin = new Date(inicio.getTime() + 45 * 60_000);
    const horaConsta = i % 12 !== 6;
    const conflicto = i === 0 || i === 1 || i % 11 === 3;
    const sistema = SISTEMAS[i % SISTEMAS.length]!;
    return {
      id: uuid(n), version: 3, referencia: `IOT-S-${String(n).padStart(4, '0')}`,
      titulo: `${TAREAS[i % TAREAS.length]} sintética ${n}`, descripcion: null, estado,
      prioridad: PRIORIDADES[i % PRIORIDADES.length]!, puntajeRiesgo: null, empresa: EMPRESAS[i % EMPRESAS.length]!,
      cuadrilla: i % 2 ? `Cuadrilla ${(i % 3) + 1}` : null, sistema, zona: `Estación ${String.fromCharCode(65 + (i % 12))}`,
      zonaOrden: i % 12, via: (['1', '2', 'ambas', null] as const)[i % 4], fecha: NOCHE,
      inicio: horaConsta ? inicio.toISOString() : null, fin: horaConsta ? fin.toISOString() : null, horaConsta,
      estimadoMin: horaConsta ? 45 : null, venceA: '2026-12-11T10:30:00.000Z',
      etiquetas: [...(sistema ? [sistema.toLowerCase()] : []), ...(conflicto ? ['conflicto'] : []), ...(i === 2 ? ['hallazgo-critico'] : []), ...(horaConsta ? [] : ['dato-pendiente'])],
      conflictos: conflicto ? [{
        codigo: `C-${(i % 4) + 1}`, severidad: i === 0 || i === 1 ? 'bloquea' : 'alerta',
        regla: 'IOT-S pide corte de tracción mientras el otro trabajo necesita energía en la misma zona durante 25 min.',
        con: uuid(i === 0 ? 2 : 1),
      }] : [],
      checklistPendiente: estado === 'en_curso' ? 3 : null, hallazgosAbiertos: i === 2 ? 1 : 0, criticosAbiertos: i === 2 ? 1 : 0,
      comentarios: i % 5 === 1 ? 2 : 0, actualizadoEn: new Date(Date.UTC(2026, 11, 11, 2, 0) + i * 60_000).toISOString(),
      fuente: { plan: 'Plan semanal sintético', pagina: (i % 5) + 1 }, necesitaMiAccion: estado === 'recibida' || estado === 'verificada',
    };
  });
}

async function montarApi(page: Page, total = 36) {
  const trabajos = generar(total);
  await page.route('**/api/v2/tablero**', (route) => route.fulfill({
    json: { desde: NOCHE, hasta: '2026-12-11', rol: 'supervisor', generadoEn: '2026-12-11T03:00:00.000Z', trabajos },
  }));
  await page.route('**/api/v2/intervenciones/*/actividad', (route) => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-2)!);
    return route.fulfill({
      json: {
        id,
        eventos: [
          { id: `${id}-nota`, tipo: 'comentario-agregado', momento: '2026-12-11T03:25:00.000Z', actor: { rol: 'operador', nombre: 'Operador', empresa: null }, resumen: 'Agregó un comentario.', texto: 'Tren de trabajo detenido en la estación anterior hasta las 23:40.', adjuntos: [] },
        ],
      },
    });
  });
}

/** Texto al 200 %: escala la base y los rem sin cambiar el ancho CSS (mismo método que el dictamen). */
async function texto200(page: Page) {
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
}

/**
 * Piezas del tablero o de la ficha que salen por la derecha de la pantalla. Lo de dentro de la caja desplazable del
 * tablero no cuenta (se desplaza en su caja, como en Dex). La cabecera de la carcasa queda fuera: es de V4-SISTEMA.
 */
async function desbordesPropios(page: Page) {
  return page.evaluate(() => {
    const ancho = document.documentElement.clientWidth;
    const raiz = document.querySelector<HTMLElement>('.tb, .tb-ficha');
    if (!raiz) return ['sin .tb ni .tb-ficha'];
    const fuera = [...raiz.querySelectorAll<HTMLElement>('*')].filter((el) => {
      // Las pastillas de columna del móvil van en una fila que se desplaza de lado en su caja (CRITICA-UX P1-2).
      if (el.closest('.tb-tablero-desplazable, .tb-columnas-selector, .visualmente-oculto')) return false;
      const caja = el.getBoundingClientRect();
      return caja.width > 0 && caja.right > ancho + 1;
    }).map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} (${Math.round(el.getBoundingClientRect().right)} > ${ancho})`);
    if (raiz.scrollWidth > raiz.clientWidth + 1) fuera.push(`${raiz.className}: ${raiz.scrollWidth} > ${raiz.clientWidth}`);
    return fuera.slice(0, 6);
  });
}

/** Filas dibujadas de la lista: ninguna tapa a la siguiente y el título de cada una tiene ancho. */
async function medirLista(page: Page) {
  return page.evaluate(() => {
    const items = [...document.querySelectorAll<HTMLElement>('.tb-lista-item')]
      .map((item) => ({ caja: item.getBoundingClientRect(), titulo: item.querySelector('.tb-fila-titulo')?.getBoundingClientRect().width ?? null }))
      .sort((a, b) => a.caja.top - b.caja.top);
    let solapes = 0;
    for (let i = 1; i < items.length; i++) if (items[i - 1]!.caja.bottom > items[i]!.caja.top + 1) solapes += 1;
    const titulos = items.map(({ titulo }) => titulo).filter((ancho): ancho is number => ancho !== null);
    return { filas: items.length, solapes, tituloMinimo: Math.min(...titulos) };
  });
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => console.error('Error de página:', error));
});

test.describe('texto al 200 % (P1-1)', () => {
  for (const tema of ['claro', 'tunel'] as const) {
    for (const [ancho, alto] of [[320, 720], [390, 844], [768, 1024], [1280, 900]] as const) {
      test(`${tema} a ${ancho} px: lista, tablero y ficha sin desbordar ni solapar`, async ({ page }) => {
        await page.setViewportSize({ width: ancho, height: alto });
        if (tema === 'tunel') await page.addInitScript(() => sessionStorage.setItem('ventana-segura:modo-tunel', 'si'));
        await montarApi(page);

        // Lista
        await page.goto('/trabajos?seccion=todos&vista=lista');
        if (tema === 'tunel') await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
        const lista = page.getByRole('list', { name: 'Trabajos de Todos' });
        await expect(lista.getByRole('link').first()).toBeVisible();
        await texto200(page);
        // La lista a la vista (con el texto al 200 % la cabecera ocupa más que la pantalla en un móvil).
        await lista.evaluate((nodo) => window.scrollTo(0, nodo.getBoundingClientRect().top + window.scrollY - 80));
        await expect.poll(async () => (await medirLista(page)).solapes, { message: 'filas que se tapan' }).toBe(0);
        await expect.poll(async () => (await medirLista(page)).filas, { message: 'filas dibujadas' }).toBeGreaterThanOrEqual(3);
        const medida = await medirLista(page);
        expect(medida.tituloMinimo, 'ancho del título más estrecho').toBeGreaterThan(40);
        expect(await desbordesPropios(page), 'lista: piezas fuera de la pantalla').toEqual([]);

        // Tablero
        await page.goto('/trabajos?seccion=todos&vista=tablero');
        await expect(page.getByRole('grid', { name: 'Trabajos por estado' })).toBeVisible();
        await texto200(page);
        const tarjetaTitulo = page.locator('.tb-tarjeta-titulo').first();
        await expect(tarjetaTitulo).toBeVisible();
        expect((await tarjetaTitulo.boundingBox())!.width).toBeGreaterThan(40);
        if (ancho <= 560) {
          // Una sola columna: cabe entera, sin desplazamiento horizontal dentro del tablero.
          const caja = page.locator('.tb-tablero-desplazable');
          expect(await caja.evaluate((nodo) => nodo.scrollWidth - nodo.clientWidth)).toBeLessThanOrEqual(1);
        }
        expect(await desbordesPropios(page), 'tablero: piezas fuera de la pantalla').toEqual([]);

        // Ficha
        await page.goto(`/trabajo/${uuid(1)}?seccion=todos`);
        const titulo = page.getByRole('heading', { level: 1, name: 'Inspección de catenaria sintética 1' });
        await expect(titulo).toBeVisible();
        await texto200(page);
        expect((await titulo.boundingBox())!.width).toBeGreaterThan(40);
        await expect(page.locator('.fm-cadena [aria-current="step"]')).toHaveText(/Planificada/);
        expect(await desbordesPropios(page), 'ficha: piezas fuera de la pantalla').toEqual([]);
      });
    }
  }
});

test('al volver de la ficha, la lista recupera la fila profunda, su foco y el desplazamiento (P2-2)', async ({ page }) => {
  await montarApi(page, 300);
  await page.goto('/trabajos?seccion=todos&vista=lista');
  const lista = page.getByRole('list', { name: 'Trabajos de Todos' });
  await lista.getByRole('button').first().focus();
  await page.keyboard.press('End');
  const enfocada = page.locator(':focus');
  // A11Y P1-1: la fila no lleva aria-label; su nombre es su texto visible y empieza por la referencia.
  await expect(enfocada).toHaveAccessibleName(/^IOT-S-/);
  const referencia = (await enfocada.locator('.tb-ref').textContent())!;
  const desplazamiento = await page.evaluate(() => window.scrollY);
  expect(desplazamiento).toBeGreaterThan(1000);

  // Ctrl+K con el foco en una fila llega a la búsqueda de la carcasa (la lista no se queda la K).
  await page.keyboard.press('Control+k');
  const busqueda = page.getByRole('dialog', { name: /Buscar/ });
  await expect(busqueda).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(busqueda).toBeHidden();
  await lista.getByRole('link', { name: new RegExp(`^${referencia}\\b`) }).focus();

  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/trabajo\/00000000-0000-4000-8000-/);
  await page.locator('.tb-ficha').getByRole('link', { name: 'Todos', exact: true }).click();
  // El enlace a la ficha fija su noche (P1-5): el regreso trae el mismo encuadre con desde/hasta de esa noche.
  await expect(page).toHaveURL(/\/trabajos\?seccion=todos&vista=lista(&desde=\d{4}-\d{2}-\d{2}&hasta=\d{4}-\d{2}-\d{2})?$/);
  await expect(page.locator(':focus')).toHaveAccessibleName(new RegExp(`^${referencia}\\b`));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
});

test('la rejilla deja Ctrl+K a la búsqueda y conserva Ctrl+Fin (P2-2)', async ({ page }) => {
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&vista=tablero');
  const rejilla = page.getByRole('grid', { name: 'Trabajos por estado' });
  await rejilla.getByRole('link', { name: /^IOT-S-0001\b/ }).focus();
  await page.keyboard.press('Control+End');
  await expect(page.locator(':focus')).toHaveAttribute('data-celda', /^\d+:5$/);
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog', { name: /Buscar/ })).toBeVisible();
});

test('el estado se ve siempre y la tarjeta pinta las propiedades del menú Vista (P2-1)', async ({ page }) => {
  await montarApi(page);
  // Lista por empresa sin la propiedad Estado: cada fila dice su estado en palabras.
  await page.goto('/trabajos?seccion=todos&agrupar=empresa&props=referencia,prioridad&vista=lista');
  const filas = page.getByRole('list', { name: 'Trabajos de Todos' }).getByRole('link');
  await expect(filas.first()).toBeVisible();
  const cuantas = await filas.count();
  expect(cuantas).toBeGreaterThan(3);
  for (let i = 0; i < cuantas; i++) {
    await expect(filas.nth(i).locator('.tb-chip-estado')).toHaveText(/^(Planificada|En curso|Entregada|Recibida|Verificada|Aprobada)$/);
  }
  // Por estado y sin la propiedad, el grupo ya lo dice en palabras: la fila no repite el chip.
  await page.goto('/trabajos?seccion=todos&props=referencia,prioridad&vista=lista');
  await expect(page.getByRole('list', { name: 'Trabajos de Todos' }).getByRole('link').first()).toBeVisible();
  await expect(page.locator('.tb-fila .tb-chip-estado')).toHaveCount(0);

  // Tarjeta con estado, sistema, comentarios y actualizado.
  await page.goto('/trabajos?seccion=todos&vista=tablero&agrupar=empresa&props=referencia,prioridad,estado,sistema,actualizado,comentarios');
  const tarjeta = page.getByRole('grid', { name: 'Trabajos por estado' }).getByRole('link', { name: /^IOT-S-0002\b/ });
  await expect(tarjeta).toContainText('En curso');
  await expect(tarjeta).toContainText('Señalización');
  await expect(tarjeta).toContainText('2 coment.');
  await expect(tarjeta.locator('.tb-tarjeta-actualizado')).toHaveText(/ahora|hace|ayer/);
});
