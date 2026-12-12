import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { Hono } from 'hono';
import { z } from 'zod';
import { CursorV2Schema } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import { sesionHttp } from './sesion.js';
import type { EntornoApi } from '../entorno.js';
import { ErrorRegistro } from './error-registro-v2.js';
import { resolverContextoSesion } from './registro-v2.js';

const LATIDO_MS = 15_000;
const MAX_CONEXIONES = 32;
const TECHO_CONEXIONES = 500;
const MAX_POR_ACTOR = 6;
const TAMANO_LOTE = 64;
const VENTANA_AVISO_MS = 50;
const MAX_LOTES_COMPARTIDOS = 32;
const encoder = new TextEncoder();
const Consulta = z.strictObject({
  actorId: z.string().min(1).max(128).optional(),
  servidorId: z.uuidv4().optional(),
  revisionPermisos: z.string().min(1).max(128).optional(),
  despues: CursorV2Schema.optional(),
});

type Aviso = { id: string; tipo: string; intervencionId: string; version: number; momento: string };
type Conexion = { actorId: string; despertar?: () => void };
type Lote = { cursor: string; bytes?: Uint8Array };

function preparar(db: Database.Database) {
  const conexiones = new Set<Conexion>();
  const configurado = process.env.SSE_MAX_CONEXIONES ?? '';
  const limite = /^[1-9]\d{0,2}$/.test(configurado) && Number(configurado) <= TECHO_CONEXIONES
    ? Number(configurado) : MAX_CONEXIONES;
  const maximo = db.prepare<[], { seq: string }>('SELECT CAST(COALESCE(MAX(seq), 0) AS TEXT) AS seq FROM eventos_v2');
  // En SQLite, CROSS JOIN mantiene primero el rango de seq. Empezar por empresa
  // obliga a recorrer sus intervenciones y ordenar el resultado antes del LIMIT.
  const consulta = (soloEmpresa: boolean) => db.prepare<{
    despues: bigint; hasta: bigint; empresa: string | null; limite: number;
  }, Aviso & { seq: string }>(`
    SELECT CAST(e.seq AS TEXT) AS seq, e.id, e.tipo, e.intervencion_id AS intervencionId,
      e.version, e.sincronizado_en AS momento
    FROM eventos_v2 e ${soloEmpresa ? 'CROSS JOIN identidades_v2 i ON i.id=e.intervencion_id' : ''}
    WHERE e.seq > @despues AND e.seq <= @hasta ${soloEmpresa ? 'AND i.empresa_clave = @empresa' : ''}
    ORDER BY e.seq LIMIT @limite
  `);
  const general = consulta(false);
  const porEmpresa = consulta(true);
  const lotes = new Map<string, Lote>();
  return {
    conexiones, limite, maximo, avisoPendiente: false,
    leerLote(empresa: string | undefined, despues: string, hasta: string): Lote {
      const clave = JSON.stringify([empresa ?? null, despues, hasta]);
      const existente = lotes.get(clave);
      if (existente) return existente;
      const filas = (empresa === undefined ? general : porEmpresa).all({
        despues: BigInt(despues), hasta: BigInt(hasta), empresa: empresa ?? null, limite: TAMANO_LOTE,
      });
      const lote = {
        cursor: filas.length === TAMANO_LOTE ? filas.at(-1)!.seq : hasta,
        bytes: filas.length ? encoder.encode(filas.map(({ seq, ...evento }) => cuadro('message', evento, seq)).join('')) : undefined,
      };
      if (lotes.size < MAX_LOTES_COMPARTIDOS) {
        // Comparte solo el trabajo del turno actual. Cada cliente conserva su cursor y revalida sus permisos.
        if (lotes.size === 0) setImmediate(() => lotes.clear()).unref();
        lotes.set(clave, lote);
      }
      return lote;
    },
  };
}

const flujos = new WeakMap<Database.Database, ReturnType<typeof preparar>>();

export function avisarCambioConfirmado(db: Database.Database): void {
  const estado = flujos.get(db);
  if (!estado?.conexiones.size || estado.avisoPendiente) return;
  estado.avisoPendiente = true;
  setTimeout(() => {
    estado.avisoPendiente = false;
    for (const conexion of estado.conexiones) conexion.despertar?.();
  }, VENTANA_AVISO_MS).unref();
}

function cuadro(evento: string, datos: Aviso | Record<string, never>, cursor?: string): string {
  return `${cursor === undefined ? '' : `id: ${cursor}\n`}event: ${evento}\ndata: ${JSON.stringify(datos)}\n\n`;
}

function rechazarOrigen(req: Request) {
  const sitio = req.headers.get('Sec-Fetch-Site');
  const origen = req.headers.get('Origin');
  const host = req.headers.get('Host') ?? new URL(req.url).host;
  if ((sitio && sitio !== 'same-origin' && sitio !== 'none')
    || (origen !== null && origen !== `http://${host}` && origen !== `https://${host}`)) {
    throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'El flujo requiere el mismo origen.');
  }
}

export const flujo = new Hono<EntornoApi>().get('/v2/flujo', (c) => {
  c.header('Cache-Control', 'no-store, no-transform');
  c.header('X-Content-Type-Options', 'nosniff');
  try {
    const req = c.req.raw;
    rechazarOrigen(req);
    const parametros = new URL(req.url).searchParams;
    const consulta = Consulta.safeParse(Object.fromEntries(parametros));
    const ultimo = CursorV2Schema.optional().safeParse(req.headers.get('Last-Event-ID') ?? undefined);
    if (!consulta.success || !ultimo.success || parametros.size !== new Set(parametros.keys()).size) {
      throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'Revisa la sesión y el cursor del flujo.');
    }
    // EventSource presenta el alcance en la URL. La identidad autenticada llega por cookie.
    const autenticada = sesionHttp(c);
    const headers = new Headers(req.headers);
    const { actorId, servidorId, revisionPermisos, despues } = consulta.data;
    if (actorId !== undefined || servidorId !== undefined || revisionPermisos !== undefined) {
      if (autenticada && actorId !== undefined && actorId !== autenticada.cuenta.actorId) {
        throw new ErrorRegistro(409, 'CONTEXTO_CAMBIO', 'La cuenta cambió. Vuelve a abrir el flujo.');
      }
      headers.set('X-Actor-Id', autenticada?.cuenta.actorId ?? actorId ?? '');
      headers.set('X-Servidor-Id', servidorId ?? '');
      headers.set('X-Revision-Permisos', revisionPermisos ?? '');
    }
    const db = c.get('db');
    const { actor } = resolverContextoSesion(db, headers);
    const estado = flujos.get(db) ?? preparar(db);
    flujos.set(db, estado);

    const corteInicial = estado.maximo.get()!.seq;
    let cursor = ultimo.data ?? despues ?? corteInicial;
    if (BigInt(cursor) > BigInt(corteInicial)) {
      throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'El cursor queda fuera del registro.');
    }
    const delActor = [...estado.conexiones].filter((conexion) => conexion.actorId === actor.id).length;
    if (estado.conexiones.size >= estado.limite || delActor >= MAX_POR_ACTOR) {
      c.header('Retry-After', '2');
      throw new ErrorRegistro(503, 'REINTENTAR', 'El flujo alcanzó el límite de conexiones.');
    }

    const cabecerasFlujo = {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'X-Accel-Buffering': 'no',
    };
    // Hono resuelve HEAD con la ruta GET, descartando el cuerpo resultante.
    if (req.method === 'HEAD') return c.body(null, 200, cabecerasFlujo);

    const conexion: Conexion = { actorId: actor.id };
    let cerrado = false;
    let plazoLatido = Date.now() + LATIDO_MS;
    const limpiar = () => {
      cerrado = true;
      req.signal.removeEventListener('abort', abortar);
      estado.conexiones.delete(conexion);
      conexion.despertar?.();
    };
    const abortar = () => {
      limpiar();
      destino.close();
    };
    let destino: ReadableStreamDefaultController<Uint8Array>;
    const cuerpo = new ReadableStream<Uint8Array>({
      start(controlador) {
        destino = controlador;
        if (req.signal.aborted) {
          abortar();
          return;
        }
        estado.conexiones.add(conexion);
        req.signal.addEventListener('abort', abortar, { once: true });
        controlador.enqueue(encoder.encode(cuadro('listo', {}, cursor)));
      },
      async pull(controlador) {
        try {
          while (!cerrado) {
            if (autenticada && !sesionHttp(c)) break;
            const vigente = resolverContextoSesion(db, headers).actor;
            if (vigente.empresa !== actor.empresa || vigente.rol !== actor.rol) break;
            const ahora = Date.now();
            if (ahora >= plazoLatido) {
              plazoLatido = ahora + LATIDO_MS;
              controlador.enqueue(encoder.encode(cuadro('latido', {})));
              return;
            }

            const hasta = estado.maximo.get()!.seq;
            if (hasta !== cursor) {
              const lote = estado.leerLote(actor.empresa, cursor, hasta);
              cursor = lote.cursor;
              if (lote.bytes) {
                controlador.enqueue(lote.bytes);
                return;
              }
            }

            // Cada cliente retiene como máximo un lote. El aviso solo despierta la lectura desde SQLite.
            await new Promise<void>((resolver) => {
              const despertar = () => {
                clearTimeout(temporizador);
                conexion.despertar = undefined;
                resolver();
              };
              const temporizador = setTimeout(despertar, plazoLatido - Date.now());
              conexion.despertar = despertar;
            });
          }
        } catch (error) {
          if (!(error instanceof ErrorRegistro)) console.error('Error de lectura del flujo', { clase: (error as Error).name });
        }
        if (!cerrado) abortar();
      },
      cancel: limpiar,
    }, { highWaterMark: 0 });

    return c.body(cuerpo, 200, cabecerasFlujo);
  } catch (error) {
    if (error instanceof ErrorRegistro) {
      return c.json({ error: { codigo: error.codigo, mensaje: error.message }, peticionId: randomUUID() }, error.status);
    }
    throw error;
  }
});
