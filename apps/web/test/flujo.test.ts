import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { suscribirFlujoEventos } from '../src/sincronizacion/flujo.js';

class Fuente extends EventTarget {
  static instancias: Fuente[] = [];
  cerrada = false;

  constructor(readonly url: string) {
    super();
    Fuente.instancias.push(this);
  }

  onerror: (() => void) | null = null;
  onmessage: ((evento: MessageEvent<string>) => void) | null = null;

  close() { this.cerrada = true; }

  emitir(tipo: string, lastEventId: string, datos: unknown = {}) {
    const evento = new MessageEvent(tipo, { lastEventId, data: JSON.stringify(datos) });
    if (tipo === 'message') this.onmessage?.(evento);
    this.dispatchEvent(evento);
  }
}

const servidorId = '10000000-0000-4000-8000-000000000001';
const intervencionId = '10000000-0000-4000-8000-000000000002';
const id = '10000000-0000-4000-8000-000000000003';
const momento = '2026-12-10T06:25:00.000Z';
const aviso = { id, tipo: 'intervencion-iniciada', intervencionId, version: 2, momento };
const confirmado = {
  id, tipo: aviso.tipo, intervencionId, version: 2, sincronizadoEnServidor: momento,
  actor: { id: 'mantenedor', rol: 'mantenedor' },
  seq: '6', datos: {}, avisos: [], capturadoEnDispositivo: null, dispositivoId: null,
  importacionId: null, revisionPermisos: '1', esquema: 2,
};
const red = { onLine: true };
const ventana = new EventTarget();
const peticiones = vi.fn(async (ruta: string) => {
  if (ruta === '/api/v2/sesion') {
    return Response.json({ servidorId, revisionPermisos: '1', modo: 'simulado',
      actor: { id: 'supervisor', rol: 'supervisor' }, actores: [] });
  }
  const seq = new URL(ruta, 'http://local').searchParams.get('despues') ?? '5';
  return Response.json({ eventos: [], hasta: seq, siguiente: seq, hayMas: false });
});
const bajas: Array<() => void> = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', Fuente);
  vi.stubGlobal('navigator', red);
  vi.stubGlobal('window', ventana);
  vi.stubGlobal('fetch', peticiones);
  Fuente.instancias = [];
  red.onLine = true;
  peticiones.mockClear();
});
afterEach(() => {
  for (const cerrar of bajas.splice(0)) cerrar();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function suscribir() {
  const recibir = vi.fn();
  const listo = vi.fn();
  const cerrar = suscribirFlujoEventos('supervisor', recibir, listo);
  bajas.push(cerrar);
  return { recibir, listo, cerrar };
}

test('comparte EventSource, conserva el cursor y pausa toda petición sin red', async () => {
  const primera = suscribir();
  const segunda = suscribir();
  await vi.advanceTimersByTimeAsync(0);
  expect(Fuente.instancias).toHaveLength(1);
  const fuente = Fuente.instancias[0]!;
  expect(new URL(fuente.url, 'http://local').searchParams.get('actorId')).toBe('supervisor');
  fuente.emitir('listo', '5');
  fuente.emitir('message', '6', aviso);
  fuente.emitir('message', '6', aviso);
  expect(primera.recibir).toHaveBeenCalledExactlyOnceWith(aviso);
  expect(segunda.recibir).toHaveBeenCalledExactlyOnceWith(aviso);
  expect(primera.listo).toHaveBeenCalledTimes(1);

  primera.cerrar();
  expect(fuente.cerrada).toBe(false);
  red.onLine = false;
  ventana.dispatchEvent(new Event('offline'));
  const total = peticiones.mock.calls.length;
  await vi.advanceTimersByTimeAsync(45_000);
  expect(fuente.cerrada).toBe(true);
  expect(peticiones).toHaveBeenCalledTimes(total);
  red.onLine = true;
  ventana.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(0);
  expect(Fuente.instancias).toHaveLength(2);
  expect(new URL(Fuente.instancias[1]!.url, 'http://local').searchParams.get('despues')).toBe('6');
  segunda.cerrar();
  expect(Fuente.instancias[1]!.cerrada).toBe(true);
});

test('sondea al fallar SSE y reintenta con backoff desde el mismo cursor', async () => {
  const cliente = suscribir();
  await vi.advanceTimersByTimeAsync(0);
  const primera = Fuente.instancias[0]!;
  primera.emitir('listo', '5');
  peticiones.mockResolvedValueOnce(Response.json({
    eventos: [confirmado], hasta: '6', siguiente: '6', hayMas: false,
  }));
  primera.onerror?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(peticiones.mock.lastCall?.[0]).toContain('despues=5');
  expect(cliente.recibir).toHaveBeenCalledExactlyOnceWith(aviso);
  expect(primera.cerrada).toBe(true);
  await vi.advanceTimersByTimeAsync(999);
  expect(Fuente.instancias).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  const segunda = Fuente.instancias[1]!;
  expect(new URL(segunda.url, 'http://local').searchParams.get('despues')).toBe('6');
  segunda.onerror?.();
  await vi.advanceTimersByTimeAsync(1999);
  expect(Fuente.instancias).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(Fuente.instancias).toHaveLength(3);
});

test('usa el corte actual como punto de partida cuando el navegador carece de EventSource', async () => {
  vi.stubGlobal('EventSource', undefined);
  const cliente = suscribir();
  await vi.advanceTimersByTimeAsync(0);
  expect(peticiones.mock.lastCall?.[0]).toBe('/api/v2/eventos?limite=1');
  expect(cliente.listo).toHaveBeenCalledTimes(1);
  expect(cliente.recibir).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2000);
  expect(peticiones.mock.lastCall?.[0]).toContain('despues=5');
});

// ENTREGA-CARRERA (TMP-161): con el canal en retroceso, el evento «online» no hacía nada hasta el siguiente sondeo
// (hasta 15 s). Ahora reanuda ya, desde el mismo cursor, sin perder el evento que llegó durante el corte.
test('al volver la red con el sondeo en retroceso, reanuda ya desde el mismo cursor', async () => {
  vi.stubGlobal('EventSource', undefined);
  const cliente = suscribir();
  await vi.advanceTimersByTimeAsync(0);
  expect(cliente.listo).toHaveBeenCalledTimes(1);
  const caida = () => Promise.reject(new TypeError('Sin red'));
  peticiones.mockImplementationOnce(caida).mockImplementationOnce(caida).mockImplementationOnce(caida);
  await vi.advanceTimersByTimeAsync(2000 + 2000 + 4000);
  const hechas = peticiones.mock.calls.length;
  peticiones.mockResolvedValueOnce(Response.json({ eventos: [confirmado], hasta: '6', siguiente: '6', hayMas: false }));
  ventana.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(0);
  expect(peticiones).toHaveBeenCalledTimes(hechas + 1);
  expect(peticiones.mock.lastCall?.[0]).toContain('despues=5');
  expect(cliente.recibir).toHaveBeenCalledExactlyOnceWith(aviso);
});
