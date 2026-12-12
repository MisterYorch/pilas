import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { RespuestaActividadSchema } from '../../../packages/dominio/src/tablero/index.js';
import { expect, test } from 'vitest';
import { VistaEntregaSchema } from '../../../packages/dominio/src/entrega/contrato.js';
import { AckV2Schema, ErrorV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { leerIntervencion, resolverSesion } from '../src/rutas/registro-v2.js';
import { entornoEntrega, fotosEntrega } from './entrega-fixture.js';

test('el comentario por POST /v2/eventos respeta alcance, versión e idempotencia', async () => {
  const entorno = entornoEntrega();
  try {
    const { db, id, plan, propuesta, confirmar, cabeceras, request } = entorno;
    const alta = propuesta(0, { tipo: 'intervencion-planificada', datos: { plan } });
    await confirmar('supervisor', alta);
    const ajeno = randomUUID();
    await confirmar('supervisor', propuesta(0, {
      tipo: 'intervencion-planificada', datos: { plan: { ...plan, empresa: 'Otra empresa inventada' } },
    }, ajeno));
    const texto = 'Registro sintético: < prueba > & revisión.';
    const comentario = {
      id: randomUUID(), dispositivoId: alta.dispositivoId, versionBase: 1,
      capturadoEnDispositivo: alta.capturadoEnDispositivo, tipo: 'comentario-agregado',
      payload: { intervencionId: id, texto },
    };
    const publicar = async (actor: string, cuerpo: unknown = comentario) => request('/v2/eventos', {
      method: 'POST', headers: { ...await cabeceras(actor), 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    for (const textoInvalido of ['', '   ', 'x'.repeat(2001)]) {
      const invalido = await publicar('operador', { ...comentario, payload: { intervencionId: id, texto: textoInvalido } });
      expect(invalido.status).toBe(422);
      expect(ErrorV2Schema.parse(await invalido.json()).error.codigo).toBe('DATOS_INVALIDOS');
    }
    const { payload, ...base } = comentario;
    expect((await publicar('operador', { ...base, intervencionId: payload.intervencionId, datos: { texto } })).status)
      .toBe(422);
    expect((await publicar('operador', { ...comentario, payload: { ...payload, rol: 'supervisor' } })).status).toBe(422);
    expect((await publicar('mantenedor', { ...comentario, payload: { intervencionId: ajeno, texto } })).status).toBe(404);

    const nuevo = await publicar('operador');
    expect(nuevo.status).toBe(201);
    const ack = AckV2Schema.parse(await nuevo.json());
    expect(ack).toMatchObject({ duplicado: false, evento: { intervencionId: id, version: 2, datos: { texto, versionOperativa: 1 } } });
    const segundo = await publicar('mantenedor', { ...comentario, id: randomUUID(), versionBase: 1 });
    expect(segundo.status).toBe(201);

    const duplicado = await publicar('operador');
    expect(duplicado.status).toBe(200);
    expect(AckV2Schema.parse(await duplicado.json())).toEqual({ ...ack, duplicado: true });
    const colision = await publicar('operador', { ...comentario, payload: { intervencionId: id, texto: 'Edición' } });
    expect(colision.status).toBe(409);
    expect(ErrorV2Schema.parse(await colision.json()).error.codigo).toBe('ID_REUTILIZADO');

    const tercero = await publicar('supervisor', { ...comentario, id: randomUUID(), versionBase: 1 });
    expect(tercero.status).toBe(201);
    const sesion = resolverSesion(db, new Headers(await cabeceras('supervisor')));
    expect(leerIntervencion(db, sesion, id)).toMatchObject({ comentarios: 3, version: 1, versionRegistro: 4, estado: 'planificada' });

    await confirmar('supervisor', propuesta(1, {
      tipo: 'intervencion-replanificada', datos: { plan: { ...plan, descripcion: 'Plan sintético actualizado' } },
    }));
    expect(leerIntervencion(db, sesion, id)).toMatchObject({ comentarios: 3, version: 2, versionRegistro: 5, estado: 'planificada' });
  } finally {
    entorno.cerrar();
  }
});

test('las capturas de una cola conservan su base operativa aunque otro actor comente', async () => {
  const entorno = entornoEntrega();
  try {
    const { db, id, plan, propuesta, confirmar, cabeceras, request } = entorno;
    const alta = await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan: { ...plan, codigoActividad: 'ACT-DEMO' } } }));
    const inicio = propuesta(1, { tipo: 'intervencion-iniciada', datos: {} });
    const respuesta = propuesta(2, { tipo: 'respuesta-checklist', datos: { orden: 4, valor: true } });
    const publicar = async (cuerpo: unknown, actor: string) => request('/v2/eventos', {
      method: 'POST', headers: { ...await cabeceras(actor), 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    const comentario = {
      id: randomUUID(), dispositivoId: alta.dispositivoId, capturadoEnDispositivo: alta.capturadoEnDispositivo,
      versionBase: 1, tipo: 'comentario-agregado', payload: { intervencionId: id, texto: 'Comentario de prueba.' },
    };
    expect((await publicar(comentario, 'operador')).status).toBe(201);
    const sesion = resolverSesion(db, new Headers(await cabeceras('supervisor')));
    expect(leerIntervencion(db, sesion, id)).toMatchObject({ version: 1, comentarios: 1 });
    expect((await publicar(inicio, 'mantenedor')).status).toBe(201);
    expect((await publicar(respuesta, 'mantenedor')).status).toBe(201);
    expect((await publicar({ ...comentario, id: randomUUID() }, 'operador')).status).toBe(201);
    expect((await publicar({ ...comentario, id: randomUUID(), versionBase: 4 }, 'operador')).status).toBe(409);
    const desactualizada = await publicar({ ...respuesta, id: randomUUID() }, 'mantenedor');
    expect(desactualizada.status).toBe(409);
    expect(ErrorV2Schema.parse(await desactualizada.json()).error).toMatchObject({
      codigo: 'VERSION_DESACTUALIZADA', detalles: { versionActual: 3 },
    });
    expect(leerIntervencion(db, sesion, id)).toMatchObject({ version: 3, comentarios: 2 });
  } finally {
    entorno.cerrar();
  }
});

test('Entrega conserva su proyección y acepta inicio, checklist y firma después de un comentario', async () => {
  const entorno = entornoEntrega();
  try {
    const { id, plan, propuesta, confirmar, cabeceras, request, subir } = entorno;
    const alta = await confirmar('supervisor', propuesta(0, {
      tipo: 'intervencion-planificada', datos: { plan: { ...plan, codigoActividad: 'ACT-DEMO' } },
    }));
    const headers = await cabeceras('supervisor');
    const leer = async () => {
      const respuesta = await request(`/entrega/${id}`, { headers });
      expect(respuesta.status).toBe(200);
      return VistaEntregaSchema.parse(await respuesta.json()).proyeccion;
    };
    const anterior = await leer();

    const comentario = await request('/v2/eventos', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(), dispositivoId: alta.dispositivoId, capturadoEnDispositivo: alta.capturadoEnDispositivo,
        versionBase: 1, tipo: 'comentario-agregado', payload: { intervencionId: id, texto: 'Nota sintética de la cuadrilla.' },
      }),
    });
    expect(comentario.status).toBe(201);
    expect(await leer()).toEqual(anterior);

    const inicio = await confirmar('mantenedor', propuesta(1, { tipo: 'intervencion-iniciada', datos: {} }));
    expect(inicio.datos.versionOperativa).toBe(2);
    expect(await leer()).toMatchObject({ estado: 'en_curso', version: 2 });

    await confirmar('mantenedor', propuesta(2, { tipo: 'respuesta-checklist', datos: { orden: 4, valor: true } }));
    const foto = await subir('mantenedor', fotosEntrega.antes);
    await confirmar('mantenedor', propuesta(3, { tipo: 'entrega-registrada', datos: { evidencias: [foto] } }));
    expect(await leer()).toMatchObject({
      estado: 'entregada', version: 4,
      respuestas: [{ datos: { orden: 4, valor: true } }],
      custodia: [{ tipo: 'entrega-registrada', datos: { evidencias: [foto] } }],
    });
  } finally {
    entorno.cerrar();
  }
});

test('el registro vincula al comentario solo imágenes válidas subidas por el mismo actor y trabajo', async () => {
  const entorno = entornoEntrega();
  try {
    const { id, plan, propuesta, confirmar, cabeceras, request, subir } = entorno;
    const alta = await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan } }));
    const ajeno = randomUUID();
    await confirmar('supervisor', propuesta(0, {
      tipo: 'intervencion-planificada', datos: { plan: { ...plan, empresa: 'Otra empresa inventada' } },
    }, ajeno));

    const hash = await subir('mantenedor', fotosEntrega.antes);
    const comentario = {
      id: randomUUID(), dispositivoId: alta.dispositivoId, versionBase: 1, tipo: 'comentario-agregado',
      capturadoEnDispositivo: alta.capturadoEnDispositivo,
      payload: { intervencionId: id, texto: 'Evidencia sintética del soporte.', evidencias: [hash] },
    };
    const publicar = async (actor: string, cuerpo = comentario) => request('/v2/eventos', {
      method: 'POST', headers: { ...await cabeceras(actor), 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    const ruta = (trabajo: string) => `/v2/intervenciones/${trabajo}/evidencias/${hash}`;
    const mantenedor = await cabeceras('mantenedor');
    const operador = await cabeceras('operador');
    const put = (trabajo: string, headers: Record<string, string>, tipo: string, bytes: Uint8Array<ArrayBuffer>) => request(ruta(trabajo), {
      method: 'PUT', headers: { ...headers, 'Content-Type': tipo }, body: bytes,
    });
    const jpeg = new Uint8Array(readFileSync(fotosEntrega.antes));
    expect((await put(id, mantenedor, 'image/svg+xml', new Uint8Array([1]))).status).toBe(415);
    expect((await put(id, mantenedor, 'image/jpeg', new Uint8Array([1]))).status).toBe(415);
    expect((await put(id, mantenedor, 'image/jpeg', new Uint8Array(2 * 1024 * 1024 + 1))).status).toBe(413);
    expect((await put(ajeno, mantenedor, 'image/jpeg', jpeg)).status).toBe(404);
    expect((await put(id, operador, 'image/jpeg', jpeg)).status).toBe(403);
    expect((await request(ruta(id), { headers: operador })).status).toBe(404);

    expect((await publicar('mantenedor', { ...comentario, payload: { ...comentario.payload, intervencionId: ajeno } })).status).toBe(404);
    const deOtroActor = await publicar('supervisor');
    expect(deOtroActor.status).toBe(409);
    expect(ErrorV2Schema.parse(await deOtroActor.json()).error.codigo).toBe('EVIDENCIA_PENDIENTE');
    expect((await publicar('operador')).status).toBe(403);
    // FICHA-ADJ r3 (P3-8 de REV-OF-ADJUNTOS-r2): tope de tres hashes distintos y sin repetidos.
    const segundo = await subir('mantenedor', fotosEntrega.despues);
    for (const evidencias of [[hash, segundo, hash], [hash, segundo, 'a'.repeat(64), 'b'.repeat(64)]]) {
      const rechazo = await publicar('mantenedor', { ...comentario, id: randomUUID(), payload: { ...comentario.payload, evidencias } });
      expect(rechazo.status).toBe(422);
      expect(ErrorV2Schema.parse(await rechazo.json()).error.codigo).toBe('DATOS_INVALIDOS');
    }

    const nuevo = await publicar('mantenedor');
    expect(nuevo.status).toBe(201);
    expect(AckV2Schema.parse(await nuevo.json()).evento.datos).toMatchObject({ evidencias: [hash], versionOperativa: 1 });
    expect((await publicar('mantenedor')).status).toBe(200);

    const actividad = await request(`/v2/intervenciones/${id}/actividad`, { headers: operador });
    expect(actividad.status).toBe(200);
    expect(RespuestaActividadSchema.parse(await actividad.json()).eventos.at(-1)).toMatchObject({
      id: comentario.id, adjuntos: [{ tipo: 'foto', id: hash, bytes: jpeg.byteLength }],
    });
    const foto = await request(ruta(id), { headers: operador });
    expect(foto.status).toBe(200);
    expect(foto.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await foto.arrayBuffer())).toEqual(jpeg);
    expect((await request(ruta(ajeno), { headers: operador })).status).toBe(404);
  } finally {
    entorno.cerrar();
  }
});
