import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { fotosEntrega } from '../../../api/test/entrega-fixture.js';
import {
  descripcionCorreccion, prepararEscenario,
} from '../../../../fixtures/sinteticos/guion-demo/escenario.js';
import { diaSiguiente, noche } from '../../../../fixtures/sinteticos/guion-demo/libro.js';

export const periodoGuion = `desde=${noche}&hasta=${diaSiguiente}`;
export const rutaTablero = `/?vista=tablero&${periodoGuion}`;
export const rutaReglas = `/?vista=linea&${periodoGuion}&conflicto=C-1`;
export const rutaMios = `/trabajos?seccion=mios&vista=lista&noche=${noche}`;
export const rutaCumplimiento = `/cumplimiento?${periodoGuion}`;
export const rutaFicha = (id: string) => `/trabajo/${id}?seccion=noche&vista=tablero&${periodoGuion}`;
export const rutaEntrega = (id: string) => `/entrega/${id}?${periodoGuion}`;

const estados = ['conflicto', 'inspeccion', 'bloqueo', 'entrega', 'avisos', 'cadena', 'cumplimiento'] as const;
type Estado = typeof estados[number];
export type AccionGuion =
  | { tipo: 'eventos' | 'separarTrabajos' | 'responderSupervisor' }
  | { tipo: 'prepararEntrega'; hallazgoId: string };
export type GuionListo = { origen: string; id: string };

export async function servirGuion(estado: Estado = 'conflicto', puerto = 0) {
  const escenario = await prepararEscenario();
  const { entorno, id, hallazgoId, eventos, separarTrabajos, prepararHallazgo, responder } = escenario;

  async function registrar(rol: 'mantenedor' | 'operador' | 'supervisor', entrada: Parameters<typeof entorno.propuesta>[1]) {
    const ultimo = (await eventos()).at(-1)!;
    return entorno.confirmar(rol, entorno.propuesta(ultimo.version, entrada, id));
  }

  async function prepararEntrega(critico: string) {
    const foto = await entorno.subir('mantenedor', fotosEntrega.despues, id);
    const correccion = await registrar('mantenedor', {
      tipo: 'hallazgo-corregido',
      datos: { hallazgoId: critico, descripcion: descripcionCorreccion, evidencias: [foto] },
    });
    await registrar('supervisor', {
      tipo: 'hallazgo-cerrado',
      datos: { hallazgoId: critico, correccionEventoId: correccion.id, observacion: 'Corrección sintética comprobada.' },
    });
    const inicio = await registrar('mantenedor', { tipo: 'intervencion-iniciada', datos: {} });
    await responder('mantenedor', inicio.version, 40);
    return foto;
  }

  // El supervisor registra su propia lista durante la verificación independiente.
  const responderSupervisor = async () => responder('supervisor', (await eventos()).at(-1)!.version, 40);

  const rutas = {
    conflicto: rutaTablero,
    inspeccion: `/inspeccion/${id}?${periodoGuion}`,
    bloqueo: rutaEntrega(id),
    entrega: rutaEntrega(id),
    avisos: rutaMios,
    cadena: rutaEntrega(id),
    cumplimiento: rutaCumplimiento,
  };

  try {
    // Se preparan los estados con el registro de eventos real de la misma orden que importó el Excel.
    if (estado !== 'conflicto') await separarTrabajos();
    if (estado !== 'conflicto' && estado !== 'inspeccion') await prepararHallazgo();
    if (estado === 'entrega' || estado === 'avisos' || estado === 'cadena' || estado === 'cumplimiento') {
      const foto = await prepararEntrega(hallazgoId);
      if (estado !== 'entrega') await registrar('mantenedor', { tipo: 'entrega-registrada', datos: { evidencias: [foto] } });
      if (estado === 'cadena' || estado === 'cumplimiento') {
        await registrar('operador', { tipo: 'recepcion-registrada', datos: {} });
        await responderSupervisor();
        await registrar('supervisor', { tipo: 'verificacion-registrada', datos: {} });
        await registrar('supervisor', { tipo: 'aprobacion-registrada', datos: {} });
      }
    }

    const dist = new URL('../../dist/', import.meta.url);
    let versionWorker = 1;
    const pwa = new Hono()
      .get('/sw.js', async (c) => c.text(
        (await readFile(new URL('sw.js', dist), 'utf8')) + `\n// Versión de prueba ${versionWorker}\n`,
        200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-cache' },
      ))
      .all('/api/*', (c) => entorno.fetch(new Request(c.req.url.replace('/api/', '/'), c.req.raw)))
      .use('*', serveStatic({ root: fileURLToPath(dist) }))
      .get('*', serveStatic({ path: fileURLToPath(new URL('index.html', dist)) }));
    const servidor = serve({ fetch: pwa.fetch, hostname: '127.0.0.1', port: puerto });
    if (!servidor.listening) await once(servidor, 'listening');

    return {
      origen: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
      id, hallazgoId, ruta: rutas[estado], eventos, separarTrabajos, prepararEntrega, responderSupervisor,
      publicarVersion: () => { versionWorker++; },
      async cerrar() {
        const fin = new Promise<void>((resolver, rechazar) => {
          servidor.close((error) => error ? rechazar(error) : resolver());
        });
        if (servidor instanceof Server) servidor.closeAllConnections();
        try {
          await fin;
        } finally {
          entorno.cerrar();
        }
      },
    };
  } catch (error) {
    entorno.cerrar();
    throw error;
  }
}

const ejecucionDirecta = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (ejecucionDirecta && process.send) {
  // El proceso con tsx usa la misma resolución de módulos que la API de producto, también al importar ExcelJS.
  const escenario = await servirGuion();
  process.once('disconnect', () => { void escenario.cerrar(); });
  process.on('message', async (accion: AccionGuion) => {
    try {
      const resultado = accion.tipo === 'prepararEntrega'
        ? await escenario.prepararEntrega(accion.hallazgoId)
        : await escenario[accion.tipo]();
      process.send?.({ resultado });
    } catch (error) {
      process.send?.({ error: String(error) });
    }
  });
  process.send({ origen: escenario.origen, id: escenario.id } satisfies GuionListo);
} else if (ejecucionDirecta) {
  // Ensayo manual y CAPTURAS. Cada arranque importa un Excel y crea una base efímera en loopback.
  const estado = estados.find((valor) => valor === process.argv[2]);
  if (!estado) throw new Error(`Tramo requerido: ${estados.join(', ')}`);
  const escenario = await servirGuion(estado, Number(process.env.TEST_WEB_PORT ?? 14830));
  const rol = estado === 'inspeccion' || estado === 'entrega' ? 'Mantenedor'
    : estado === 'avisos' ? 'Operador' : 'Supervisor';
  console.log(JSON.stringify({
    estado, rol, datos: 'Datos inventados', id: escenario.id, hallazgoId: escenario.hallazgoId,
    abrir: escenario.origen + escenario.ruta,
    tablero: escenario.origen + rutaTablero,
    ficha: escenario.origen + rutaFicha(escenario.id),
    reglas: escenario.origen + rutaReglas,
    mios: escenario.origen + rutaMios,
  }));
  const cerrar = () => { void escenario.cerrar(); };
  process.once('SIGINT', cerrar);
  process.once('SIGTERM', cerrar);
}
