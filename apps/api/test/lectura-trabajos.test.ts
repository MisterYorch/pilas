import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { etag } from 'hono/etag';
import { expect, test } from 'vitest';
import { ColaTrabajosSchema } from '../../../packages/dominio/src/sincronizacion/trabajos.js';
import { resolverSesion } from '../src/rutas/registro-v2.js';
import { leerColaTrabajos } from '../src/rutas/lectura-trabajos.js';
import { entornoEntrega } from './entrega-fixture.js';

test('reutiliza la cola por sesión y noche, revalida con ETag e invalida al confirmar un evento', async () => {
  const entorno = entornoEntrega();
  try {
    const { db, id, plan, propuesta, cabeceras, confirmar } = entorno;
    const noche = '2026-12-09';
    const supervisor = await cabeceras('supervisor');
    const mantenedor = await cabeceras('mantenedor');
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan } }));
    const planAjeno = { ...plan, numeroIot: 'SINT-CACHE-2', empresa: 'Otra empresa',
      inicio: { fecha: noche }, fin: undefined };
    const idAjeno = randomUUID();
    await confirmar('supervisor', propuesta(0, {
      tipo: 'intervencion-planificada', datos: { plan: planAjeno },
    }, idAjeno));
    const leer = db.transaction((headers: HeadersInit) => leerColaTrabajos(db, resolverSesion(db, new Headers(headers)), noche));
    const inicial = leer(supervisor);
    const propio = leer(mantenedor);
    expect(leer(supervisor)).toBe(inicial);
    expect(leer(mantenedor)).toBe(propio);
    expect(ColaTrabajosSchema.parse(JSON.parse(inicial.cuerpo)).grupos[0]?.trabajos.map(({ id }) => id))
      .toEqual([id, idAjeno]);
    expect(ColaTrabajosSchema.parse(JSON.parse(propio.cuerpo)).grupos[0]?.trabajos.map(({ id }) => id)).toEqual([id]);

    const app = new Hono().use(etag()).get('/', (c) => {
      const resultado = leer(c.req.raw.headers);
      return c.body(resultado.cuerpo, 200, {
        'Cache-Control': 'no-store', 'Content-Type': 'application/json', ETag: resultado.etag,
      });
    });
    const respuesta = await app.request('/', {
      headers: { ...supervisor, 'If-None-Match': `"otra", W/${inicial.etag}` },
    });
    expect(respuesta.status).toBe(304);
    expect(respuesta.headers.get('ETag')).toBe(inicial.etag);
    expect(respuesta.headers.get('Cache-Control')).toBe('no-store');
    expect(respuesta.body).toBeNull();

    const cruzada = await app.request('/', { headers: { ...mantenedor, 'If-None-Match': inicial.etag } });
    expect(cruzada.status).toBe(200);
    expect(await cruzada.text()).toBe(propio.cuerpo);

    await confirmar('supervisor', propuesta(1, {
      tipo: 'intervencion-replanificada',
      datos: { plan: { ...planAjeno, inicio: { fecha: '2026-12-11' } } },
    }, idAjeno));
    expect(leer(mantenedor)).toBe(propio);
    expect(ColaTrabajosSchema.parse(JSON.parse(leer(supervisor).cuerpo)).grupos[0]?.trabajos.map(({ id }) => id))
      .toEqual([id]);

    await confirmar('mantenedor', propuesta(1, { tipo: 'intervencion-iniciada', datos: {} }));
    const posterior = await app.request('/', { headers: { ...supervisor, 'If-None-Match': inicial.etag } });
    expect(posterior.status).toBe(200);
    expect(posterior.headers.get('ETag')).not.toBe(inicial.etag);
    expect(ColaTrabajosSchema.parse(await posterior.json()).grupos.find(({ estado }) => estado === 'en_curso')?.trabajos[0])
      .toMatchObject({ id, version: 2 });
  } finally {
    entorno.cerrar();
  }
});
