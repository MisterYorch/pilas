import { expect, test as base } from '@playwright/test';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from '../../api/src/app.js';
import { openDatabase } from '../../api/src/database.js';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';

// Importar una actividad crea una versión nueva del catálogo. La base compartida
// por las demás pruebas debe conservar el catálogo sintético con el que arrancó.
const test = base.extend<{ origen: string }>({
  origen: async ({ page }, usar) => {
    const db = openDatabase(':memory:');
    const dist = new URL('../dist/', import.meta.url);
    const app = new Hono()
      .route('/api', createApp(db))
      .use('*', serveStatic({ root: fileURLToPath(dist) }))
      .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
    const servidor = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
    try {
      await once(servidor, 'listening');
      const direccion = servidor.address();
      if (!direccion || typeof direccion === 'string') throw new Error('El servidor de ensayo no tiene un puerto local.');
      await usar(`http://127.0.0.1:${direccion.port}`);
    } finally {
      await page.close();
      await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
      db.close();
    }
  },
});

test('TMP-77 P2-3 conserva la fuente y los controles de una actividad sin categoría de riesgo', async ({ page, request, origen }) => {
  const fecha = '2031-04-15';
  const { Workbook } = createRequire(import.meta.url)('exceljs') as typeof import('exceljs');
  const libro = new Workbook();
  libro.addWorksheet('zonas').addRows([
    ['codigo', 'nombre', 'tipo', 'orden_lineal'],
    ['Z-FIC-RIESGO', 'Recinto de prueba', 'pozo', 1],
  ]);
  libro.addWorksheet('actividades').addRows([
    ['codigo', 'empresa', 'sistema', 'descripcion', 'fuente_documento', 'fuente_pagina'],
    ['FIC-VENT', 'Empresa Nube', 'ventilador de prueba', 'Comprobar el interruptor de ensayo', 'Manual ficticio', 1],
  ]);
  libro.addWorksheet('checklist').addRows([
    ['codigo_actividad', 'orden', 'item', 'tipo_respuesta', 'critico'],
    ['FIC-VENT', 1, 'Interruptor en posición de control', 'si_no', 'si'],
  ]);
  libro.addWorksheet('intervenciones').addRows([
    ['numero_orden', 'empresa', 'sistema', 'tipo', 'codigo_actividad', 'fecha_inicio', 'hora_inicio',
      'fecha_fin', 'hora_fin', 'zona', 'descripcion', 'confianza'],
    ['SINT-REV-C', 'Empresa Nube', 'ventilador de prueba', 'inspeccion', 'FIC-VENT', fecha, '23:25',
      fecha, '23:45', 'Z-FIC-RIESGO', 'Revisión del recinto ficticio', 'alta'],
  ]);
  const actor = { 'X-Actor-Id': 'supervisor' };
  const sesion = await request.get(`${origen}/api/v2/sesion`, { headers: actor });
  expect(sesion.ok()).toBe(true);
  const { servidorId, revisionPermisos } = await sesion.json();
  const headers = { ...actor, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos };
  const id = randomUUID();
  const previa = await request.post(`${origen}/api/v2/importaciones`, { headers, multipart: {
    id, versionPlantilla: '1',
    archivo: {
      name: 'tmp-77-sintetico.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(await libro.xlsx.writeBuffer()),
    },
  } });
  expect(previa.status()).toBe(201);
  const { revision, resumen } = await previa.json();
  expect(resumen.invalidas).toBe(0);
  const aplicada = await request.post(`${origen}/api/v2/importaciones/${id}/aplicar`, { headers, data: { revision } });
  expect(aplicada.ok()).toBe(true);
  await page.goto(`${origen}/auditar?noche=${fecha}`);
  const tarjeta = page.getByRole('list', { name: 'Intervenciones', exact: true }).getByRole('listitem').filter({ hasText: 'SINT-REV-C' });
  await expect(tarjeta).toContainText('Sin puntaje');
  await expect(tarjeta.locator('.auditar-motivo')).toHaveText('Va primero según la hora de inicio, porque le faltan datos para calcular su puntaje.');
  await tarjeta.getByRole('button', { name: /^Ver fuentes/ }).click();
  await expect(tarjeta).toContainText('Manual ficticio · pág. 1', { timeout: 5_000 });
  await expect(tarjeta).toContainText('Interruptor en posición de control · Crítico');
  await expect(tarjeta).not.toContainText('5 factores sin dato');
});
