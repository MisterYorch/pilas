import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  CursorV2Schema, EventoParaRegistroV2Schema,
} from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import type { EntornoApi } from '../entorno.js';
import { limitarEscritura } from '../limites-escritura.js';
import { leerCambios, leerCatalogoPlanificacion, registrar, resolverSesion } from './registro-v2.js';
import { ErrorRegistro } from './error-registro-v2.js';
import { renovarSesionHttp, respuestaSesion } from './sesion.js';
import { avisarCambioConfirmado } from './flujo.js';

export { ErrorRegistro } from './error-registro-v2.js';
export { leerCambios, leerIntervencion, registrar, resolverSesion } from './registro-v2.js';

const MAX_JSON = 64 * 1024;
const Consulta = z.strictObject({
  despues: CursorV2Schema.default('0'),
  hasta: CursorV2Schema.optional(),
  limite: z.string().regex(/^[1-9][0-9]{0,2}$/).transform(Number).pipe(z.number().max(200)).default(100),
});

async function cuerpoJson(req: Request): Promise<unknown> {
  if (Number(req.headers.get('Content-Length')) > MAX_JSON) {
    throw new ErrorRegistro(413, 'LIMITE_EXCEDIDO', 'El cuerpo excede 64 KiB.');
  }
  if (req.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
    throw new ErrorRegistro(415, 'FORMATO_NO_ADMITIDO', 'El cuerpo requiere Content-Type application/json.');
  }
  const lector = req.body?.getReader();
  if (!lector) throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'El cuerpo debe ser JSON válido.');
  const bytes = new Uint8Array(MAX_JSON);
  let longitud = 0;
  try {
    for (;;) {
      const parte = await lector.read();
      if (parte.done) break;
      if (longitud + parte.value.length > MAX_JSON) {
        void lector.cancel().catch(() => undefined);
        throw new ErrorRegistro(413, 'LIMITE_EXCEDIDO', 'El cuerpo excede 64 KiB.');
      }
      bytes.set(parte.value, longitud);
      longitud += parte.value.length;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, longitud)));
  } catch (error) {
    if (error instanceof ErrorRegistro) throw error;
    throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'El cuerpo debe ser JSON válido.');
  } finally {
    lector.releaseLock();
  }
}

export const sincronizacion = new Hono<EntornoApi>()
  .use('/v2/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    await next();
  })
  .onError((error, c) => {
    const peticionId = (error instanceof ErrorRegistro ? error.peticionId : undefined) ?? randomUUID();
    const codigo = (error as Error & { code?: string }).code;
    if (codigo?.startsWith('SQLITE_BUSY') || codigo?.startsWith('SQLITE_LOCKED')) {
      c.header('Retry-After', '2');
      return c.json({ error: { codigo: 'REINTENTAR', mensaje: 'El registro está ocupado. Reintenta en unos segundos.' }, peticionId }, 503);
    }
    if (error instanceof ErrorRegistro) {
      return c.json({ error: { codigo: error.codigo, mensaje: error.message, detalles: error.detalles }, peticionId }, error.status);
    }
    console.error('Error del registro v2', { peticionId, codigo, clase: error.name });
    return c.json({ error: { codigo: 'ERROR_INTERNO', mensaje: 'No se pudo completar la operación.' }, peticionId }, 500);
  })
  .get('/v2/sesion', (c) => c.json(respuestaSesion(c, renovarSesionHttp(c))))
  .get('/v2/catalogo-planificacion', (c) => {
    const db = c.get('db');
    const { actor } = resolverSesion(db, c.req.raw.headers);
    return c.json(leerCatalogoPlanificacion(db, actor));
  })
  .get('/v2/eventos', (c) => {
    const db = c.get('db');
    return db.transaction(() => {
      const sesion = resolverSesion(db, c.req.raw.headers);
      const query = new URL(c.req.url).searchParams;
      const consulta = Consulta.safeParse(Object.fromEntries(query));
      if (!consulta.success || query.size !== new Set(query.keys()).size) {
        throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'Revisa los parámetros del feed.');
      }
      return c.json(leerCambios(db, sesion, consulta.data));
    })();
  })
  .post('/v2/eventos', async (c) => {
    const db = c.get('db');
    const req = c.req.raw;
    const sesion = resolverSesion(db, req.headers);
    const origen = req.headers.get('Origin');
    const protocolo = origen?.startsWith('https://') ? 'https:' : 'http:';
    const host = req.headers.get('Host') ?? new URL(req.url).host;
    if (origen !== null && origen !== `${protocolo}//${host}`) {
      throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'El origen de la operación no corresponde a la aplicación.');
    }
    const limitada = limitarEscritura(c, 'eventos', sesion.actor.id);
    if (limitada) return limitada;
    const propuesta = EventoParaRegistroV2Schema.safeParse(await cuerpoJson(req));
    if (!propuesta.success) {
      throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'Revisa los datos de la captura.', {
        campos: propuesta.error.issues.map(({ path, code, message }) => ({
          ruta: path.map(String).join('.'), codigo: code, mensaje: message,
        })),
      });
    }
    const ack = registrar(db, sesion, propuesta.data);
    if (!ack.duplicado) avisarCambioConfirmado(db);
    return c.json(ack, ack.duplicado ? 200 : 201);
  });
