import { randomUUID } from 'node:crypto';
import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { nocheActual, sumarDias } from '../../../../packages/dominio/src/conflictos/tiempo.js';
import { RolV2Schema } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import {
  nocheTablero, resumirActividad, type RespuestaActividad, type RespuestaUltimaCarga,
} from '../../../../packages/dominio/src/tablero/index.js';
import type { EntornoApi } from '../entorno.js';
import { ErrorRegistro } from './error-registro-v2.js';
import { leerHistorialIntervencion, resolverSesion } from './registro-v2.js';
import { leerTablero } from './tablero/cache.js';

const fecha = z.iso.date();
const Consulta = z.strictObject({ desde: fecha.optional(), hasta: fecha.optional(), rol: RolV2Schema.optional() });

const cabeceras: MiddlewareHandler<EntornoApi> = async (c, next) => {
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  await next();
};

export const tablero = new Hono<EntornoApi>()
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
    console.error('Error al consultar el tablero', { peticionId, codigo, clase: error.name });
    return c.json({ error: { codigo: 'ERROR_INTERNO', mensaje: 'No se pudo consultar el tablero.' }, peticionId }, 500);
  })
  .get('/v2/tablero', cabeceras, (c) => {
    const db = c.get('db');
    const usarCache = !db.inTransaction;
    return db.transaction(() => {
      const sesion = resolverSesion(db, c.req.raw.headers);
      const { actor } = sesion;
      const parametros = new URL(c.req.url).searchParams;
      const consulta = Consulta.safeParse(Object.fromEntries(parametros));
      if (!consulta.success || parametros.size !== new Set(parametros.keys()).size) {
        throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'Indica fechas válidas y un rol de la sesión.');
      }
      const { rol } = actor;
      if ((consulta.data.rol !== undefined && consulta.data.rol !== rol) || (rol === 'mantenedor' && !actor.empresa)) {
        throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'Consulta el tablero con el rol de la sesión activa.');
      }
      const ahora = new Date();
      const noche = c.get('demo')?.nocheDemo ?? nocheActual(ahora);
      const desde = consulta.data.desde ?? (consulta.data.hasta ? sumarDias(consulta.data.hasta, -1) : noche);
      const hasta = consulta.data.hasta ?? sumarDias(desde, 1);
      if (!fecha.safeParse(desde).success || !fecha.safeParse(hasta).success || desde >= hasta) {
        throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'La fecha hasta debe ser posterior a la fecha desde.');
      }
      const { cuerpo, etag } = leerTablero(db, sesion, desde, hasta, ahora, usarCache);
      c.header('ETag', etag);
      const conocidos = c.req.header('If-None-Match')?.split(',') ?? [];
      if (conocidos.some((valor) => valor.trim() === '*' || valor.trim().replace(/^W\//, '') === etag)) {
        return c.body(null, 304);
      }
      return c.body(cuerpo, 200, { 'Content-Type': 'application/json; charset=UTF-8' });
    })();
  })
  // TABLERO-INICIO (TMP-156): solo lectura sobre lo que Importar ya guardó; no cambia las rutas de importación.
  .get('/v2/tablero/ultima-carga', cabeceras, (c) => {
    const db = c.get('db');
    return db.transaction(() => {
      const { actor } = resolverSesion(db, c.req.raw.headers);
      if (actor.rol !== 'supervisor') {
        throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'La última carga del reporte la consulta el Supervisor.');
      }
      const parametros = new URL(c.req.url).searchParams;
      const importacion = parametros.get('importacion');
      if ([...parametros.keys()].some((clave) => clave !== 'importacion') || parametros.getAll('importacion').length > 1
        || (importacion !== null && !z.uuid().safeParse(importacion).success)) {
        throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'Indica una importación válida.');
      }
      const { hay } = db.prepare('SELECT EXISTS (SELECT 1 FROM proyecciones_v2) AS hay').get() as { hay: number };
      const carga = db.prepare(`
        SELECT i.id, i.aplicado_en AS aplicadoEn FROM importaciones_v2 i
        WHERE i.aplicado_en IS NOT NULL AND (@id IS NULL OR i.id = @id)
          AND EXISTS (SELECT 1 FROM eventos_v2 e WHERE e.importacion_id = i.id)
        ORDER BY i.aplicado_en DESC, i.rowid DESC LIMIT 1
      `).get({ id: importacion }) as { id: string; aplicadoEn: string } | undefined;
      if (!carga) return c.json({ hayTrabajos: Boolean(hay), carga: null } satisfies RespuestaUltimaCarga);
      const filas = db.prepare(`
        WITH planes AS (
          SELECT intervencion_id AS id, MAX(seq) AS secuencia, MAX(tipo = 'intervencion-planificada') AS nuevo
          FROM eventos_v2 WHERE importacion_id = ?
          GROUP BY intervencion_id
        )
        SELECT p.id, p.nuevo,
          json_extract(e.datos_json, '$.planResuelto.entrada.inicio.fecha') AS fecha,
          json_extract(e.datos_json, '$.planResuelto.entrada.inicio.hora') AS hora,
          json_extract(e.datos_json, '$.planResuelto.entrada.empresa') AS empresa
        FROM planes p JOIN eventos_v2 e ON e.seq = p.secuencia
        ORDER BY p.id
      `).all(carga.id) as Array<{ id: string; nuevo: number; fecha: string; hora: string | null; empresa: string | null }>;
      if (!filas.length) return c.json({ hayTrabajos: Boolean(hay), carga: null } satisfies RespuestaUltimaCarga);
      const noches = filas.map(({ fecha, hora }) => nocheTablero(fecha, hora ?? undefined)).sort();
      const empresas = [...new Set(filas.flatMap(({ empresa }) => (empresa ? [empresa] : [])))].sort((a, b) => a.localeCompare(b, 'es'));
      return c.json({
        hayTrabajos: Boolean(hay),
        carga: {
          id: carga.id, aplicadoEn: carga.aplicadoEn, desde: noches[0]!, hasta: sumarDias(noches.at(-1)!, 1), empresas,
          nuevos: filas.filter(({ nuevo }) => nuevo).map(({ id }) => id),
          actualizados: filas.filter(({ nuevo }) => !nuevo).map(({ id }) => id),
        },
      } satisfies RespuestaUltimaCarga);
    })();
  })
  .get('/v2/intervenciones/:id/actividad', cabeceras, (c) => {
    const db = c.get('db');
    return db.transaction(() => {
      const sesion = resolverSesion(db, c.req.raw.headers);
      const id = z.uuid().safeParse(c.req.param('id'));
      if (!id.success) throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'Indica una intervención válida.');
      const { empresa, eventos } = leerHistorialIntervencion(db, sesion, id.data);
      const fotosComentario = db.prepare<[string], { id: string; bytes: number }>(`
        SELECT DISTINCT b.sha256 AS id, b.bytes FROM eventos_v2 e
        JOIN evidencias_evento_v2 ee ON ee.evento_seq = e.seq
        JOIN blobs_v2 b ON b.sha256 = ee.sha256
        WHERE e.intervencion_id = ? AND e.tipo = 'comentario-agregado'
      `).all(id.data);
      const bytesPorFoto = new Map(fotosComentario.map((foto) => [foto.id, foto.bytes]));
      return c.json({
        id: id.data,
        eventos: eventos.map((evento) => {
          const item = resumirActividad(evento, evento.actor.rol === 'mantenedor' ? empresa : null);
          if (item.tipo !== 'comentario-agregado') return item;
          return {
            ...item,
            adjuntos: item.adjuntos.map((adjunto) => {
              const bytes = bytesPorFoto.get(adjunto.id);
              return bytes === undefined ? adjunto : { ...adjunto, bytes };
            }),
          };
        }),
      } satisfies RespuestaActividad);
    })();
  });
