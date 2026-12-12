import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { etag } from 'hono/etag';
import { ConsultaTrabajosSchema } from '../../../../packages/dominio/src/sincronizacion/trabajos.js';
import type { EntornoApi } from '../entorno.js';
import { ErrorRegistro } from './error-registro-v2.js';
import { resolverSesion } from './registro-v2.js';
import { leerColaTrabajos } from './lectura-trabajos.js';

export const trabajos = new Hono<EntornoApi>()
  .use('/v2/trabajos', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    await next();
  })
  .use('/v2/trabajos', etag())
  .onError((error, c) => {
    const peticionId = randomUUID();
    if (error instanceof ErrorRegistro) {
      return c.json({ error: { codigo: error.codigo, mensaje: error.message }, peticionId }, error.status);
    }
    const codigo = (error as Error & { code?: string }).code;
    if (codigo?.startsWith('SQLITE_BUSY') || codigo?.startsWith('SQLITE_LOCKED')) {
      c.header('Retry-After', '2');
      return c.json({ error: { codigo: 'REINTENTAR', mensaje: 'El registro está ocupado. Reintenta la consulta.' }, peticionId }, 503);
    }
    console.error('Error al consultar Mi turno', { peticionId, codigo, clase: error.name });
    return c.json({ error: { codigo: 'ERROR_INTERNO', mensaje: 'No se pudo consultar el turno.' }, peticionId }, 500);
  })
  .get('/v2/trabajos', (c) => {
    const db = c.get('db');
    return db.transaction(() => {
      const sesion = resolverSesion(db, c.req.raw.headers);
      const { actor } = sesion;
      const parametros = new URL(c.req.url).searchParams;
      const consulta = ConsultaTrabajosSchema.safeParse(Object.fromEntries(parametros));
      if (!consulta.success || parametros.size !== new Set(parametros.keys()).size) {
        throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'Indica la fecha de la noche y un rol válido.');
      }
      const { noche, rol } = consulta.data;
      if (rol !== actor.rol || (rol === 'mantenedor' && !actor.empresa)) {
        throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'Consulta el turno con el rol de la sesión activa.');
      }
      const respuesta = leerColaTrabajos(db, sesion, noche);
      return c.body(respuesta.cuerpo, 200, {
        'Content-Type': 'application/json; charset=utf-8', ETag: respuesta.etag,
      });
    })();
  });
