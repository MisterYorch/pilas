import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import {
  AckV2Schema, SesionV2Schema, type EventoPropuestoV2,
} from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/database.js';
import { flujo } from '../src/rutas/flujo.js';
import { sembrarCatalogoDePrueba, zonaSintetica } from '../test/catalogo-sincronizacion.js';

const TOTAL = 3000;
const CALENTAMIENTO = 20;
const MUESTRAS = 100;
const SSE_MUESTRAS = 100;
const noche = '2026-12-09';
const dispositivoId = randomUUID();

function percentiles(mediciones: number[]) {
  const ordenadas = mediciones.toSorted((a, b) => a - b);
  const percentil = (p: number) => Number(ordenadas[Math.ceil(p * ordenadas.length) - 1]!.toFixed(2));
  return { n: ordenadas.length, p50: percentil(0.5), p95: percentil(0.95), max: percentil(1) };
}

async function jsonOk(r: Response): Promise<unknown> {
  if (!r.ok) throw new Error(`${r.status} en ${r.url}: ${await r.text()}`);
  return r.json();
}

type Notificacion = { id: string; momento: string };

function leerFlujo(lector: ReadableStreamDefaultReader<Uint8Array>) {
  const decoder = new TextDecoder();
  let pendiente = '';
  return async () => {
    while (!pendiente.includes('\n\n')) {
      const parte = await lector.read();
      if (parte.done) throw new Error('La API cerró el flujo.');
      pendiente += decoder.decode(parte.value, { stream: true });
    }
    const fin = pendiente.indexOf('\n\n');
    const cuadro = pendiente.slice(0, fin);
    pendiente = pendiente.slice(fin + 2);
    return cuadro;
  };
}

const temporal = mkdtempSync(join(tmpdir(), 'pilas-tiempo-real-'));
const db = openDatabase(join(temporal, 'sintetico.db'));
const app = createApp(db).route('/', flujo);
sembrarCatalogoDePrueba(db);
const api = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
let lector: ReadableStreamDefaultReader<Uint8Array> | undefined;
try {
  if (!api.listening) await once(api, 'listening');
  const base = `http://127.0.0.1:${(api.address() as AddressInfo).port}/v2/`;

  async function cabeceras(actor: string) {
    const sesion = SesionV2Schema.parse(await jsonOk(await fetch(base + 'sesion', { headers: { 'X-Actor-Id': actor } })));
    return {
      'X-Actor-Id': actor, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos,
      'Content-Type': 'application/json',
    };
  }

  const supervisor = await cabeceras('supervisor');
  function post(propuesta: EventoPropuestoV2, headers: HeadersInit) {
    return fetch(base + 'eventos', { method: 'POST', headers, body: JSON.stringify(propuesta) })
      .then(jsonOk).then((json) => AckV2Schema.parse(json));
  }

  const ids = [];
  for (let i = 0; i < TOTAL; i++) {
    const intervencionId = randomUUID();
    ids.push(intervencionId);
    await post({
      tipo: 'intervencion-planificada', id: randomUUID(), intervencionId, dispositivoId, versionBase: 0,
      capturadoEnDispositivo: new Date().toISOString(),
      datos: { plan: {
        numeroOrden: `SINT-REAL-${i + 1}`, empresa: i % 3 ? 'Empresa Ficticia' : 'Empresa Sintética B',
        tipo: 'inspeccion', descripcion: `Trabajo de prueba ${i + 1}`, zona: zonaSintetica,
        inicio: { fecha: noche, hora: '23:00' },
      } },
    }, supervisor);
  }

  console.log(JSON.stringify({ intervenciones: ids.length, calentamiento: CALENTAMIENTO, journalMode: db.pragma('journal_mode', { simple: true }) }));
  const lecturasTrasEvento = new Map<string, number[]>();
  for (const ruta of [
    `trabajos?noche=${noche}&rol=supervisor`,
    `tablero?desde=${noche}&hasta=2026-12-10&rol=supervisor`,
  ]) {
    const sondeo = await fetch(base + ruta, { headers: supervisor });
    if (sondeo.status === 404) {
      await sondeo.body?.cancel();
      console.log(JSON.stringify({ ruta, disponible: false }));
      continue;
    }
    const etag = sondeo.headers.get('ETag');
    const muestra = await jsonOk(sondeo) as { grupos?: { total: number }[]; trabajos?: unknown[] };
    const total = muestra.trabajos?.length ?? muestra.grupos?.reduce((suma, grupo) => suma + grupo.total, 0);
    if (total !== TOTAL) throw new Error(`${ruta} devolvió ${total} trabajos de ${TOTAL}.`);
    const mediciones = [];
    for (let i = 0; i < CALENTAMIENTO + MUESTRAS; i++) {
      const inicio = performance.now();
      const respuesta = await fetch(base + ruta, { headers: supervisor });
      if (respuesta.status !== 200) throw new Error(`Medición ${i}: ${ruta} respondió ${respuesta.status}.`);
      await respuesta.arrayBuffer();
      if (i >= CALENTAMIENTO) mediciones.push(performance.now() - inicio);
    }
    console.log(JSON.stringify({ ruta, total, ms: percentiles(mediciones) }));
    lecturasTrasEvento.set(ruta, []);
    if (etag) {
      const condicionales = [];
      for (let i = 0; i < MUESTRAS; i++) {
        const inicio = performance.now();
        const respuesta = await fetch(base + ruta, { headers: { ...supervisor, 'If-None-Match': etag } });
        if (respuesta.status !== 304 || respuesta.body !== null) {
          throw new Error(`Se esperaba un 304 sin cuerpo para ${ruta}. Llegó ${respuesta.status}.`);
        }
        condicionales.push(performance.now() - inicio);
      }
      console.log(JSON.stringify({ ruta, status: 304, ms: percentiles(condicionales) }));
    }
  }

  const respuesta = await fetch(base + 'flujo', { headers: supervisor, signal: AbortSignal.timeout(60_000) });
  if (!respuesta.ok || !respuesta.body) throw new Error('No se pudo medir SSE.');
  lector = respuesta.body.getReader();
  const siguiente = leerFlujo(lector);
  if (!(await siguiente()).includes('event: listo')) throw new Error('SSE no devolvió el cursor inicial.');
  const registroANotificacion: number[] = [];
  const postANotificacion: number[] = [];
  for (let i = 0; i < SSE_MUESTRAS; i++) {
    const id = randomUUID();
    const inicio = performance.now();
    const ack = post({
      tipo: 'intervencion-cancelada', id, intervencionId: ids[i]!, dispositivoId, versionBase: 1,
      capturadoEnDispositivo: new Date().toISOString(), datos: { motivo: 'Prueba sintética de latencia' },
    }, supervisor);
    const medir = async () => {
      for (;;) {
        const cuadro = await siguiente();
        if (!cuadro.includes('event: message')) continue;
        const partes = cuadro.split('\n');
        const datos = JSON.parse(partes.find((linea) => linea.startsWith('data: '))!.slice(6)) as Notificacion;
        if (datos.id !== id) throw new Error('La notificación no corresponde al evento escrito.');
        registroANotificacion.push(Date.now() - Date.parse(datos.momento));
        postANotificacion.push(performance.now() - inicio);
        return;
      }
    };
    await Promise.all([ack, medir()]);
    if (i >= 20) continue;
    for (const [ruta, tiempos] of lecturasTrasEvento) {
      const inicioLectura = performance.now();
      const respuesta = await fetch(base + ruta, { headers: supervisor });
      if (respuesta.status !== 200) throw new Error(`Lectura tras evento: ${respuesta.status} en ${ruta}.`);
      await respuesta.arrayBuffer();
      tiempos.push(performance.now() - inicioLectura);
    }
  }
  for (const [ruta, tiempos] of lecturasTrasEvento) {
    console.log(JSON.stringify({ ruta, trasEvento: true, ms: percentiles(tiempos) }));
  }
  console.log(JSON.stringify({
    ruta: 'POST /v2/eventos a SSE', ms: {
      registroANotificacion: percentiles(registroANotificacion), postANotificacion: percentiles(postANotificacion),
    },
  }));
} finally {
  await lector?.cancel().catch(() => undefined);
  await new Promise<void>((resolver) => api.close(() => resolver()));
  db.close();
  rmSync(temporal, { recursive: true, force: true });
}
