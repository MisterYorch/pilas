import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, test } from 'vitest';
import { PREFIJO_NO_APLICA, aplicarCapturas, resumirAvance } from '../../../packages/dominio/src/inspeccion/index.js';
import { createApp } from '../src/app.js';
import { proyeccionDemo } from '../src/rutas/inspeccion-demo.js';

const actividadSintetica = { codigo: 'ACT-S-BOMBAS', empresa: 'Empresa Ficticia', sistema: 'Bombeo', descripcion: 'Ensayo de bomba' };

// JPEG sintético completo de 8 × 8 px (generado con Pillow): el servidor exige tablas, barrido y datos de imagen.
const JPEG_SINTETICO = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDn6KKKok//2Q==', 'base64');

// Recorrido de Inspección contra el registro común (serie 070 de C-SYNC), sin dobles.
describe('Inspección sobre el registro común', () => {
  let db: Database.Database;
  let app: ReturnType<typeof createApp>;
  let evidencias: string;

  beforeEach(() => {
    evidencias = mkdtempSync(join(tmpdir(), 'evidencias-registro-'));
    process.env.EVIDENCIAS_DIR = evidencias;
    db = new Database(':memory:');
    app = createApp(db);
    // Catálogo sintético con la checklist generada de la actividad demo (la tabla la aporta Importación).
    db.exec('CREATE TABLE IF NOT EXISTS catalogos_v2 (version INTEGER PRIMARY KEY, importacion_id TEXT, contenido TEXT NOT NULL)');
    const demo = proyeccionDemo();
    db.prepare('INSERT INTO catalogos_v2 (version, contenido) VALUES (1, ?)')
      .run(JSON.stringify({ zonas: [demo.planResuelto.zona], actividades: [actividadSintetica], checklist: demo.checklist }));
  });
  afterEach(() => {
    db.close();
    delete process.env.EVIDENCIAS_DIR;
    rmSync(evidencias, { recursive: true, force: true });
  });

  async function cabeceras(actor: string) {
    const sesion = await app.request('/v2/sesion', { headers: { 'X-Actor-Id': actor } });
    assert.equal(sesion.status, 200);
    const { servidorId, revisionPermisos } = await sesion.json() as { servidorId: string; revisionPermisos: string };
    return { 'X-Actor-Id': actor, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos };
  }

  test('una inspección con hallazgo crítico, foto, medida y No aplica queda registrada y legible', async () => {
    const supervisor = await cabeceras('supervisor');
    const mantenedor = await cabeceras('mantenedor');
    const intervencionId = randomUUID();
    const dispositivoId = randomUUID();
    let version = 0;
    const publicar = async (tipo: string, datos: Record<string, unknown>, headers: Record<string, string>) => {
      const respuesta = await app.request('/v2/eventos', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: randomUUID(), dispositivoId, intervencionId, versionBase: version, capturadoEnDispositivo: new Date().toISOString(), tipo, datos }),
      });
      const cuerpo = await respuesta.json() as { evento?: { version: number } };
      assert.equal(respuesta.status, 201, JSON.stringify(cuerpo));
      version = cuerpo.evento!.version;
    };

    const { entrada } = proyeccionDemo().planResuelto;
    await publicar('intervencion-planificada', { plan: { ...entrada, empresa: 'Empresa Ficticia' } }, supervisor);

    const foto = new Uint8Array(JPEG_SINTETICO);
    const sha256 = createHash('sha256').update(foto).digest('hex');
    const subida = await app.request(`/v2/intervenciones/${intervencionId}/evidencias/${sha256}`, {
      method: 'PUT', headers: { ...mantenedor, 'Content-Type': 'image/jpeg' }, body: foto,
    });
    assert.equal(subida.status, 201);

    // El registro exige el hallazgo crítico antes del «No cumple» en un punto crítico.
    await publicar('hallazgo-registrado', {
      hallazgoId: randomUUID(), clase: 'no_conformidad', severidad: 'crítica', descripcion: 'No arranca al subir el flotador', ordenChecklist: 2, evidencias: [sha256],
    }, mantenedor);
    await publicar('respuesta-checklist', { orden: 2, valor: false }, mantenedor);
    await publicar('respuesta-checklist', { orden: 1, valor: 3.1 }, mantenedor);
    await publicar('hallazgo-registrado', {
      hallazgoId: randomUUID(), clase: 'observacion', severidad: 'menor', descripcion: `${PREFIJO_NO_APLICA}motor fuera de servicio por el plan`, ordenChecklist: 3,
    }, mantenedor);

    const lectura = await app.request(`/v2/intervenciones/${intervencionId}`, { headers: mantenedor });
    assert.equal(lectura.status, 200);
    const proyeccion = await lectura.json() as { checklist: []; respuestas: { orden: number; valor: unknown }[]; hallazgos: never[]; version: number };
    assert.equal(proyeccion.checklist.length, 6);
    assert.equal(proyeccion.version, version);
    const estado = aplicarCapturas(proyeccion.checklist, { respuestas: proyeccion.respuestas, hallazgos: proyeccion.hallazgos }, []);
    // El registro guarda «No aplica» como observación sin respuesta: la pantalla lo cuenta por decidir, no respondido.
    assert.equal(proyeccion.respuestas.filter(({ orden }) => orden === 3).length, 0);
    assert.equal(resumirAvance(proyeccion.checklist, estado).texto, '2 de 6 respondidos · 1 «No aplica» por decidir · 1 crítico abierto');

    const evidencia = await app.request(`/v2/intervenciones/${intervencionId}/evidencias/${sha256}`, { headers: await cabeceras('operador') });
    assert.equal(evidencia.status, 200);
    assert.equal(evidencia.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(new Uint8Array(await evidencia.arrayBuffer()), foto);

    // Copia dañada en disco: 503 hasta que una nueva subida íntegra la repara.
    writeFileSync(join(evidencias, sha256.slice(0, 2), `${sha256}.jpg`), foto.subarray(0, -1));
    const danada = await app.request(`/v2/intervenciones/${intervencionId}/evidencias/${sha256}`, { headers: mantenedor });
    assert.equal(danada.status, 503);
    assert.equal((await danada.json() as { error: { codigo: string } }).error.codigo, 'EVIDENCIA_DANADA');
    const reparacion = await app.request(`/v2/intervenciones/${intervencionId}/evidencias/${sha256}`, {
      method: 'PUT', headers: { ...mantenedor, 'Content-Type': 'image/jpeg' }, body: foto,
    });
    assert.equal(reparacion.status, 200);
    assert.equal((await app.request(`/v2/intervenciones/${intervencionId}/evidencias/${sha256}`, { headers: mantenedor })).status, 200);
    const auditoria = db.prepare(`SELECT accion, resultado, codigo FROM auditoria_v2
      WHERE accion IN ('leer-evidencia', 'subir-evidencia') ORDER BY id`).all();
    assert.deepEqual(auditoria, [
      { accion: 'subir-evidencia', resultado: 'aceptado', codigo: null },
      { accion: 'leer-evidencia', resultado: 'aceptado', codigo: null },
      { accion: 'leer-evidencia', resultado: 'fallido', codigo: 'EVIDENCIA_DANADA' },
      { accion: 'subir-evidencia', resultado: 'aceptado', codigo: null },
      { accion: 'leer-evidencia', resultado: 'aceptado', codigo: null },
    ]);

    const ruta = `/v2/intervenciones/${intervencionId}/evidencias/${sha256}`;
    db.exec("UPDATE subidas_v2 SET recibida_en = '2000-01-01T00:00:00Z'");
    app = createApp(db);
    assert.equal((await app.request(ruta, { headers: mantenedor })).status, 200);

    const prefijo = join(evidencias, sha256.slice(0, 2));
    const destino = join(prefijo, `${sha256}.jpg`);
    const copia = join(evidencias, 'copia-sintetica.jpg');
    renameSync(destino, copia);
    symlinkSync(copia, destino);
    assert.equal((await app.request(ruta, { headers: mantenedor })).status, 503);
    assert.equal((await app.request(ruta, {
      method: 'PUT', headers: { ...mantenedor, 'Content-Type': 'image/jpeg' }, body: foto,
    })).status, 200);
    assert.equal(lstatSync(destino).isFile(), true);
    assert.deepEqual(new Uint8Array(readFileSync(copia)), foto);

    unlinkSync(copia);
    renameSync(prefijo, copia);
    symlinkSync(copia, prefijo);
    assert.equal((await app.request(ruta, { headers: mantenedor })).status, 503);

    unlinkSync(prefijo);
    renameSync(copia, prefijo);
    unlinkSync(destino);
    execFileSync('mkfifo', [destino]);
    assert.equal((await app.request(ruta, { headers: mantenedor })).status, 503);
  });

  test('mantenedor y supervisor dan el mismo veredicto y el registro guarda dos respuestas con su autor', async () => {
    const supervisor = await cabeceras('supervisor');
    const mantenedor = await cabeceras('mantenedor');
    const intervencionId = randomUUID();
    let version = 0;
    const publicar = async (tipo: string, datos: Record<string, unknown>, headers: Record<string, string>) => {
      const respuesta = await app.request('/v2/eventos', {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: randomUUID(), dispositivoId: randomUUID(), intervencionId, versionBase: version, capturadoEnDispositivo: new Date().toISOString(), tipo, datos }),
      });
      assert.equal(respuesta.status, 201);
      version = (await respuesta.json() as { evento: { version: number } }).evento.version;
    };
    const { entrada } = proyeccionDemo().planResuelto;
    await publicar('intervencion-planificada', { plan: { ...entrada, empresa: 'Empresa Ficticia' } }, supervisor);
    await publicar('respuesta-checklist', { orden: 3, valor: true }, mantenedor);
    await publicar('respuesta-checklist', { orden: 3, valor: true }, supervisor);
    const proyeccion = await (await app.request(`/v2/intervenciones/${intervencionId}`, { headers: supervisor })).json() as { respuestas: { orden: number; actorId: string }[] };
    assert.deepEqual(proyeccion.respuestas.filter(({ orden }) => orden === 3).map(({ actorId }) => actorId).sort(), ['mantenedor', 'supervisor']);
  });

  // P2-1 (TMP-52): el alta en el registro sella la lista con los requisitos de seguridad de la actividad.
  test('el alta en el registro añade los requisitos de seguridad de la actividad como puntos críticos', async () => {
    const demo = proyeccionDemo();
    const propios = demo.checklist.filter(({ item }) => !item.startsWith('Requisito de seguridad: '));
    db.prepare('INSERT INTO catalogos_v2 (version, contenido) VALUES (2, ?)').run(JSON.stringify({
      zonas: [demo.planResuelto.zona], checklist: propios,
      actividades: [{ ...actividadSintetica, requisitosSeguridad: ['Delimitar zona de prueba', 'Registrar comprobación inicial'] }],
    }));
    const supervisor = await cabeceras('supervisor');
    const intervencionId = randomUUID();
    const alta = await app.request('/v2/eventos', {
      method: 'POST',
      headers: { ...supervisor, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(), dispositivoId: randomUUID(), intervencionId, versionBase: 0, capturadoEnDispositivo: new Date().toISOString(),
        tipo: 'intervencion-planificada', datos: { plan: { ...demo.planResuelto.entrada, empresa: 'Empresa Ficticia' } },
      }),
    });
    assert.equal(alta.status, 201, await alta.clone().text());
    const lectura = await (await app.request(`/v2/intervenciones/${intervencionId}`, { headers: supervisor })).json() as {
      checklist: { orden: number; item: string; critico: boolean }[];
    };
    assert.equal(lectura.checklist.length, propios.length + 2);
    assert.deepEqual(lectura.checklist.slice(-2).map(({ orden, item, critico }) => [orden, item, critico]), [
      [propios.length + 1, 'Requisito de seguridad: Delimitar zona de prueba', true],
      [propios.length + 2, 'Requisito de seguridad: Registrar comprobación inicial', true],
    ]);
  });

  test('una intervención que no está en el registro responde 404 con sesión completa', async () => {
    const mantenedor = await cabeceras('mantenedor');
    const ajena = randomUUID();
    assert.equal((await app.request(`/v2/intervenciones/${ajena}`, { headers: mantenedor })).status, 404);
    const foto = new Uint8Array(JPEG_SINTETICO);
    const sha256 = createHash('sha256').update(foto).digest('hex');
    const subida = await app.request(`/v2/intervenciones/${ajena}/evidencias/${sha256}`, {
      method: 'PUT', headers: { ...mantenedor, 'Content-Type': 'image/jpeg' }, body: foto,
    });
    assert.equal(subida.status, 404);
  });

  test('un «No cumple» crítico sin hallazgo previo lo rechaza el registro', async () => {
    const supervisor = await cabeceras('supervisor');
    const intervencionId = randomUUID();
    const base = { dispositivoId: randomUUID(), intervencionId, capturadoEnDispositivo: new Date().toISOString() };
    const post = (cuerpo: unknown) => app.request('/v2/eventos', {
      method: 'POST', headers: { ...supervisor, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
    });
    const { entrada } = proyeccionDemo().planResuelto;
    assert.equal((await post({ ...base, id: randomUUID(), versionBase: 0, tipo: 'intervencion-planificada', datos: { plan: { ...entrada, empresa: 'Empresa Ficticia' } } })).status, 201);
    const rechazo = await post({ ...base, id: randomUUID(), versionBase: 1, tipo: 'respuesta-checklist', datos: { orden: 2, valor: false } });
    assert.equal(rechazo.status, 409);
  });
});
