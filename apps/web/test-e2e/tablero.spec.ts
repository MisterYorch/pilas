import { test, expect, type Page, type Route } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

/*
 * Tablero de trabajos (TMP-82). La API del tablero se sirve en memoria con datos sintéticos (page.route):
 * `GET /v2/tablero`, `GET /v2/intervenciones/:id/actividad` y `POST /v2/eventos` del comentario.
 * La sesión v2, el feed y `/noche` (vista Línea) son los de la API de pruebas con su fixture sintético.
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
    const estado = ESTADOS[i % (total > 100 ? 7 : 6)]!;
    const inicioMin = 22 * 60 + ((i * 17) % 360);
    const horaConsta = i % 12 !== 6;
    const inicio = new Date(Date.UTC(2026, 11, 11, 3, 0) + (inicioMin - 22 * 60) * 60_000);
    const fin = new Date(inicio.getTime() + (45 + (i % 4) * 30) * 60_000);
    const conflicto = i === 0 || i === 1 || i % 11 === 3;
    const sistema = SISTEMAS[i % SISTEMAS.length]!;
    return {
      id: uuid(n), version: 3, referencia: `IOT-S-${String(n).padStart(4, '0')}`,
      titulo: `${TAREAS[i % TAREAS.length]} sintética ${n}`, descripcion: null, estado,
      prioridad: PRIORIDADES[i % PRIORIDADES.length] ?? null, puntajeRiesgo: null, empresa: EMPRESAS[i % EMPRESAS.length]!,
      cuadrilla: i % 2 ? `Cuadrilla ${(i % 3) + 1}` : null, sistema, zona: `Estación ${String.fromCharCode(65 + (i % 12))}`,
      zonaOrden: i % 12, via: (['1', '2', 'ambas', null] as const)[i % 4], fecha: NOCHE,
      inicio: horaConsta ? inicio.toISOString() : null, fin: horaConsta ? fin.toISOString() : null, horaConsta,
      estimadoMin: horaConsta ? Math.round((fin.getTime() - inicio.getTime()) / 60_000) : null,
      venceA: '2026-12-11T10:30:00.000Z',
      etiquetas: [...(sistema ? [sistema.toLowerCase()] : []), ...(conflicto ? ['conflicto'] : []), ...(i === 2 ? ['hallazgo-critico'] : []), ...(horaConsta ? [] : ['dato-pendiente'])],
      conflictos: conflicto ? [{
        codigo: `C-${(i % 4) + 1}`, severidad: i === 0 || i === 1 ? 'bloquea' : 'alerta',
        regla: 'IOT-S pide corte de tracción mientras el otro trabajo necesita energía en la misma zona durante 25 min.',
        con: uuid(i === 0 ? 2 : 1),
      }] : [],
      checklistPendiente: estado === 'en_curso' ? 3 : null, hallazgosAbiertos: i === 2 ? 1 : 0, criticosAbiertos: i === 2 ? 1 : 0,
      comentarios: 0, actualizadoEn: new Date(Date.UTC(2026, 11, 11, 2, 0) + i * 60_000).toISOString(),
      fuente: { plan: 'Plan semanal sintético', pagina: (i % 5) + 1 }, necesitaMiAccion: estado === 'recibida' || estado === 'verificada',
    };
  });
}

interface Api {
  sinRed: boolean; comentarios: Map<string, Array<{ id: string; texto: string; momento: string }>>; publicados: number;
  trabajos: ReturnType<typeof generar>;
  /** Comentarios rechazados por base futura (el registro de TABLERO-API-FIX la rechaza con 409). */
  rechazados: number;
}

/** Versión operativa de todos los trabajos sintéticos: el comentario no la mueve. */
const VERSION_OPERATIVA = 3;

async function montarApi(page: Page, total = 36): Promise<Api> {
  const api: Api = { sinRed: false, comentarios: new Map(), publicados: 0, rechazados: 0, trabajos: generar(total) };
  let seq = 100;
  await page.route('**/api/v2/tablero**', (route) => route.fulfill({
    json: { desde: NOCHE, hasta: '2026-12-11', rol: 'supervisor', generadoEn: '2026-12-11T03:00:00.000Z', trabajos: api.trabajos },
  }));
  await page.route('**/api/v2/intervenciones/*/actividad', (route) => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-2)!);
    const propios = (api.comentarios.get(id) ?? []).map((comentario) => ({
      id: comentario.id, tipo: 'comentario-agregado', momento: comentario.momento,
      actor: { rol: 'supervisor', nombre: 'Supervisor', empresa: null }, resumen: 'comentó', texto: comentario.texto, adjuntos: [],
    }));
    return route.fulfill({
      json: {
        id,
        eventos: [
          { id: `${id}-plan`, tipo: 'intervencion-planificada', momento: '2026-12-10T19:00:00.000Z', actor: { rol: 'supervisor', nombre: 'Supervisor', empresa: null }, resumen: 'importó el plan', texto: null, adjuntos: [] },
          { id: `${id}-inicio`, tipo: 'respuesta-checklist', momento: '2026-12-11T03:20:00.000Z', actor: { rol: 'mantenedor', nombre: 'Mantenedor', empresa: 'Empresa Vía' }, resumen: 'respondió la lista de chequeo', texto: null, adjuntos: [] },
          { id: `${id}-nota`, tipo: 'comentario-agregado', momento: '2026-12-11T03:25:00.000Z', actor: { rol: 'operador', nombre: 'Operador', empresa: null }, resumen: 'comentó', texto: 'Tren de trabajo detenido en la estación anterior hasta las 23:40.', adjuntos: [] },
          ...propios,
        ],
      },
    });
  });
  await page.route('**/api/v2/eventos', async (route: Route) => {
    const peticion = route.request();
    const cuerpo = peticion.method() === 'POST' ? peticion.postDataJSON() as Record<string, unknown> : undefined;
    if (cuerpo?.tipo !== 'comentario-agregado') return route.fallback();
    if (api.sinRed) return route.abort('internetdisconnected');
    const cabeceras = peticion.headers();
    // Transporte de main (`datos`) o el de TABLERO-API-FIX (`payload`): el mismo contrato de comentario.
    const datos = (cuerpo.payload ?? cuerpo.datos) as { intervencionId: string; texto: string };
    // Como el registro real: base del comentario <= versión operativa; una base futura se rechaza.
    if ((cuerpo.versionBase as number) > VERSION_OPERATIVA) {
      api.rechazados += 1;
      return route.fulfill({ status: 409, json: { codigo: 'VERSION_DESACTUALIZADA', mensaje: 'Base futura.' } });
    }
    const intervencion = (cuerpo.intervencionId ?? datos.intervencionId) as string;
    const lista = api.comentarios.get(intervencion) ?? [];
    lista.push({ id: cuerpo.id as string, texto: datos.texto, momento: cuerpo.capturadoEnDispositivo as string });
    api.comentarios.set(intervencion, lista);
    api.publicados += 1;
    seq += 1;
    return route.fulfill({
      status: 201,
      json: {
        duplicado: false,
        evento: {
          id: cuerpo.id, intervencionId: cuerpo.intervencionId ?? datos.intervencionId, seq: String(seq), version: (cuerpo.versionBase as number) + 1, esquema: 2,
          dispositivoId: cuerpo.dispositivoId, capturadoEnDispositivo: cuerpo.capturadoEnDispositivo,
          sincronizadoEnServidor: new Date().toISOString(), tipo: 'comentario-agregado',
          datos: { ...datos, versionOperativa: VERSION_OPERATIVA },
          actor: { id: cabeceras['x-actor-id'], rol: 'supervisor' }, revisionPermisos: cabeceras['x-revision-permisos'],
          avisos: [], importacionId: null,
        },
      },
    });
  });
  return api;
}

async function capturar(page: Page, nombre: string) {
  const carpeta = process.env.TABLERO_CAPTURAS;
  if (!carpeta) return;
  await mkdir(carpeta, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${carpeta}/${nombre}.png`, fullPage: false });
}

function esperarFlujo(page: Page) {
  return page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v2/flujo' && r.status() === 200);
}

async function bajarPrioridadEnRelectura(page: Page, api: Api, numero: number) {
  const trabajo = api.trabajos[numero - 1]!;
  trabajo.prioridad = null;
  trabajo.version += 1;
  const lectura = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v2/tablero' && r.ok());
  // Una señal de vuelta a red provoca la lectura en ese punto, con el flujo SSE ya conectado.
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await lectura;
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => console.error('Error de página:', error));
});

test('la lista agrupa por estado, cuenta cada sección y guarda el encuadre en la URL', async ({ page }) => {
  const api = await montarApi(page);
  const flujo = esperarFlujo(page);
  await page.goto('/');
  await expect(page).toHaveURL(/\/trabajos$/);
  // TABLERO-INICIO (TMP-156): el inicio abre en Tablero; esta prueba recorre la Lista y la elige.
  await expect(page.getByRole('radio', { name: 'Tablero', exact: true })).toBeChecked();
  await page.getByRole('radio', { name: 'Lista', exact: true }).check();
  await expect(page).toHaveURL(/\/trabajos\?vista=lista$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Esta noche' })).toBeVisible();
  const secciones = page.getByRole('navigation', { name: 'Secciones del tablero' });
  await expect(page.getByRole('navigation', { name: 'Vistas guardadas' }).getByRole('link', { name: 'Todos' })).toBeVisible();
  await expect(secciones.getByRole('link', { name: /^Esta noche/ })).toHaveAttribute('aria-current', 'page');
  await expect(secciones.getByRole('link', { name: /^Necesitan mi acción 12 trabajos$/ })).toBeVisible();

  const lista = page.getByRole('list', { name: 'Trabajos de Esta noche' });
  await flujo;
  await expect(lista.getByRole('button', { name: /^Planificada/ })).toBeVisible();
  // A11Y P1-1: el nombre es el texto visible (referencia, título, aviso) más el estado y la prioridad que solo se ven como glifo.
  // La fila se busca por su referencia: la relectura de abajo cambia la prioridad y, con ella, el nombre.
  const fila = lista.getByRole('link', { name: /^IOT-S-0001\b/ });
  await expect(fila).toBeVisible();
  await expect(fila).toHaveAccessibleName(/^IOT-S-0001 Inspección de catenaria sintética 1 ?, Planificada, prioridad crítica\. C-1 bloquea/);
  await expect(fila).toContainText('C-1 bloquea');
  await expect(lista.getByRole('link', { name: /IOT-S-0007.*hora no consta/ })).toContainText('hora no consta');
  await capturar(page, 'lista-1280-claro');

  // Teclado: flechas entre filas y plegar el grupo con la izquierda.
  await lista.getByRole('button', { name: /^Planificada/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(fila).toBeFocused();
  await bajarPrioridadEnRelectura(page, api, 1);
  await expect(fila).not.toHaveAttribute('data-fila', '1');
  await expect(fila).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(lista.getByRole('button', { name: /^Planificada/ })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(lista.getByRole('button', { name: /^Planificada/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(fila).toHaveCount(0);

  await secciones.getByRole('link', { name: /^Necesitan mi acción/ }).click();
  await expect(page).toHaveURL(/seccion=accion/);
  await expect(page.getByRole('heading', { level: 1, name: 'Necesitan mi acción' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '12 trabajos en Necesitan mi acción.' })).toBeAttached();

  // Menú Vista: agrupar por empresa y quitar la propiedad Responsable; se recuerda en el dispositivo.
  await page.getByRole('button', { name: 'Vista' }).click();
  const menu = page.getByRole('dialog', { name: 'Vista' });
  await menu.getByRole('combobox', { name: 'Agrupar por', exact: true }).selectOption({ label: 'Empresa' });
  await menu.getByRole('checkbox', { name: 'Empresa' }).uncheck();
  await expect(page).toHaveURL(/agrupar=empresa/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('list', { name: 'Trabajos de Necesitan mi acción' }).getByRole('button', { name: /^Empresa Catenaria/ })).toBeVisible();
  await page.goto('/trabajos');
  await expect(page).toHaveURL(/agrupar=empresa/);
  await expect(page).toHaveURL(/props=referencia%2Cprioridad%2Cetiquetas%2Chora|props=referencia,prioridad,etiquetas,hora/);
});

test('la entrada única del tablero busca, abre la ficha o envía la pregunta a Pilas', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await montarApi(page);
  await page.route('**/api/busqueda?*', (ruta) => ruta.fulfill({
    json: { modo: 'lexico', resultados: [{
      id: `intervencion:${uuid(3)}`, tipo: 'intervencion', titulo: 'Prueba de señal de bloqueo sintética 3',
      referencia: 'IOT-S-0003', intervencionId: uuid(3), puntaje: 1.2,
    }] },
  }));
  await page.goto('/trabajos?seccion=todos&vista=lista');
  const barra = page.getByRole('main').getByRole('button', { name: 'Buscar trabajos o preguntar a Pilas' });
  await expect(page.getByRole('button', { name: /^Buscar/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^(Abrir guía|Preguntar a Pilas)$/ })).toHaveCount(0);
  await expect(barra).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K');
  const paleta = page.getByRole('dialog', { name: 'Buscar trabajos o preguntar a Pilas' });

  // La misma entrada por clic y por Ctrl+K desde el tablero (P1-4).
  await barra.click();
  await expect(paleta).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(paleta).toBeHidden();
  await expect(barra).toBeFocused();
  const grupo = page.getByRole('list', { name: 'Trabajos de Todos' }).getByRole('button').first();
  await grupo.focus();
  await page.keyboard.press('Control+k');
  await expect(paleta).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(grupo).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(paleta).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);

  // Buscar un trabajo abre su ficha con el encuadre de la lista.
  await paleta.getByRole('searchbox', { name: 'Texto de búsqueda' }).fill('señal de bloqueo');
  await paleta.getByRole('link', { name: /Prueba de señal de bloqueo sintética 3/ }).click();
  await expect(page).toHaveURL(new RegExp(`/trabajo/${uuid(3)}\\?seccion=todos`));
  await expect(page.getByRole('heading', { level: 1, name: 'Prueba de señal de bloqueo sintética 3' })).toBeVisible();

  // La pregunta viaja con el texto original y Escape vuelve a la entrada única.
  await page.goto('/trabajos');
  await barra.click();
  const campo = paleta.getByRole('searchbox', { name: 'Texto de búsqueda' });
  const consulta = 'choques de esta noche';
  await campo.fill(consulta);
  await expect(paleta.getByRole('link', { name: /Prueba de señal/ })).toBeVisible();
  await campo.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(paleta.getByRole('button', { name: `Preguntar a Pilas: "${consulta}"` })).toBeFocused();
  await page.keyboard.press('Enter');
  const guia = page.getByRole('dialog', { name: 'Guía de la noche' });
  await expect(paleta).toBeHidden();
  await expect(guia.getByText(consulta, { exact: true })).toBeVisible();
  await expect(guia.getByText(/Conflictos por confianza|No hay conflictos|conflicto/i).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(barra).toBeFocused();

});

test('a 390 px solo el icono de búsqueda abre la paleta y la guía', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&vista=lista');
  await expect(page.getByRole('list', { name: 'Trabajos de Todos' }).getByRole('link').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Buscar/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^(Abrir guía|Preguntar a Pilas)$/ })).toHaveCount(0);
  const buscar = page.getByRole('button', { name: 'Buscar', exact: true });
  await buscar.press('Enter');
  const paleta = page.getByRole('dialog', { name: 'Buscar trabajos o preguntar a Pilas' });
  await expect(paleta.getByRole('searchbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(buscar).toBeFocused();

  await buscar.press('Enter');
  await paleta.getByRole('button', { name: 'Abrir guía de Pilas' }).click();
  const guia = page.getByRole('dialog', { name: 'Guía de la noche' });
  await expect(guia.getByRole('heading', { name: 'Preguntas sugeridas' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(buscar).toBeFocused();
});

test('TMP-102: Lista y Tablero conservan la severidad de cada conflicto', async ({ page }) => {
  const trabajos = generar(2);
  const trabajo = trabajos[0]!;
  trabajo.conflictos.push(
    { ...trabajo.conflictos[0]!, codigo: 'R01', severidad: 'alerta' },
    { ...trabajo.conflictos[0]!, codigo: 'R04', severidad: 'por-confirmar' },
  );
  await page.route('**/api/v2/tablero**', (route) => route.fulfill({
    json: { desde: NOCHE, hasta: '2026-12-11', rol: 'supervisor', generadoEn: '2026-12-11T03:00:00.000Z', trabajos },
  }));

  for (const vista of ['lista', 'tablero']) {
    await page.goto(`/trabajos?seccion=todos&vista=${vista}`);
    const item = page.getByRole('link', { name: /^IOT-S-0001\b/ });
    await expect(item.getByText('C-1 bloquea', { exact: true })).toBeVisible();
    await expect(item.getByText('R01 alerta', { exact: true })).toBeVisible();
    await expect(item.getByText('R04 por confirmar', { exact: true })).toBeVisible();
  }
});

test('sin el tablero del servidor la ficha no ofrece comentar y el mantenedor solo ve su empresa', async ({ page }) => {
  await montarApi(page);
  // Adaptador: el servidor aún no publica /v2/tablero y la Noche legada trae dos empresas.
  await page.route('**/api/v2/tablero**', (ruta) => ruta.fulfill({ status: 404, json: { mensaje: 'No implementado' } }));
  const trabajoNoche = (n: number, empresa: string) => ({
    id: uuid(900 + n), orden: `OT-${n}`, numeroIot: `IOT-A-${n}`, numeroOrden: null, descripcion: `Trabajo adaptado ${n}`,
    empresa, sistema: 'Vía', zona: 'Z1', via: '1', categoriaRiesgo: null,
    inicio: '2026-12-10T23:00', fin: '2026-12-11T01:00', inicioConsta: true, finConsta: true,
  });
  await page.route('**/api/noche?*', (ruta) => ruta.fulfill({ json: {
    fecha: NOCHE, noches: [NOCHE, '2026-12-11'], apertura: '2026-12-11T05:30',
    zonas: [{ codigo: 'Z1', nombre: 'Estación A', ordenLineal: 0 }], conflictos: [],
    trabajos: [trabajoNoche(1, 'Empresa Ficticia'), trabajoNoche(2, 'Empresa Otra')],
  } }));

  await page.goto('/trabajos?seccion=todos&vista=lista');
  const lista = page.getByRole('list', { name: 'Trabajos de Todos' });
  await expect(lista.getByRole('link')).toHaveCount(2);
  await lista.getByRole('link', { name: /^IOT-A-1\b/ }).click();
  const actividad = page.getByRole('region', { name: 'Actividad', exact: true });
  await expect(actividad.getByText('Los comentarios se activan cuando el servidor publique el tablero.', { exact: false })).toBeVisible();
  // P1-2: el formulario no existe (ni visible ni en el árbol accesible), no solo «hidden».
  await expect(actividad.getByRole('textbox')).toHaveCount(0);
  await expect(actividad.getByRole('button', { name: 'Comentar' })).toHaveCount(0);
  await expect(page.locator('form.tb-comentar')).toHaveCount(0);

  // P1-3: el mantenedor (empresa ficticia en la sesión simulada) solo ve lo de su empresa.
  await page.evaluate(() => sessionStorage.setItem('ventana-segura:rol-simulado', 'mantenedor'));
  await page.goto('/trabajos?seccion=todos&vista=lista');
  await expect(lista.getByRole('link')).toHaveCount(1);
  await expect(lista.getByRole('link', { name: /^IOT-A-1\b/ })).toBeVisible();
  await expect(lista.getByRole('link', { name: /^IOT-A-2\b/ })).toHaveCount(0);
  await page.goto(`/trabajo/${uuid(902)}?seccion=todos`);
  await expect(page.getByRole('heading', { level: 1, name: 'Trabajo no encontrado' })).toBeVisible();
});

test('el filtro busca dentro del menú, se ve como chip y se anuncia', async ({ page }) => {
  await montarApi(page);
  await page.goto('/trabajos?seccion=todos&vista=lista');
  await page.getByRole('button', { name: 'Filtro' }).click();
  const menu = page.getByRole('dialog', { name: 'Filtrar trabajos' });
  await expect(menu.getByRole('searchbox', { name: 'Buscar entre los filtros' })).toBeFocused();
  await page.keyboard.type('señal');
  await menu.getByRole('checkbox', { name: /Empresa Señales/ }).check();
  await expect(page).toHaveURL(/f\.empresa=Empresa(\+|%20)Se%C3%B1ales/);
  await menu.getByRole('searchbox').fill('critico');
  await menu.getByRole('checkbox', { name: /Hallazgo crítico abierto/ }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status').filter({ hasText: '0 trabajos en Todos, 2 filtros activos.' })).toBeAttached();
  await expect(page.getByText('Ningún trabajo cumple estos filtros.')).toBeVisible();
  await page.getByRole('button', { name: 'Quitar filtro Hallazgo crítico' }).click();
  await expect(page.getByRole('status').filter({ hasText: '7 trabajos en Todos, 1 filtro activo.' })).toBeAttached();
  await expect(page.getByRole('list', { name: 'Trabajos de Todos' }).getByRole('link')).toHaveCount(7);
});

test('el tablero es una rejilla por estado que se recorre con flechas', async ({ page }) => {
  const api = await montarApi(page);
  const flujo = esperarFlujo(page);
  await page.goto('/trabajos?seccion=todos&vista=lista');
  await page.getByRole('radio', { name: 'Tablero', exact: true }).check();
  // TABLERO-INICIO (TMP-156): Tablero es la vista inicial; su encuadre canónico no repite `vista`.
  await expect(page).toHaveURL(/\/trabajos\?seccion=todos$/);
  const rejilla = page.getByRole('grid', { name: 'Trabajos por estado' });
  await flujo;
  await expect(rejilla.getByRole('columnheader')).toHaveText([/Planificada/, /En curso/, /Entregada/, /Recibida/, /Verificada/, /Aprobada/]);
  const primera = rejilla.getByRole('link', { name: /^IOT-S-0001\b/ });
  await primera.focus();
  await page.keyboard.press('ArrowRight');
  const tarjeta = rejilla.getByRole('link', { name: /^IOT-S-0026\b/ });
  await expect(tarjeta).toBeFocused();
  await bajarPrioridadEnRelectura(page, api, 26);
  await expect(tarjeta).not.toHaveAttribute('data-celda', '0:1');
  await expect(tarjeta).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator(':focus')).toHaveAttribute('data-celda', '1:1');
  await capturar(page, 'tablero-1280-claro');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/trabajo\/00000000-0000-4000-8000-/);
});

test('la ficha explica el conflicto, la cadena y guarda un comentario sin red que se sincroniza al volver', async ({ page, context }) => {
  const api = await montarApi(page);
  await page.goto('/trabajos?seccion=todos');
  await page.getByRole('link', { name: /^IOT-S-0003\b/ }).click();
  await expect(page).toHaveURL(new RegExp(`/trabajo/${uuid(3)}\\?seccion=todos`));
  await expect(page.getByRole('heading', { level: 1, name: 'Prueba de señal de bloqueo sintética 3' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Trabajos' })).toHaveAttribute('aria-current', 'location');
  await expect(page.getByText('Aprobación bloqueada', { exact: false })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Recorrer trabajos' })).toContainText(/\d+ de 36/);
  // FICHA-MOVIL (TMP-96): Inspección y Entrega son secciones de la ficha, ya no enlaces a otra pantalla.
  await expect(page.getByRole('region', { name: 'Inspección', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Entrega de vía', exact: true })).toBeVisible();
  const propiedades = page.getByRole('complementary', { name: 'Propiedades' });
  await expect(propiedades).toContainText('Empresa Energía');
  await expect(propiedades.getByText('hallazgo crítico')).toBeVisible();

  // Conflicto con su regla: el trabajo 1 bloquea con el 2.
  await page.goto(`/trabajo/${uuid(1)}?seccion=todos`);
  await expect(page.getByRole('heading', { level: 1, name: 'Inspección de catenaria sintética 1' })).toBeVisible();
  const conflictos = page.getByRole('region', { name: 'Conflictos' });
  await expect(conflictos).toContainText('Bloquea la autorización');
  await expect(conflictos).toContainText('Regla configurable · validar con el Metro.');
  await expect(conflictos.getByRole('link', { name: 'IOT-S-0002' })).toBeVisible();
  await expect(page.locator('.fm-cadena [aria-current="step"]')).toHaveText(/Planificada/);

  const actividad = page.getByRole('region', { name: 'Actividad', exact: true });
  await expect(actividad).toContainText('Tren de trabajo detenido en la estación anterior hasta las 23:40.');
  await expect(actividad).toContainText('Mantenedor');
  await capturar(page, 'ficha-1280-claro');

  // Sin red: dos comentarios quedan en la cola del dispositivo (P1-2: los dos con la base operativa, no 3 y 4).
  api.sinRed = true;
  await context.setOffline(true);
  const campo = actividad.getByRole('textbox', { name: 'Comentario como supervisor' });
  await campo.fill('Confirmar con Energía el corte antes de las 23:30.');
  await actividad.getByRole('button', { name: 'Comentar' }).click();
  await expect(actividad.locator('#tb-comentario-estado')).toHaveText('Sin red: comentario guardado en este dispositivo. Se enviará al volver la conexión.');
  await campo.fill('Segundo aviso: la cuadrilla llega a las 23:50.');
  await actividad.getByRole('button', { name: 'Comentar' }).click();
  await expect(actividad.getByText('En cola en este dispositivo, sin enviar')).toHaveCount(2);
  expect(api.publicados).toBe(0);

  // Vuelve la red: se publican los dos por POST /v2/eventos, sin ningún rechazo, y la actividad los muestra confirmados.
  api.sinRed = false;
  await context.setOffline(false);
  // FICHA-MOVIL (TMP-96): la ficha incrusta la inspección, que sincroniza al abrirse; el `page.goto` de arriba recarga
  // a mitad de esa pasada y su concesión de la cola (20 s, sincronizacion/transporte.ts) frena la cola hasta vencer.
  // La publicación llega igual, sin otra acción; hallazgo anotado para el dueño de transporte (heredar la concesión
  // de la misma pestaña al recargar).
  await expect.poll(() => api.publicados, { timeout: 30_000 }).toBe(2);
  expect(api.rechazados).toBe(0);
  await expect(actividad.getByText('En cola en este dispositivo, sin enviar')).toHaveCount(0);
  await expect(actividad).toContainText('Confirmar con Energía el corte antes de las 23:30.');
  await expect(actividad).toContainText('Segundo aviso: la cuadrilla llega a las 23:50.');

  // J y K se encadenan desde la ficha sin reenfocar a mano (P2-2): la carcasa no se queda con el foco.
  await page.getByRole('heading', { level: 1, name: 'Inspección de catenaria sintética 1' }).focus();
  await page.keyboard.press('j');
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Inspección de catenaria sintética 1');
  await expect(page.locator(':focus')).toHaveAttribute('id', 'tb-ficha-titulo');
  await page.keyboard.press('k');
  await expect(page.getByRole('heading', { level: 1, name: 'Inspección de catenaria sintética 1' })).toBeVisible();

  await page.locator('.tb-ficha').getByRole('link', { name: 'Todos', exact: true }).click();
  await expect(page).toHaveURL(/\/trabajos\?seccion=todos$/);
});

test('con 3000 trabajos la lista dibuja solo lo visible y llega al final con el teclado', async ({ page }) => {
  await montarApi(page, 3000);
  await page.goto('/trabajos?seccion=todos&completados=todos&vista=lista');
  await expect(page.getByRole('status').filter({ hasText: '3000 trabajos en Todos.' })).toBeAttached();
  const lista = page.getByRole('list', { name: 'Trabajos de Todos' });
  await expect(lista.getByRole('link').first()).toBeVisible();
  expect(await lista.locator('.tb-fila').count()).toBeLessThan(120);
  await lista.getByRole('button').first().focus();
  await page.keyboard.press('End');
  await expect(page.locator(':focus')).toHaveAccessibleName(/^IOT-S-/);
  expect(await lista.locator('.tb-fila').count()).toBeLessThan(120);
});

test('Noche es la vista Línea del tablero y Mi turno abre «Míos»', async ({ page }) => {
  await montarApi(page);
  await page.goto('/noche?noche=2026-12-10');
  await expect(page).toHaveURL(/\/trabajos\?noche=2026-12-10&vista=linea/);
  await expect(page.getByRole('heading', { level: 1, name: 'Noche del jue 10 al vie 11 dic' })).toBeVisible();
  await expect(page.locator('.unifilar')).toBeVisible();
  await capturar(page, 'linea-1280-claro');
  await page.goto('/turno');
  await expect(page).toHaveURL(/\/trabajos\?seccion=mios/);
  // «Míos» incrusta Mi turno (TMP-58) con sus acciones por rol.
  await expect(page.getByRole('heading', { level: 1, name: 'Mis trabajos' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Secciones del tablero' }).getByRole('link', { name: /^Míos/ })).toHaveAttribute('aria-current', 'page');
});

test.describe('móvil', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('las secciones van en una hoja y la fila se reorganiza sin desbordar', async ({ page }) => {
    await montarApi(page);
    // La prueba mide la fila de la Lista (captura lista-390): la pide explícita ahora que Trabajos abre en Tablero.
    await page.goto('/trabajos?seccion=todos&vista=lista');
    await expect(page.getByRole('heading', { level: 1, name: 'Todos' })).toBeVisible();
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(ancho).toBeLessThanOrEqual(390);
    await capturar(page, 'lista-390-claro');
    await page.getByRole('button', { name: 'Secciones, estás en Todos' }).click();
    const hoja = page.getByRole('dialog', { name: 'Secciones' });
    await expect(hoja.getByRole('link', { name: /^Activos/ })).toBeVisible();
    await hoja.getByRole('link', { name: /^Activos/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Activos' })).toBeVisible();
    await page.getByRole('link', { name: /^IOT-S-0003\b/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: /sintética 3$/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await capturar(page, 'ficha-390-claro');

    // Bajo 560 px el tablero muestra una columna a la vez con selector de estado (ESPEC-TABLERO §1).
    await page.goto('/trabajos?seccion=todos&vista=tablero');
    const columnas = page.getByRole('group', { name: 'Columna del tablero' });
    await expect(columnas).toBeVisible();
    await columnas.getByRole('radio', { name: /^En curso/ }).check();
    await expect(page.getByRole('grid', { name: 'Trabajos por estado' }).getByRole('columnheader')).toHaveText([/En curso/]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await capturar(page, 'tablero-390-claro');
  });
});

test.describe('capturas en Túnel', () => {
  test.skip(!process.env.TABLERO_CAPTURAS, 'solo al generar capturas');
  for (const [ancho, alto] of [[1280, 900], [390, 844]] as const) {
    test(`Túnel a ${ancho} px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await montarApi(page);
      await page.goto('/trabajos?seccion=todos&vista=lista');
      await page.getByRole('button', { name: /modo t[uú]nel/i }).first().click();
      await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
      await capturar(page, `lista-${ancho}-tunel`);
      await page.getByRole('link', { name: /^IOT-S-0001\b/ }).click();
      await expect(page.getByRole('heading', { level: 1, name: /sintética 1$/ })).toBeVisible();
      await capturar(page, `ficha-${ancho}-tunel`);
      await page.locator('.tb-ficha').getByRole('link', { name: 'Todos', exact: true }).click();
      await page.getByRole('radio', { name: 'Tablero', exact: true }).check();
      await expect(page.getByRole('grid', { name: 'Trabajos por estado' })).toBeVisible();
      await capturar(page, `tablero-${ancho}-tunel`);
    });
  }
});
