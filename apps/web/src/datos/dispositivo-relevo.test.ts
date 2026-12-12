import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const alcance = {
  servidorId: 'estacion-sintetica', actorId: 'mantenedor', revisionPermisos: 'empresa-sintetica-r1',
  dispositivoId: '8befd26b-98fa-4fa9-8d7a-c562ae7452b1',
};
const directorio = () => Response.json({ receptores: [] });
const cargar = () => import('./dispositivo-relevo.js');

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { onLine: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('recuerda la inscripción al recargar y actualizar el directorio, y revalida tras un rechazo', async () => {
  const fetch = vi.fn()
    .mockImplementationOnce(directorio)
    .mockImplementationOnce(directorio)
    .mockResolvedValueOnce(Response.json({ error: { codigo: 'DISPOSITIVO_NO_INSCRITO' } }, { status: 404 }))
    .mockImplementation(directorio);
  vi.stubGlobal('fetch', fetch);
  const inicial = await cargar();
  await Promise.all([inicial.prepararDispositivo(alcance), inicial.prepararDispositivo(alcance)]);
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
  await inicial.prepararDispositivo(alcance);
  vi.resetModules();
  const recarga = await cargar();
  expect(await recarga.prepararDispositivo(alcance)).toBeDefined();
  expect(fetch).toHaveBeenCalledTimes(1);

  await recarga.prepararDispositivo(alcance, true);
  await recarga.prepararDispositivo(alcance, true);
  expect(fetch.mock.calls.map(([, opciones]) => opciones.method)).toEqual(['POST', 'GET', 'GET', 'POST']);
});

test('un cambio de revisión o de claves requiere registrar el alcance correspondiente', async () => {
  const fetch = vi.fn(directorio);
  vi.stubGlobal('fetch', fetch);
  const { prepararDispositivo } = await cargar();
  await prepararDispositivo(alcance);
  await prepararDispositivo({ ...alcance, revisionPermisos: 'empresa-sintetica-r2' });
  const { abrirBaseLocal } = await import('./base-local.js');
  const db = await abrirBaseLocal();
  const llaveClaves = (await db.getAllKeys('offline')).find((llave) => llave.startsWith('relevo:claves:'))!;
  await db.delete('offline', llaveClaves);
  await prepararDispositivo(alcance);
  expect(fetch).toHaveBeenCalledTimes(3);
});

test('persiste Retry-After entre cargas y también lo respeta al actualizar laptops', async () => {
  const reloj = vi.spyOn(Date, 'now').mockReturnValue(0);
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '120' } }))
    .mockImplementation(directorio);
  vi.stubGlobal('fetch', fetch);
  expect(await (await cargar()).prepararDispositivo(alcance)).toBeUndefined();

  vi.resetModules();
  const { prepararDispositivo } = await cargar();
  reloj.mockReturnValue(119_999);
  expect(await prepararDispositivo(alcance)).toBeUndefined();
  expect(await prepararDispositivo(alcance, true)).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(1);
  reloj.mockReturnValue(120_000);
  expect(await prepararDispositivo(alcance)).toBeDefined();
  expect(fetch).toHaveBeenCalledTimes(2);
});
