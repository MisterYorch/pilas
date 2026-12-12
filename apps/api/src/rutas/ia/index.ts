import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { CrearCredencialSchema, RevisarSugerenciaSchema } from '../../../../../packages/dominio/src/ia/contrato.js';
import type { EntornoApi } from '../../entorno.js';
import { limitarEscritura } from '../../limites-escritura.js';
import { ErrorRegistro } from '../error-registro-v2.js';
import { catalogoHerramientas, type ContextoIA } from './consultas.js';
import {
  crearCredencial, credenciales, resolverSesionIA, revocarCredencial, type SesionIA, type UsuarioDeActor,
} from './credenciales.js';
import { atenderMcp } from './mcp.js';
import { openapi } from './openapi.js';
import { revisarSugerencia, sugerencias, trabajosConSugerencias, ultimasLlamadas } from './registro.js';

type EntornoIA = EntornoApi & { Variables: EntornoApi['Variables'] & { sesionIA: SesionIA } };

function validarId(id: string) {
  if (!z.uuidv4().safeParse(id).success) throw new ErrorRegistro(400, 'DATOS_INVALIDOS', 'Indica un identificador válido.');
  return id;
}

async function leerCuerpo(request: Request) {
  if (request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new ErrorRegistro(415, 'FORMATO_NO_ADMITIDO', 'Envía la solicitud como JSON.');
  }
  try {
    return await request.json() as unknown;
  } catch {
    throw new ErrorRegistro(400, 'DATOS_INVALIDOS', 'La solicitud debe contener JSON válido.');
  }
}

function errorIA<E extends EntornoApi>(error: Error, c: Context<E>) {
  if (error instanceof ErrorRegistro) {
    if (error.status === 401 && c.req.path === '/mcp') c.header('WWW-Authenticate', 'Bearer realm="Pilas"');
    return c.json({ error: { codigo: error.codigo, mensaje: error.message } }, error.status);
  }
  console.error('Error de conexión con Pilas', { clase: error.name });
  return c.json({ error: { codigo: 'ERROR_INTERNO', mensaje: 'Pilas no pudo completar la solicitud.' } }, 500);
}

/** Sin cuentas ni `PILAS_IA_ENSAYO=1`, la instalación no expone MCP ni gestiona claves. */
export function iaNoDisponible() {
  const responder = (c: Context<EntornoApi>) => c.json({ error: {
    codigo: 'IA_NO_DISPONIBLE', mensaje: 'Conectar su IA no está disponible en esta instalación.',
  } }, 404);
  return new Hono<EntornoApi>().all('/mcp', responder).all('/v2/ia', responder).all('/v2/ia/*', responder);
}

export function transporteIA(consultar: ContextoIA['consultar'], usuarioDe: UsuarioDeActor) {
  return new Hono<EntornoApi>()
    .onError(errorIA)
    .all('/mcp', (c) => atenderMcp(c, consultar, usuarioDe))
    .get('/v2/ia/openapi.json', (c) => c.json(openapi));
}

export function conexionIA(consultar: ContextoIA['consultar'], usuarioDe: UsuarioDeActor) {
  return new Hono<EntornoIA>()
    .onError(errorIA)
    .use('/v2/ia/*', async (c, next) => {
      if (c.req.header('Authorization') !== undefined) {
        throw new ErrorRegistro(403, 'SESION_HUMANA_REQUERIDA', 'Abre Conectar su IA en la sesión de Pilas para gestionar claves o sugerencias.');
      }
      const origen = c.req.header('Origin');
      const host = new URL(c.req.url).host;
      if (c.req.header('Sec-Fetch-Site') === 'cross-site'
        || (origen && origen !== `https://${host}` && origen !== `http://${host}`)) {
        throw new ErrorRegistro(403, 'ORIGEN_NO_PERMITIDO', 'Abre esta pantalla desde Pilas.');
      }
      c.set('sesionIA', resolverSesionIA(c.get('db'), c.req.raw.headers, usuarioDe));
      await next();
    }, bodyLimit({
      maxSize: 2048,
      onError: () => { throw new ErrorRegistro(413, 'LIMITE_EXCEDIDO', 'La solicitud es demasiado larga.'); },
    }))
    .get('/v2/ia', (c) => {
      const db = c.get('db');
      const sesion = c.get('sesionIA');
      return c.json({
        credenciales: credenciales(db, sesion), herramientas: catalogoHerramientas,
        llamadas: ultimasLlamadas(db, sesion), sugerencias: sugerencias(db, sesion),
      });
    })
    .get('/v2/ia/trabajos-con-sugerencias', (c) =>
      c.json({ trabajos: trabajosConSugerencias(c.get('db'), c.get('sesionIA')) }))
    .post('/v2/ia/credenciales', async (c) => {
      const db = c.get('db');
      const body = CrearCredencialSchema.safeParse(await leerCuerpo(c.req.raw));
      if (!body.success) throw new ErrorRegistro(400, 'DATOS_INVALIDOS', 'Escribe un nombre de 1 a 60 caracteres para esta clave.');
      const sesion = resolverSesionIA(db, c.req.raw.headers, usuarioDe);
      const limitada = limitarEscritura(c, 'ia', sesion.actor.id);
      if (limitada) return limitada;
      return c.json(crearCredencial(db, sesion, body.data.nombre, body.data.permitePropuestas), 201);
    })
    .delete('/v2/ia/credenciales/:id', (c) => {
      revocarCredencial(c.get('db'), c.get('sesionIA'), validarId(c.req.param('id')));
      return c.body(null, 204);
    })
    .post('/v2/ia/sugerencias/:id/revision', async (c) => {
      const db = c.get('db');
      const body = RevisarSugerenciaSchema.safeParse(await leerCuerpo(c.req.raw));
      if (!body.success) throw new ErrorRegistro(400, 'DATOS_INVALIDOS', 'Elige Aceptar o Descartar.');
      const sesion = resolverSesionIA(db, c.req.raw.headers, usuarioDe);
      const ctx = { db, sesion, demo: c.get('demo'), consultar };
      return c.json(await revisarSugerencia(ctx, validarId(c.req.param('id')), body.data.decision));
    });
}
