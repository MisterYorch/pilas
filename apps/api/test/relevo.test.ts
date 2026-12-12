import { firmar, generarCifradoRelevo, generarFirmaRelevo, mensajeInscripcion, publicarClave } from '../../../packages/dominio/src/relevo/crypto.js';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { AckV2Schema, SesionV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { LIMITES_RELEVO, sellarSobre, type CabeceraSobre } from '../../../packages/dominio/src/relevo/sobre.js';
import { createApp } from '../src/app.js';
import { relevo } from '../src/rutas/relevo.js';
import { sembrarCatalogoDePrueba, zonaSintetica } from './catalogo-sincronizacion.js';

// Relevo QR (TMP-128). Datos inventados; ningún identificador procede del Metro.
let db: Database.Database;
let app: ReturnType<typeof createApp>;
const dispositivoId = randomUUID();
const dispositivoReceptor = randomUUID();
const autor = await generarFirmaRelevo();
const receptor = await generarFirmaRelevo();
const revisor = await generarFirmaRelevo();

async function inscribir(actor: string, id: string, firma: CryptoKeyPair) {
  const sesionActual = await sesion(actor);
  const firmaPublica = await publicarClave(firma.publicKey);
  const cifradoPublico = await publicarClave((await generarCifradoRelevo()).publicKey);
  const prueba = await firmar('inscripcion', mensajeInscripcion(sesionActual.servidorId, actor, id, firmaPublica, cifradoPublico), firma.privateKey);
  const respuesta = await app.request('/v2/relevo/dispositivos', {
    method: 'POST', headers: await cabeceras(actor), body: JSON.stringify({ dispositivoId: id, firmaPublica, cifradoPublico, prueba }),
  });
  expect(respuesta.status).toBe(200);
}

beforeEach(async () => {
  db = new Database(':memory:');
  app = createApp(db);
  sembrarCatalogoDePrueba(db);
  await inscribir('mantenedor', dispositivoId, autor);
  await inscribir('supervisor', dispositivoReceptor, receptor);
  await inscribir('supervisor-revisor', dispositivoId, revisor);
});
afterEach(() => db.close());

async function sesion(actor: string) {
  const respuesta = await app.request('/v2/sesion', { headers: { 'X-Actor-Id': actor } });
  return SesionV2Schema.parse(await respuesta.json());
}

async function cabeceras(actor: string) {
  const { servidorId, revisionPermisos } = await sesion(actor);
  return {
    'X-Actor-Id': actor, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos,
    'Content-Type': 'application/json',
  };
}

async function planificar(empresa = 'Empresa Ficticia') {
  const intervencionId = randomUUID();
  const respuesta = await app.request('/v2/eventos', {
    method: 'POST', headers: await cabeceras('supervisor'), body: JSON.stringify({
      id: randomUUID(), dispositivoId: randomUUID(), intervencionId, versionBase: 0,
      capturadoEnDispositivo: '2026-12-10T21:00:00-05:00', tipo: 'intervencion-planificada',
      datos: { plan: { numeroOrden: `ORD-S-${intervencionId.slice(0, 4)}`, empresa, tipo: 'mantenimiento',
        descripcion: 'Trabajo sintético en el túnel', zona: zonaSintetica, inicio: { fecha: '2026-12-10', hora: '23:00' } } },
    }),
  });
  expect(respuesta.status).toBe(201);
  return intervencionId;
}

/** Tres registros del mantenedor en la forma de POST /v2/eventos: inicio, hallazgo sin foto y comentario. */
function registrosEnCola(intervencionId: string) {
  const base = { dispositivoId, capturadoEnDispositivo: '2026-12-10T23:10:00-05:00' };
  return [
    { ...base, id: randomUUID(), intervencionId, versionBase: 1, tipo: 'intervencion-iniciada', datos: {} },
    { ...base, id: randomUUID(), intervencionId, versionBase: 2, tipo: 'hallazgo-registrado', datos: {
      hallazgoId: randomUUID(), clase: 'observacion', severidad: 'menor', descripcion: 'Soporte sintético con holgura',
    } },
    { ...base, id: randomUUID(), versionBase: 3, tipo: 'comentario-agregado', payload: { intervencionId, texto: 'Sigo en el tramo' } },
  ];
}

async function sobreDe(eventos: unknown[], cambios: Partial<CabeceraSobre> = {}, privada = autor.privateKey) {
  const { servidorId, revisionPermisos } = await sesion('mantenedor');
  return sellarSobre({
    v: 2, servidorId, revisionPermisos, dispositivoId, actorId: 'mantenedor', receptor: { actorId: 'supervisor', dispositivoId: dispositivoReceptor },
    creado: '2026-12-11T04:12:00.000Z', eventos: eventos as CabeceraSobre['eventos'], ...cambios,
  }, privada);
}

async function relevar(sobre: unknown, actor = 'supervisor', extra: Record<string, string> = {}, privada = receptor.privateKey) {
  const huella = (sobre as { hashes?: { sobre: string } })?.hashes?.sobre ?? '';
  const firmaReceptor = await firmar('confirmacion', huella, privada);
  return app.request('/v2/relevo', {
    method: 'POST', headers: { ...await cabeceras(actor), ...extra }, body: JSON.stringify({ sobre, dispositivoReceptor, firmaReceptor }),
  });
}

const contar = (sql: string, ...parametros: unknown[]) => (db.prepare(sql).get(...parametros) as { total: number }).total;

test('actualizar el directorio valida la inscripción y su tasa deja disponible el registro de trabajos', async () => {
  const headers = await cabeceras('mantenedor');
  const ruta = '/v2/relevo/dispositivos?dispositivoId=';
  const ausente = await app.request(ruta + dispositivoReceptor, { headers });
  expect(ausente.status).toBe(404);
  const directorio = await app.request(ruta + dispositivoId, { headers });
  expect(directorio.status).toBe(200);
  expect((await directorio.json()).receptores).toEqual(expect.arrayContaining([
    expect.objectContaining({ actorId: 'supervisor', dispositivoId: dispositivoReceptor }),
  ]));
  for (let i = 0; i < 7; i++) {
    expect((await app.request(ruta + dispositivoId, { headers })).status).toBe(200);
  }
  const limitada = await app.request('/v2/relevo/dispositivos', { method: 'POST', headers, body: '{}' });
  expect(limitada.status).toBe(429);
  expect(Number(limitada.headers.get('Retry-After'))).toBeGreaterThan(0);
  expect((await limitada.json()).error.codigo).toBe('TASA_EXCEDIDA');
  const trabajo = await planificar();
  const [inicio] = registrosEnCola(trabajo);
  const confirmada = await app.request('/v2/eventos', { method: 'POST', headers, body: JSON.stringify(inicio) });
  expect(confirmada.status).toBe(201);
});

describe('POST /v2/relevo', () => {
  test('audita firmas ausentes, ajenas y dispositivos sin inscripción antes de cualquier escritura', async () => {
    const trabajo = await planificar();
    const firmado = await sobreDe(registrosEnCola(trabajo));
    const sinFirma = { ...firmado, firma: undefined };
    const otraFirma = await generarFirmaRelevo();
    await inscribir('mantenedor', randomUUID(), otraFirma);
    const ajena = await sobreDe(registrosEnCola(trabajo), {}, otraFirma.privateKey);
    const dispositivoAjeno = randomUUID();
    const noInscrito = await sobreDe(registrosEnCola(trabajo).map((evento) => ({ ...evento, dispositivoId: dispositivoAjeno })),
      { dispositivoId: dispositivoAjeno });
    await inscribir('operador', dispositivoId, await generarFirmaRelevo());
    const actorAjeno = await sobreDe(registrosEnCola(trabajo), { actorId: 'operador' });
    for (const sobre of [sinFirma, ajena, noInscrito, actorAjeno]) {
      expect((await relevar(sobre)).status).toBe(403);
    }
    expect((await relevar(firmado, 'supervisor', {}, autor.privateKey)).status).toBe(403);
    expect(contar("SELECT COUNT(*) AS total FROM auditoria_v2 WHERE accion = 'relevo-qr' AND resultado = 'denegado'")).toBe(5);
    expect(contar('SELECT COUNT(*) AS total FROM eventos_v2 WHERE intervencion_id = ?', trabajo)).toBe(1);
  });

  test('persiste las denegaciones de negocio de un sobre, aunque cambie la versión después', async () => {
    const trabajo = await planificar();
    const [inicio, hallazgo] = registrosEnCola(trabajo);
    const sobre = await sobreDe([hallazgo]);
    const rechazo = await (await relevar(sobre)).json();
    expect(rechazo.resultados[0]).toMatchObject({ estado: 'rechazado', codigo: 'VERSION_DESACTUALIZADA' });
    expect((await relevar(await sobreDe([inicio]))).status).toBe(200);
    expect(await (await relevar(sobre)).json()).toEqual(rechazo);
    expect(contar("SELECT COUNT(*) AS total FROM auditoria_v2 WHERE objetivo = ? AND resultado = 'denegado'", trabajo)).toBe(1);
    expect(contar('SELECT COUNT(*) AS total FROM eventos_v2 WHERE id = ?', hallazgo!.id)).toBe(0);
  });

  test('un fallo operativo revierte el lote y permite confirmar el mismo sobre', async () => {
    const trabajo = await planificar();
    const sobre = await sobreDe(registrosEnCola(trabajo));
    db.exec(`CREATE TEMP TRIGGER fallo_relevo BEFORE INSERT ON eventos_v2
      WHEN NEW.tipo = 'hallazgo-registrado' BEGIN SELECT RAISE(ABORT, 'fallo sintético'); END`);
    expect((await relevar(sobre)).status).toBe(500);
    expect(contar('SELECT COUNT(*) AS total FROM eventos_v2 WHERE intervencion_id = ?', trabajo)).toBe(1);
    expect(contar('SELECT COUNT(*) AS total FROM recibos_relevo')).toBe(0);
    db.exec('DROP TRIGGER fallo_relevo');
    expect((await relevar(sobre)).status).toBe(200);
    expect(contar('SELECT COUNT(*) AS total FROM eventos_v2 WHERE intervencion_id = ?', trabajo)).toBe(5);
  });

  test('una segunda clave no reemplaza el vínculo registrado y un cambio de empresa invalida la autoría', async () => {
    const llaveNueva = await generarFirmaRelevo();
    const firmaPublica = await publicarClave(llaveNueva.publicKey);
    const cifradoPublico = await publicarClave((await generarCifradoRelevo()).publicKey);
    const { servidorId } = await sesion('mantenedor');
    const prueba = await firmar('inscripcion', mensajeInscripcion(servidorId, 'mantenedor', dispositivoId, firmaPublica, cifradoPublico), llaveNueva.privateKey);
    const respuesta = await app.request('/v2/relevo/dispositivos', {
      method: 'POST', headers: await cabeceras('mantenedor'), body: JSON.stringify({ dispositivoId, firmaPublica, cifradoPublico, prueba }),
    });
    expect(respuesta.status).toBe(409);
    const trabajo = await planificar();
    db.prepare('UPDATE actores_v2 SET empresa_clave = ? WHERE id = ?').run('nueva empresa ficticia', 'mantenedor');
    const recibo = await relevar(await sobreDe(registrosEnCola(trabajo)));
    expect([recibo.status, (await recibo.json()).error.codigo]).toEqual([403, 'AUTOR_FUERA_DE_ALCANCE']);
    expect(contar('SELECT COUNT(*) AS total FROM eventos_v2 WHERE intervencion_id = ?', trabajo)).toBe(1);
  });

  test('el presupuesto compartido de eventos frena todo el lote y permite reintentar', async () => {
    const trabajo = await planificar();
    const sobre = await sobreDe(registrosEnCola(trabajo));
    const firmaReceptor = await firmar('confirmacion', sobre.hashes.sobre, receptor.privateKey);
    let restante = 1;
    const cargados: string[] = [];
    const eventos = (actorId: string) => {
      cargados.push(actorId);
      return restante-- > 0 ? null : { segundos: 2 };
    };
    const limitada = new Hono<{ Variables: { db: Database.Database; limitesEscritura: { eventos: typeof eventos } } }>()
      .use('*', (c, next) => {
        c.set('db', db);
        c.set('limitesEscritura', { eventos });
        return next();
      })
      .route('/', relevo);
    const headers = await cabeceras('supervisor');
    const confirmar = () => limitada.request('/v2/relevo', {
      method: 'POST', headers, body: JSON.stringify({ sobre, dispositivoReceptor, firmaReceptor }),
    });
    const respuesta = await confirmar();
    expect([respuesta.status, respuesta.headers.get('Retry-After')]).toEqual([429, '2']);
    expect(contar('SELECT COUNT(*) AS total FROM eventos_v2 WHERE intervencion_id = ?', trabajo)).toBe(1);
    restante = 4;
    cargados.length = 0;
    expect((await confirmar()).status).toBe(200);
    expect(cargados).toEqual(['mantenedor', 'mantenedor', 'mantenedor', 'supervisor']);
    expect((await confirmar()).status).toBe(200);
    expect(restante).toBe(0);
  });

  test('aplica los registros por el registro común, anota quién recibió y no duplica al volver la red', async () => {
    const intervencionId = await planificar();
    const eventos = registrosEnCola(intervencionId);
    const sobre = await sobreDe(eventos);

    const respuesta = await relevar(sobre);
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get('Cache-Control')).toBe('no-store');
    const cuerpo = await respuesta.json();
    expect(cuerpo).toMatchObject({ recibidoPor: 'supervisor', sobre: sobre.hashes.sobre });
    expect(cuerpo.resultados.map(({ id, estado }: { id: string; estado: string }) => [id, estado]))
      .toEqual(eventos.map(({ id }) => [id, 'aplicado']));
    // Los eventos quedan a nombre del mantenedor y su dispositivo, como si hubieran llegado por la vía normal.
    const filas = db.prepare(`SELECT id, actor_id AS actor, dispositivo_id AS dispositivo FROM eventos_v2
      WHERE intervencion_id = ? ORDER BY seq`).all(intervencionId) as Array<{ id: string; actor: string; dispositivo: string }>;
    expect(filas.slice(1, 4)).toEqual(eventos.map(({ id }) => ({ id, actor: 'mantenedor', dispositivo: dispositivoId })));
    // La actividad del trabajo dice cómo llegó y quién lo recibió.
    expect(filas).toHaveLength(5);
    expect(cuerpo.notas).toEqual([{ intervencionId, eventoId: filas[4]!.id }]);
    expect(cuerpo.sinNota).toEqual([]);
    const nota = db.prepare('SELECT actor_id AS actor, tipo, datos_json AS datos FROM eventos_v2 WHERE id = ?').get(filas[4]!.id) as
      { actor: string; tipo: string; datos: string };
    expect(nota).toMatchObject({ actor: 'supervisor', tipo: 'comentario-agregado' });
    expect(JSON.parse(nota.datos).texto).toBe(
      `Llegó por relevo QR: 3 registros de mantenedor (dispositivo ${dispositivoId.slice(0, 8)}), recibido por supervisor.`,
    );
    // La auditoría liga los registros y la nota a la misma petición del relevo.
    expect(contar('SELECT COUNT(DISTINCT peticion_id) AS total FROM auditoria_v2 WHERE objetivo = ? AND accion <> ?',
      intervencionId, 'intervencion-planificada')).toBe(1);

    // Vuelve la red: el teléfono envía el mismo registro por la vía normal y el servidor responde «duplicado».
    const normal = await app.request('/v2/eventos', {
      method: 'POST', headers: await cabeceras('mantenedor'), body: JSON.stringify(eventos[1]),
    });
    expect(normal.status).toBe(200);
    expect(AckV2Schema.parse(await normal.json())).toMatchObject({ duplicado: true, evento: { id: eventos[1]!.id, actor: { id: 'mantenedor' } } });

    // Leer el mismo sobre dos veces tampoco duplica, ni la nota.
    const otraVez = await (await relevar(sobre)).json();
    expect(otraVez.resultados.map(({ estado }: { estado: string }) => estado)).toEqual(['duplicado', 'duplicado', 'duplicado']);
    expect(otraVez.notas).toEqual([]);
    expect(contar('SELECT COUNT(*) AS total FROM eventos_v2 WHERE intervencion_id = ?', intervencionId)).toBe(5);
  });

  test('aplica la guarda por empresa del actor original: otra empresa queda rechazada sin escribir', async () => {
    const ajena = await planificar('Otra Empresa Ficticia');
    const respuesta = await relevar(await sobreDe(registrosEnCola(ajena)));
    expect(respuesta.status).toBe(200);
    const { resultados, notas } = await respuesta.json();
    expect(resultados.map(({ estado, codigo }: { estado: string; codigo: string }) => [estado, codigo]))
      .toEqual([['rechazado', 'NO_ENCONTRADO'], ['rechazado', 'NO_ENCONTRADO'], ['rechazado', 'NO_ENCONTRADO']]);
    expect(notas).toEqual([]);
    expect(contar('SELECT COUNT(*) AS total FROM eventos_v2 WHERE intervencion_id = ?', ajena)).toBe(1);
  });

  test('sigue el orden del sobre y rechaza solo lo que el registro común rechaza', async () => {
    const intervencionId = await planificar();
    const [inicio, hallazgo] = registrosEnCola(intervencionId);
    const desfasado = { ...hallazgo!, id: randomUUID(), versionBase: 7 };
    const { resultados } = await (await relevar(await sobreDe([inicio, desfasado]))).json();
    expect(resultados.map(({ estado, codigo }: { estado: string; codigo?: string }) => [estado, codigo ?? null]))
      .toEqual([['aplicado', null], ['rechazado', 'VERSION_DESACTUALIZADA']]);
  });

  test('rechaza el sobre entero con hash roto, fuera de alcance, actor desconocido o permisos de otra revisión', async () => {
    const intervencionId = await planificar();
    const sobre = await sobreDe(registrosEnCola(intervencionId));
    const roto = structuredClone(sobre);
    (roto.eventos[1] as { datos: { descripcion: string } }).datos.descripcion = 'Alterado en el camino';
    const casos: Array<[unknown, number, string]> = [
      [roto, 422, 'HASH_ROTO'],
      [await sobreDe(registrosEnCola(intervencionId), { servidorId: randomUUID() }), 422, 'FUERA_DE_ALCANCE'],
      [await sobreDe(registrosEnCola(intervencionId), { actorId: 'actor-inventado' }), 403, 'AUTOR_NO_INSCRITO'],
      [await sobreDe(registrosEnCola(intervencionId), { revisionPermisos: 'revision-vieja' }), 409, 'CONTEXTO_CAMBIO'],
      [{ ...sobre, v: 1 }, 422, 'FORMATO'],
      // La firma no cambia la segregación de funciones.
      [await sobreDe([{ ...registrosEnCola(intervencionId)[0]!, tipo: 'aprobacion-registrada', datos: {} }]), 422, 'TIPO_NO_ADMITIDO'],
      [await sobreDe([registrosEnCola(intervencionId)[2]], { actorId: 'supervisor-revisor' }, revisor.privateKey), 403, 'ACCION_NO_PERMITIDA'],
    ];
    for (const [cuerpo, status, codigo] of casos) {
      const respuesta = await relevar(cuerpo);
      expect([respuesta.status, (await respuesta.json()).error.codigo]).toEqual([status, codigo]);
    }
    // Un JSON con anidamiento extremo dentro del límite de tamaño responde 422, no 500.
    const profundo = JSON.stringify({ sobre: { ...sobre, eventos: ['__EVENTO__'] }, dispositivoReceptor })
      .replace('"__EVENTO__"', '['.repeat(20_000) + ']'.repeat(20_000));
    const patologico = await app.request('/v2/relevo', { method: 'POST', headers: await cabeceras('supervisor'), body: profundo });
    expect([patologico.status, (await patologico.json()).error.codigo]).toEqual([422, 'FORMATO']);
    expect(contar('SELECT COUNT(*) AS total FROM eventos_v2 WHERE intervencion_id = ?', intervencionId)).toBe(1);
  });

  test('solo recibe un supervisor con sesión, desde el mismo origen', async () => {
    const sobre = await sobreDe(registrosEnCola(await planificar()));
    const mantenedor = await relevar(sobre, 'mantenedor');
    expect([mantenedor.status, (await mantenedor.json()).error.codigo]).toEqual([403, 'ACCION_NO_PERMITIDA']);
    const sinSesion = await app.request('/v2/relevo', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sobre, dispositivoReceptor }),
    });
    expect(sinSesion.status).toBe(401);
    const ajeno = await relevar(sobre, 'supervisor', { Origin: 'https://sitio-ajeno.invalid' });
    expect(ajeno.status).toBe(403);
  });

  test('límites: tamaño del cuerpo, número de eventos y tasa por receptor', async () => {
    const headers = await cabeceras('supervisor');
    const grande = await app.request('/v2/relevo', {
      method: 'POST', headers, body: JSON.stringify({ sobre: { relleno: 'x'.repeat(70 * 1024) }, dispositivoReceptor }),
    });
    expect([grande.status, (await grande.json()).error.codigo]).toEqual([413, 'LIMITE_EXCEDIDO']);

    const intervencionId = await planificar();
    const muchos = Array.from({ length: LIMITES_RELEVO.eventos + 1 }, (_, i) => ({
      id: randomUUID(), dispositivoId, versionBase: 1, capturadoEnDispositivo: '2026-12-10T23:10:00-05:00',
      tipo: 'comentario-agregado', payload: { intervencionId, texto: `Nota ${i}` },
    }));
    const excedido = await relevar(await sobreDe(muchos));
    expect([excedido.status, (await excedido.json()).error.codigo]).toEqual([422, 'FORMATO']);

    let ultima: Response | undefined;
    for (let i = 0; i < 12; i++) {
      ultima = await app.request('/v2/relevo', { method: 'POST', headers, body: '{}' });
      if (ultima.status === 429) break;
    }
    expect(ultima?.status).toBe(429);
    expect(ultima?.headers.get('Retry-After')).toMatch(/^\d+$/);
    expect((await ultima!.json()).error.codigo).toBe('TASA_EXCEDIDA');
  });
});
