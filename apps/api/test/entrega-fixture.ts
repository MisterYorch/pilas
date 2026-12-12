import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

import { createApp } from '../src/app.js';
import { leerIntervencion, resolverSesion } from '../src/rutas/sincronizacion.js';
import {
  AckV2Schema, SesionV2Schema, type AckV2, type EventoPropuestoV2, type PlanEntradaV2,
} from '../../../packages/dominio/src/sincronizacion/contrato.js';

export const fotosEntrega = {
  antes: new URL('./entrega/antes.jpg', import.meta.url),
  despues: new URL('./entrega/despues.jpg', import.meta.url),
};
const zona = { codigo: 'TR-DEMO', nombre: 'Tramo de prueba', tipo: 'interestacion', ordenLineal: 1 };
const plan: PlanEntradaV2 = {
  numeroIot: 'IOT-DEMO-07', empresa: 'Empresa Ficticia', descripcion: 'Inspección del soporte de prueba',
  tipo: 'inspeccion', via: '1', zona: zona.codigo, confianza: 'alta',
  inicio: { fecha: '2026-12-10', hora: '04:00' }, fin: { fecha: '2026-12-10', hora: '04:30' },
};
type Entrada = {
  [Tipo in EventoPropuestoV2['tipo']]: Pick<Extract<EventoPropuestoV2, { tipo: Tipo }>, 'tipo' | 'datos'>;
}[EventoPropuestoV2['tipo']];

export function entornoEntrega() {
  const db = new Database(':memory:');
  const directorio = mkdtempSync(join(tmpdir(), 'compufest-entrega-'));
  const anterior = process.env.EVIDENCIAS_DIR;
  const demoAnterior = process.env.ENTREGA_DEMO_ID;
  const id = randomUUID();
  const hallazgoId = randomUUID();
  const dispositivoId = randomUUID();
  process.env.EVIDENCIAS_DIR = directorio;
  process.env.ENTREGA_DEMO_ID = id;
  const app = createApp(db);
  db.prepare('INSERT INTO catalogos_v2 (version, contenido) VALUES (1, ?)').run(JSON.stringify({
    zonas: [zona], actividades: [{ codigo: 'ACT-DEMO', empresa: plan.empresa, sistema: 'Soportes de prueba', descripcion: plan.descripcion }],
    checklist: [{
      empresa: plan.empresa, codigoActividad: 'ACT-DEMO', orden: 4, item: 'Soporte fijo', tipoRespuesta: 'si_no', critico: true,
    }],
  }));

  // Este doble permite probar el registro antes de integrar la ruta de evidencias de C-INSPECCION.
  const dobleEvidencias = !db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'blobs_v2'").get();
  if (dobleEvidencias) {
    db.exec(`
      CREATE TABLE blobs_v2 (sha256 TEXT PRIMARY KEY, bytes INTEGER);
      CREATE TABLE subidas_v2 (intervencion_id TEXT, sha256 TEXT, actor_id TEXT, PRIMARY KEY (intervencion_id, sha256, actor_id));
      CREATE TABLE evidencias_evento_v2 (evento_seq INTEGER, sha256 TEXT, PRIMARY KEY (evento_seq, sha256));
    `);
  }

  async function fetchPrueba(req: Request): Promise<Response> {
    const ruta = new URL(req.url).pathname.match(/^\/v2\/intervenciones\/([^/]+)\/evidencias\/([a-f0-9]{64})$/);
    if (!dobleEvidencias || !ruta) return app.fetch(req);
    const [, intervencionId, sha256] = ruta;
    const archivo = join(directorio, sha256!.slice(0, 2), `${sha256}.jpg`);
    try {
      const sesion = resolverSesion(db, req.headers);
      leerIntervencion(db, sesion, intervencionId!);
      if (req.method === 'PUT' && sesion.actor.rol !== 'operador') {
        const bytes = Buffer.from(await req.arrayBuffer());
        if (createHash('sha256').update(bytes).digest('hex') !== sha256) return new Response(null, { status: 422 });
        mkdirSync(join(directorio, sha256!.slice(0, 2)), { recursive: true });
        writeFileSync(archivo, bytes);
        db.prepare('INSERT OR IGNORE INTO blobs_v2 VALUES (?, ?)').run(sha256, bytes.length);
        db.prepare('INSERT OR IGNORE INTO subidas_v2 VALUES (?, ?, ?)').run(intervencionId, sha256, sesion.actor.id);
        return Response.json({ sha256, bytes: bytes.length }, { status: 201 });
      }
      if (req.method === 'GET' && db.prepare(`
        SELECT 1 FROM evidencias_evento_v2 f JOIN eventos_v2 e ON f.evento_seq = e.seq
        WHERE e.intervencion_id = ? AND f.sha256 = ?
      `).get(intervencionId, sha256)) {
        return new Response(new Uint8Array(readFileSync(archivo)), { headers: { 'Content-Type': 'image/jpeg' } });
      }
      return new Response(null, { status: 404 });
    } catch (error) {
      return new Response(null, { status: (error as { status?: number }).status ?? 503 });
    }
  }

  const request = (ruta: string, init?: RequestInit) => fetchPrueba(new Request(`http://localhost${ruta}`, init));
  async function cabeceras(actor: string) {
    const sesion = SesionV2Schema.parse(await (await request('/v2/sesion', { headers: { 'X-Actor-Id': actor } })).json());
    return { 'X-Actor-Id': sesion.actor.id, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos };
  }

  const propuesta = (versionBase: number, entrada: Entrada, intervencionId = id): EventoPropuestoV2 => ({
    ...entrada, intervencionId, versionBase, id: randomUUID(), dispositivoId, capturadoEnDispositivo: new Date().toISOString(),
  } as EventoPropuestoV2);
  const publicar = async (actor: string, evento: EventoPropuestoV2) => request('/v2/eventos', {
    method: 'POST', headers: { ...await cabeceras(actor), 'Content-Type': 'application/json' }, body: JSON.stringify(evento),
  });
  async function confirmar(actor: string, evento: EventoPropuestoV2): Promise<AckV2['evento']> {
    const respuesta = await publicar(actor, evento);
    if (!respuesta.ok) throw new Error(`Preparación de Entrega: ${respuesta.status} ${await respuesta.text()}`);
    return AckV2Schema.parse(await respuesta.json()).evento;
  }
  async function subir(actor: string, foto: URL, intervencionId = id) {
    const bytes = readFileSync(foto);
    const hash = createHash('sha256').update(bytes).digest('hex');
    const respuesta = await request(`/v2/intervenciones/${intervencionId}/evidencias/${hash}`, {
      method: 'PUT', headers: { ...await cabeceras(actor), 'Content-Type': 'image/jpeg' }, body: new Uint8Array(bytes),
    });
    if (!respuesta.ok) throw new Error(`Evidencia sintética: ${respuesta.status} ${await respuesta.text()}`);
    return hash;
  }

  async function iniciar(conChecklist = false) {
    const alta = conChecklist ? { ...plan, codigoActividad: 'ACT-DEMO' } : plan;
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: { plan: alta } }));
    const hash = await subir('supervisor', fotosEntrega.antes);
    const hallazgo = await confirmar('supervisor', propuesta(1, {
      tipo: 'hallazgo-registrado', datos: {
        hallazgoId, clase: 'no_conformidad', severidad: 'crítica', descripcion: 'Falta el perno del soporte de prueba.',
        evidencias: [hash], ...(conChecklist && { ordenChecklist: 4 }),
      },
    }));
    return hallazgo.version;
  }

  function cerrar() {
    db.close();
    rmSync(directorio, { recursive: true, force: true });
    if (anterior === undefined) delete process.env.EVIDENCIAS_DIR;
    else process.env.EVIDENCIAS_DIR = anterior;
    if (demoAnterior === undefined) delete process.env.ENTREGA_DEMO_ID;
    else process.env.ENTREGA_DEMO_ID = demoAnterior;
  }
  return { db, id, hallazgoId, plan, fetch: fetchPrueba, request, cabeceras, propuesta, publicar, confirmar, iniciar, subir, cerrar };
}
