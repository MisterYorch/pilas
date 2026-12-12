import { afterEach, expect, test, vi } from 'vitest';
import { nocheActual, sumarDias } from '../../../packages/dominio/src/conflictos/tiempo.js';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/database.js';

// TMP-168: la sala con base vacía (sin PILAS_NOCHE_DEMO) abre la misma noche que las pantallas a cualquier hora.
const HORAS: readonly (readonly [string, string])[] = [
  ['2026-12-10T22:00:00-05:00', '2026-12-10'],
  ['2026-12-10T23:30:00-05:00', '2026-12-10'],
  ['2026-12-11T00:30:00-05:00', '2026-12-10'],
  ['2026-12-11T03:00:00-05:00', '2026-12-10'],
  ['2026-12-11T05:00:00-05:00', '2026-12-10'],
  ['2026-12-11T06:00:00-05:00', '2026-12-10'],
  ['2026-12-11T09:00:00-05:00', '2026-12-10'],
  ['2026-12-11T14:00:00-05:00', '2026-12-11'],
];

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

test.each(HORAS)('a las %s, con base vacía, el tablero sin rango abre la noche del %s', async (reloj, noche) => {
  vi.stubEnv('PILAS_NOCHE_DEMO', '');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(reloj));
  const db = openDatabase(':memory:');
  try {
    const app = createApp(db);
    const sesion = await app.request('/v2/sesion', { headers: { 'X-Actor-Id': 'supervisor' } });
    expect(sesion.status).toBe(200);
    const { servidorId, revisionPermisos, nocheDemo } = await sesion.json() as Record<string, string | undefined>;
    expect(nocheDemo).toBeUndefined();
    const respuesta = await app.request('/v2/tablero', {
      headers: { 'X-Actor-Id': 'supervisor', 'X-Servidor-Id': servidorId!, 'X-Revision-Permisos': revisionPermisos! },
    });
    expect(respuesta.status).toBe(200);
    const { desde, hasta } = await respuesta.json() as { desde: string; hasta: string };
    expect({ desde, hasta }).toEqual({ desde: noche, hasta: sumarDias(noche, 1) });
    expect(desde).toBe(nocheActual(new Date()));
  } finally {
    db.close();
  }
});

// TMP-168 r2 (P2-1): con trabajos solo del 9 y el reloj a las 09:00 del 11, Línea no salta a la última noche con
// trabajos: abre la noche del Tablero (la del 10, vacía) y la fecha explícita sigue mandando.
test('Línea sin fecha abre la noche del Tablero aunque esté vacía; ?fecha=2026-12-09 abre el trabajo del 9', async () => {
  vi.stubEnv('PILAS_NOCHE_DEMO', '');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T09:00:00-05:00'));
  const db = openDatabase(':memory:');
  try {
    const app = createApp(db);
    const trabajo = {
      numeroIot: 'IOT-S-901', empresa: 'Empresa Energía', tipo: 'mantenimiento',
      inicio: { fecha: '2026-12-09', hora: '22:00' }, fin: { fecha: '2026-12-09', hora: '23:30' },
      zona: { codigo: 'INT-A-B', nombre: 'Interestación A-B', tipo: 'interestacion', ordenLineal: 2 },
      requiereEnergia: true, descripcion: 'Inspección sintética de la noche del 9', confianza: 'alta',
    };
    db.prepare('INSERT INTO eventos (id, tipo, payload, creado_en) VALUES (?, ?, ?, ?)')
      .run('evt-IOT-S-901', 'intervencion-programada', JSON.stringify(trabajo), '2026-12-09T20:00:00.000Z');

    const sesion = await (await app.request('/v2/sesion', { headers: { 'X-Actor-Id': 'supervisor' } })).json() as Record<string, string>;
    const tablero = await (await app.request('/v2/tablero', {
      headers: { 'X-Actor-Id': 'supervisor', 'X-Servidor-Id': sesion.servidorId!, 'X-Revision-Permisos': sesion.revisionPermisos! },
    })).json() as { desde: string };
    expect(tablero.desde).toBe('2026-12-10');

    const linea = await app.request('/noche');
    expect(linea.status).toBe(200);
    expect(await linea.json()).toMatchObject({ fecha: '2026-12-10', trabajos: [], resumen: { trabajos: 0 }, noches: ['2026-12-09'] });

    const delNueve = await app.request('/noche?fecha=2026-12-09');
    expect(delNueve.status).toBe(200);
    expect(await delNueve.json()).toMatchObject({
      fecha: '2026-12-09', resumen: { trabajos: 1 }, trabajos: [expect.objectContaining({ numeroIot: 'IOT-S-901' })],
    });
  } finally {
    db.close();
  }
});
