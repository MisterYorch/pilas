import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { entornoEntrega, fotosEntrega } from '../../api/test/entrega-fixture.js';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { elegirRol } from './fixtures/rol.js';
import { createApp } from '../../api/src/app.js';
import { openDatabase } from '../../api/src/database.js';
import { PaginaV2Schema, SesionV2Schema, type ProyeccionV2 } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { reducirEventoV2 } from '../../../packages/dominio/src/sincronizacion/proyeccion.js';

const libro = new URL('../../../fixtures/sinteticos/plantilla-v1/ventana-segura-sintetico.xlsx', import.meta.url);
const dispositivoId = randomUUID();

test.use({ serviceWorkers: 'block' });

test.describe('abrir Entrega después de importar el Excel y planificar', () => {
  for (const legado of [false, true]) {
    test(legado ? 'lee una base anterior sin reescribir el histórico' : 'usa el registro común', async () => {
      const db = openDatabase(':memory:');
      try {
        const app = createApp(db);
        const sesion = SesionV2Schema.parse(await (await app.request('/v2/sesion', {
          headers: { 'X-Actor-Id': 'supervisor' },
        })).json());
        const headers = {
          'X-Actor-Id': sesion.actor.id, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos,
        };
        const postJson = (ruta: string, datos: unknown) => app.request(ruta, {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(datos),
        });
        async function importar() {
          const archivo = new FormData();
          archivo.set('archivo', new Blob([new Uint8Array(await readFile(libro))]), 'ventana-segura-sintetico.xlsx');
          archivo.set('id', randomUUID());
          archivo.set('versionPlantilla', '1');
          const previa = await app.request('/v2/importaciones', { method: 'POST', headers, body: archivo });
          expect(previa.status).toBe(201);
          const informe = await previa.json();
          const aplicada = await postJson(`/v2/importaciones/${informe.id}/aplicar`, { revision: informe.revision });
          expect(aplicada.ok).toBe(true);
          return aplicada.json();
        }
        const recibo = await importar();
        if (legado) {
          // Construye una base con la forma que persistía el importador anterior y restaura su guarda append-only.
          const guarda = db.prepare<[], { sql: string }>(
            "SELECT sql FROM sqlite_schema WHERE name = 'eventos_v2_no_update'",
          ).get()!;
          db.exec(`
            DROP TRIGGER eventos_v2_no_update;
            UPDATE eventos_v2 SET datos_json = json_set(datos_json,
              '$.plan.zonasEstacion', json_extract(datos_json, '$.plan.zonasEstacion[0]'),
              '$.planResuelto.entrada.zonasEstacion', json_extract(datos_json, '$.planResuelto.entrada.zonasEstacion[0]'))
            WHERE json_type(datos_json, '$.plan.zonasEstacion') = 'array';
            UPDATE proyecciones_v2 SET estado_json = json_set(estado_json,
              '$.planResuelto.entrada.zonasEstacion', json_extract(estado_json, '$.planResuelto.entrada.zonasEstacion[0]'))
            WHERE json_type(estado_json, '$.planResuelto.entrada.zonasEstacion') = 'array';
          `);
          db.exec(guarda.sql);
        }
        const reimportada = await importar();
        expect(reimportada.corteSeq).toBe(recibo.corteSeq);
        expect(reimportada.filasAplicadas).toBe(0);

        const feed = await app.request('/v2/eventos?despues=0', { headers });
        expect(feed.status).toBe(200);
        const pagina = PaginaV2Schema.parse(await feed.json());
        const importada = pagina.eventos.find(({ datos }) => (datos.plan as { numeroIot?: string })?.numeroIot === 'IOT-S-003');
        expect(importada).toBeDefined();
        const rutaImportada = `/entrega/${importada!.intervencionId}`;
        const id = randomUUID();
        const alta = await postJson('/v2/eventos', {
          id: randomUUID(), dispositivoId, intervencionId: id, versionBase: 0,
          capturadoEnDispositivo: '2026-12-10T22:00:00-05:00', tipo: 'intervencion-planificada',
          datos: { plan: {
            numeroOrden: 'ORD-S-REGRESION', empresa: 'Empresa Ficticia', tipo: 'inspeccion',
            descripcion: 'Plan sintético en el mismo tramo', zona: 'EST-R', via: '1',
            inicio: { fecha: '2026-12-11', hora: '00:45' }, fin: { fecha: '2026-12-11', hora: '01:10' },
          } },
        });
        expect(alta.status).toBe(201);
        for (const ruta of [rutaImportada, `/entrega/${id}`]) {
          expect((await app.request(ruta, { headers })).status, ruta).toBe(200);
        }

        const proyecciones = new Map<string, ProyeccionV2>();
        for (const evento of pagina.eventos) {
          proyecciones.set(evento.intervencionId, reducirEventoV2(proyecciones.get(evento.intervencionId), evento));
        }
        const proyeccion = proyecciones.get(importada!.intervencionId);
        expect(proyeccion?.checklist.length).toBeGreaterThan(0);
        expect(proyeccion?.planResuelto.entrada.zonasEstacion).toEqual(['Área de prueba']);
        const tipoPersistido = db.prepare(`
          SELECT json_type(datos_json, '$.planResuelto.entrada.zonasEstacion') AS tipo
          FROM eventos_v2 WHERE id = ?
        `).get(importada!.id);
        expect(tipoPersistido).toEqual({ tipo: legado ? 'text' : 'array' });
      } finally {
        db.close();
      }
    });
  }
});

test('el mismo trabajo pasa de Excel a Noche, inspección, entrega y cumplimiento', async ({ page }) => {
  const entorno = entornoEntrega();
  const dist = new URL('../dist/', import.meta.url);
  const pwa = new Hono()
    .all('/api/*', (c) => entorno.fetch(new Request(c.req.url.replace('/api/', '/'), c.req.raw)))
    .use('*', serveStatic({ root: fileURLToPath(dist) }))
    .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
  const servidor = serve({ fetch: pwa.fetch, hostname: '127.0.0.1', port: 0 });
  try {
    await once(servidor, 'listening');
    const origen = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
    // Padrón simulado de la empresa del IOT-S-003.
    entorno.db.prepare("UPDATE actores_v2 SET empresa_clave = 'empresa vía' WHERE id = 'mantenedor'").run();
    const supervisor = await entorno.cabeceras('supervisor');
    const mantenedor = await entorno.cabeceras('mantenedor');
    const feed = async () => {
      const respuesta = await entorno.request('/v2/eventos?despues=0', { headers: supervisor });
      expect(respuesta.status).toBe(200);
      const pagina = PaginaV2Schema.parse(await respuesta.json());
      expect(pagina.hayMas).toBe(false);
      return pagina.eventos;
    };

    await page.goto(`${origen}/importar`);
    const selector = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Seleccionar archivo' }).click();
    await (await selector).setFiles(fileURLToPath(libro));
    await page.getByRole('button', { name: /Aplicar [0-9]+ filas aptas/ }).click();
    await expect(page.getByRole('heading', { name: 'Importación aplicada' })).toBeVisible();

    const iniciales = await feed();
    const buscarIot = (iot: string) => {
      const evento = iniciales.find(({ datos }) => (datos.plan as { numeroIot?: string } | undefined)?.numeroIot === iot);
      if (!evento) throw new Error(`El lote sintético debe contener ${iot}.`);
      return { ...evento, intervencionId: evento.intervencionId as typeof entorno.id };
    };
    const orden = buscarIot('IOT-S-003');
    const id = orden.intervencionId;
    const inspeccion = reducirEventoV2(undefined, orden);
    expect(inspeccion.planResuelto.entrada.zonasEstacion).toEqual(['Área de prueba']);
    expect(inspeccion.checklist.map(({ tipoRespuesta, critico }) => [tipoRespuesta, critico]))
      // Los dos requisitos de seguridad de la actividad cierran la lista como puntos críticos (TMP-52 P2-1).
      .toEqual([['medida', true], ['texto', false], ['si_no', false], ['si_no', true], ['si_no', true]]);

    await page.getByRole('link', { name: 'Ver la noche en Trabajos' }).click();
    await expect(page.getByRole('heading', { name: /^Noche/, level: 1 })).toBeVisible();
    const noche = await entorno.request('/noche?fecha=2026-12-10&cierre=22:00&apertura=05:00&confianza=baja', {
      headers: supervisor,
    });
    if (noche.status === 501) {
      // En el esqueleto previo a C-NOCHE la fuente de planificación disponible es el registro.
      expect(inspeccion.planResuelto.inicioUtc).toBe('2026-12-11T05:30:00.000Z');
    } else {
      expect(noche.status).toBe(200);
      expect((await noche.json()).trabajos).toEqual(expect.arrayContaining([
        expect.objectContaining({ id, numeroIot: 'IOT-S-003' }),
      ]));
      await page.goto(`${origen}/noche?noche=2026-12-10&cierre=22:00&apertura=05:00&confianza=baja`);
      await expect(page.getByRole('button', { name: /^IOT-S-003\b.*Empresa Vía/ })).toBeVisible();
    }

    await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Entrega de vía' })).toHaveCount(0);
    await page.goto(`${origen}/entrega`);
    await expect(page).toHaveURL(`${origen}/entrega`);
    await expect(page.getByRole('heading', { name: 'Entrega de vía', exact: true })).toBeVisible();
    const noches = page.getByRole('combobox', { name: 'Noche', exact: true });
    await noches.selectOption('2026-12-10');
    const cargaEntrega = page.waitForResponse((respuesta) => new URL(respuesta.url()).pathname === `/api/entrega/${id}`);
    // Anclado al inicio: un emergente de AVISOS puede mostrar a la vez «Abrir intervención IOT-S-003».
    await page.getByRole('link', { name: /^IOT-S-003/ }).click();
    expect((await cargaEntrega).status()).toBe(200);
    await expect(page).toHaveURL(`${origen}/entrega/${id}`);
    await page.goBack();
    await expect(page).toHaveURL(`${origen}/entrega?noche=2026-12-10`);
    await expect(noches).toHaveValue('2026-12-10');

    await page.goto(`${origen}/inspeccion/${id}`);
    const ficha = await entorno.request(`/v2/intervenciones/${id}`, { headers: mantenedor });
    const descripcion = 'Nivel de prueba fuera de rango';
    let version: number;
    if (ficha.status === 501) {
      // Mientras C-INSPECCION no está integrado, la captura pasa por el registro real.
      const hallazgoId = randomUUID();
      const foto = await entorno.subir('mantenedor', fotosEntrega.antes, id);
      const hallazgo = await entorno.confirmar('mantenedor', entorno.propuesta(orden.version, {
        tipo: 'hallazgo-registrado', datos: {
          hallazgoId, clase: 'no_conformidad', severidad: 'crítica', ordenChecklist: 1,
          descripcion, evidencias: [foto],
        },
      }, id));
      version = (await entorno.confirmar('mantenedor', entorno.propuesta(hallazgo.version, {
        tipo: 'respuesta-checklist', datos: { orden: 1, valor: 20 },
      }, id))).version;
    } else {
      expect(ficha.status).toBe(200);
      expect(await ficha.json()).toMatchObject({ id, checklist: inspeccion.checklist });
      await elegirRol(page, 'Mantenedor');
      await page.getByRole('textbox', { name: 'Medida en cm' }).fill('20');
      await page.getByRole('button', { name: 'Guardar medida' }).click();
      await page.locator('input[type="file"][capture="environment"]').setInputFiles(fileURLToPath(fotosEntrega.antes));
      await expect(page.getByRole('img', { name: 'Foto del hallazgo recién tomada' })).toBeVisible();
      await page.getByLabel('Nota (opcional)').fill(descripcion);
      await page.getByRole('button', { name: 'Guardar hallazgo' }).click();

      const capturas = async () => (await feed()).filter(({ intervencionId, tipo }) =>
        intervencionId === id && (tipo === 'hallazgo-registrado' || tipo === 'respuesta-checklist'));
      await expect.poll(async () => (await capturas()).map(({ tipo }) => tipo))
        .toEqual(['hallazgo-registrado', 'respuesta-checklist']);
      const [hallazgo, respuesta] = await capturas();
      expect(hallazgo!.datos).toMatchObject({ descripcion, severidad: 'crítica', ordenChecklist: 1 });
      expect(respuesta!.datos).toMatchObject({ orden: 1, valor: 20 });
      version = respuesta!.version;
    }
    // Los puntos 4 y 5 son los requisitos de seguridad de la actividad (TMP-52 P2-1).
    for (const [ordenChecklist, valor] of [[2, 'Prueba registrada'], [3, true], [4, true], [5, true]] as const) {
      version = (await entorno.confirmar('mantenedor', entorno.propuesta(version, {
        tipo: 'respuesta-checklist', datos: { orden: ordenChecklist, valor },
      }, id))).version;
    }

    await page.goto(`${origen}/entrega/${id}`);
    await elegirRol(page, 'Supervisor');
    // La fórmula única sale en la cadena y en la compuerta; aquí se comprueba la de la compuerta (FICHA-ADJ r3).
    await expect(page.locator('#motivos-compuerta').getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.', { exact: true })).toBeVisible();
    await elegirRol(page, 'Mantenedor');
    await page.getByLabel('Evidencia de la entrega').setInputFiles(fileURLToPath(fotosEntrega.antes));
    await page.getByRole('button', { name: 'Entregar trabajo' }).click();
    await expect(page.getByRole('button', { name: 'Entregar trabajo' })).toHaveCount(0);
    // R05 ya no retiene la recepción (acta CUX2-L2 r2): el operador recibe con el crítico y su motivo a la vista.
    await elegirRol(page, 'Operador');
    await expect(page.locator('#motivos-compuerta').getByText('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Recibir vía' }).click();
    await expect(page.getByRole('button', { name: 'Recibir vía' })).toHaveCount(0);

    await elegirRol(page, 'Mantenedor');
    await page.getByRole('region', { name: 'Después' }).getByRole('button', { name: 'Subir evidencia', exact: true }).click();
    await page.getByLabel('Corrección realizada').fill('Se ajustó el nivel de prueba.');
    await page.getByLabel('Foto de la corrección').setInputFiles(fileURLToPath(fotosEntrega.despues));
    await page.getByRole('button', { name: 'Guardar corrección' }).click();
    await expect(page.getByText('Pendiente de cierre · Severidad crítica')).toBeVisible();
    await elegirRol(page, 'Supervisor');
    await page.getByRole('button', { name: 'Aceptar cierre del hallazgo n.º 1' }).click();
    await expect(page.getByText('Cerrado · Severidad crítica')).toBeVisible();

    const solapada = buscarIot('IOT-S-004');
    await entorno.confirmar('supervisor', entorno.propuesta(solapada.version, {
      tipo: 'intervencion-cancelada', datos: { motivo: 'Se retira el segundo trabajo del tramo en el ensayo.' },
    }, solapada.intervencionId));
    // Verifica un supervisor distinto del mantenedor y completa su propia lista de comprobación.
    version = (await feed()).filter(({ intervencionId }) => intervencionId === id).at(-1)!.version;
    for (const [ordenChecklist, valor] of [[1, 40], [2, 'Nivel corregido'], [3, true], [4, true], [5, true]] as const) {
      version = (await entorno.confirmar('supervisor', entorno.propuesta(version, {
        tipo: 'respuesta-checklist', datos: { orden: ordenChecklist, valor },
      }, id))).version;
    }

    await page.reload();
    await elegirRol(page, 'Supervisor');
    await page.getByRole('button', { name: 'Verificar trabajo' }).click();
    await expect(page.getByRole('heading', { name: 'Lista para aprobar el trabajo' })).toBeVisible();
    await page.getByRole('button', { name: 'Aprobar el trabajo' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Confirmar aprobación' }).click();
    await expect(page.getByRole('heading', { name: 'Aprobación registrada' })).toBeVisible();

    const capturas = process.env.INTEG_FIX_CAPTURAS;
    if (capturas) {
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.screenshot({ path: `${capturas}/entrega-${width}.png`, fullPage: true });
      }
    }

    await page.goto(`${origen}/cumplimiento`);
    for (const [nombre, fecha] of [['Desde', '10122026'], ['Hasta (sin incluir)', '12122026']]) {
      await page.getByRole('group', { name: nombre, exact: true }).getByRole('spinbutton').first().focus();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type(fecha);
    }
    await page.getByRole('button', { name: 'Consultar período' }).click();
    const grupo = page.getByRole('button', { name: /Empresa Vía.*Bombas pluviales A/ });
    await grupo.click();
    await expect(page.getByText('1 ÷ 1 = 100 %', { exact: true })).toBeVisible();
    await expect(page.getByText(descripcion, { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: '¿Cuántas no conformidades siguen abiertas?' })
      .locator('.cumplimiento-resultado')).toHaveText(/0 abiertas de 1 registrada/);
  } finally {
    try {
      const cerrado = new Promise<void>((resolver, rechazar) => {
        servidor.close((error) => error ? rechazar(error) : resolver());
      });
      // El servidor de prueba puede conservar conexiones SSE mientras Playwright desmonta la página.
      if ('closeAllConnections' in servidor) servidor.closeAllConnections();
      await cerrado;
    } finally {
      entorno.cerrar();
    }
  }
});
