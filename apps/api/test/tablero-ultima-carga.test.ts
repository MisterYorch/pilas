import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { generarLibro, noche } from '../../../fixtures/sinteticos/guion-demo/libro.js';
import { sumarDias } from '../../../packages/dominio/src/conflictos/tiempo.js';
import { RespuestaTableroSchema, RespuestaUltimaCargaSchema } from '../../../packages/dominio/src/tablero/index.js';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/database.js';

// TABLERO-INICIO (TMP-156): la cabecera del Tablero del Supervisor lee la última carga del reporte semanal.
const libro = new URL('../../../fixtures/sinteticos/plantilla-v1/ventana-segura-sintetico.xlsx', import.meta.url);

async function sesion(app: ReturnType<typeof createApp>, actor: string) {
  const cuerpo = await (await app.request('/v2/sesion', { headers: { 'X-Actor-Id': actor } })).json() as {
    servidorId: string; revisionPermisos: string; actor: { id: string };
  };
  return { 'X-Actor-Id': cuerpo.actor.id, 'X-Servidor-Id': cuerpo.servidorId, 'X-Revision-Permisos': cuerpo.revisionPermisos };
}

async function aplicarLibro(app: ReturnType<typeof createApp>, supervisor: HeadersInit, bytes: Uint8Array<ArrayBuffer>) {
  const archivo = new FormData();
  archivo.set('archivo', new Blob([bytes]), 'ventana-segura-sintetico.xlsx');
  archivo.set('id', randomUUID());
  archivo.set('versionPlantilla', '1');
  const previa = await app.request('/v2/importaciones', { method: 'POST', headers: supervisor, body: archivo });
  expect(previa.status).toBe(201);
  const informe = await previa.json() as { id: string; revision: string };
  const cabeceras = new Headers(supervisor);
  cabeceras.set('Content-Type', 'application/json');
  const aplicada = await app.request(`/v2/importaciones/${informe.id}/aplicar`, {
    method: 'POST', headers: cabeceras, body: JSON.stringify({ revision: informe.revision }),
  });
  expect(aplicada.ok).toBe(true);
  return await aplicada.json() as { id: string; aplicadoEn: string };
}

test('la última carga da período, empresas y trabajos nuevos, solo al Supervisor', async () => {
  const db = openDatabase(':memory:');
  try {
    const app = createApp(db);
    const supervisor = await sesion(app, 'supervisor');
    const vacia = RespuestaUltimaCargaSchema.parse(await (await app.request('/v2/tablero/ultima-carga', { headers: supervisor })).json());
    expect(vacia).toEqual({ hayTrabajos: false, carga: null });

    const recibo = await aplicarLibro(app, supervisor, new Uint8Array(await readFile(libro)));

    const respuesta = await app.request('/v2/tablero/ultima-carga', { headers: supervisor });
    expect(respuesta.headers.get('Cache-Control')).toBe('no-store');
    const { hayTrabajos, carga } = RespuestaUltimaCargaSchema.parse(await respuesta.json());
    expect(hayTrabajos).toBe(true);
    expect(carga).toMatchObject({ id: recibo.id, aplicadoEn: recibo.aplicadoEn, actualizados: [] });
    expect(carga!.nuevos.length).toBeGreaterThan(0);
    expect(carga!.empresas.length).toBeGreaterThan(0);
    expect(carga!.desde < carga!.hasta).toBe(true);

    // El período cubre exactamente los trabajos de la carga en el tablero.
    const tablero = RespuestaTableroSchema.parse(await (await app.request(
      `/v2/tablero?desde=${carga!.desde}&hasta=${carga!.hasta}`, { headers: supervisor },
    )).json());
    // Base vacía antes de importar: todos los trabajos del período son los nuevos de esta carga.
    expect(new Set(tablero.trabajos.map(({ id }) => id))).toEqual(new Set(carga!.nuevos));
    expect(new Set(tablero.trabajos.filter(({ id }) => carga!.nuevos.includes(id)).map(({ empresa }) => empresa)))
      .toEqual(new Set(carga!.empresas));

    const porId = await app.request(`/v2/tablero/ultima-carga?importacion=${recibo.id}`, { headers: supervisor });
    expect(RespuestaUltimaCargaSchema.parse(await porId.json()).carga?.id).toBe(recibo.id);
    const otra = await app.request(`/v2/tablero/ultima-carga?importacion=${randomUUID()}`, { headers: supervisor });
    expect(RespuestaUltimaCargaSchema.parse(await otra.json())).toEqual({ hayTrabajos: true, carga: null });

    expect((await app.request('/v2/tablero/ultima-carga?importacion=x', { headers: supervisor })).status).toBe(400);
    expect((await app.request('/v2/tablero/ultima-carga?otra=1', { headers: supervisor })).status).toBe(400);
    expect((await app.request('/v2/tablero/ultima-carga', { headers: await sesion(app, 'operador') })).status).toBe(403);
  } finally {
    db.close();
  }
});

test('al replanificar, el período de la primera carga se conserva y la última señala los trabajos actualizados', async () => {
  const db = openDatabase(':memory:');
  try {
    const app = createApp(db);
    const headers = await sesion(app, 'supervisor');
    const primera = await aplicarLibro(app, headers, new Uint8Array(await generarLibro()));
    const ruta = '/v2/tablero/ultima-carga';
    const leerCarga = async (consulta = '') =>
      RespuestaUltimaCargaSchema.parse(await (await app.request(ruta + consulta, { headers })).json()).carga;
    const carga = await leerCarga();
    expect(carga).toMatchObject({ id: primera.id, desde: noche, hasta: sumarDias(noche, 1), actualizados: [] });
    expect(carga!.nuevos).toHaveLength(2);

    const fecha = sumarDias(noche, 7);
    const segunda = await aplicarLibro(app, headers, new Uint8Array(await generarLibro({ fecha })));
    expect(await leerCarga(`?importacion=${primera.id}`)).toEqual(carga);
    expect(await leerCarga()).toEqual({
      ...carga, id: segunda.id, aplicadoEn: segunda.aplicadoEn,
      desde: fecha, hasta: sumarDias(fecha, 1), nuevos: [], actualizados: carga!.nuevos,
    });
  } finally {
    db.close();
  }
});
