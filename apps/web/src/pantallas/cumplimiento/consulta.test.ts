import { afterEach, expect, it, vi } from 'vitest';
import { evaluarCumplimiento } from '../../../../../packages/dominio/src/cumplimiento/index.js';
import { consultarPeriodo, exportarPeriodo } from './consulta.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('descarga el Excel con la fecha inicial del informe y solicita su mismo corte', async () => {
  const periodo = { desde: '2026-12-09', hasta: '2026-12-12' };
  const informe = evaluarCumplimiento({ corteSeq: '184', intervenciones: [] }, periodo);
  const enlace = { href: '', download: '', click: vi.fn() };
  const respuesta = new Response(new Blob(['Excel'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const fetch = vi.fn().mockResolvedValue(respuesta);
  const control = new AbortController();
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('document', { createElement: () => enlace });
  vi.stubGlobal('window', { setTimeout: vi.fn() });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:informe');

  const cabeceras = { 'X-Actor-Id': 'supervisor', 'X-Servidor-Id': 'servidor-ficticio', 'X-Revision-Permisos': '1' };
  const nombre = await exportarPeriodo({ informe, periodo, cabeceras }, control.signal);

  expect(fetch).toHaveBeenCalledWith('/api/v2/exportar?desde=2026-12-09&hasta=2026-12-12&corte=184', expect.objectContaining({
    signal: control.signal,
  }));
  expect(enlace.download).toBe('pilas-cumplimiento-2026-12-09.xlsx');
  expect(nombre).toBe(enlace.download);
  expect(enlace.click).toHaveBeenCalledOnce();
});

it('explica cómo corregir el período cuando el servidor rechaza sus fechas o el corte', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ servidorId: 'servidor-ficticio', revisionPermisos: '1' }))
    .mockResolvedValueOnce(Response.json({
      error: { codigo: 'SOLICITUD_INVALIDA', mensaje: 'Indique un período válido de 1 a 31 días y un corte existente.' },
    }, { status: 400 })));

  const consulta = consultarPeriodo({ desde: '2026-12-12', hasta: '2026-12-09' }, new AbortController().signal);
  await expect(consulta).rejects.toThrow('Elige un período de 1 a 31 días. Pulsa Consultar período para usar el último corte.');
});
