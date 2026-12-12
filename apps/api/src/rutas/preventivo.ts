import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { Hono } from 'hono';
import { z } from 'zod';
import { ActividadSchema } from '../../../../packages/dominio/src/contratos/index.js';
import { claveActividad, claveCatalogo } from '../../../../packages/dominio/src/importacion/catalogo-actividades.js';
import { nocheActual } from '../../../../packages/dominio/src/conflictos/tiempo.js';
import {
  ESTADOS_VALIDADOS, MAX_SEMANAS_PREVENTIVO, fechaCivilGuayaquil, proyectarPreventivo, type ActividadPlan,
  type IntervencionRealizada, type RespuestaPreventivo,
} from '../../../../packages/dominio/src/preventivo/index.js';
import type { EntornoApi } from '../entorno.js';
import { ErrorRegistro } from './error-registro-v2.js';
import { resolverSesion } from './registro-v2.js';

// TMP-153 · Lectura del catálogo, proyecciones y capturas del plan preventivo.
const SEMANAS_POR_DEFECTO = 8;
const fecha = z.iso.date();
const Consulta = z.strictObject({
  desde: fecha.optional(),
  semanas: z.string().regex(/^\d{1,2}$/).transform(Number).pipe(z.number().int().min(1).max(MAX_SEMANAS_PREVENTIVO)).optional(),
});
const ActividadLeida = ActividadSchema.pick({
  codigo: true, empresa: true, sistema: true, descripcion: true, periodicidadTexto: true, periodicidadDias: true,
  turno: true, duracionMin: true,
}).extend({ inicioPlan: fecha.optional().catch(undefined) }).strip();

function leerPlan(db: Database.Database) {
  const catalogo = db.prepare('SELECT version, contenido FROM catalogos_v2 ORDER BY version DESC LIMIT 1')
    .get() as { version: number; contenido: string } | undefined;
  const altas = new Map<string, string>();
  if (catalogo) {
    const historial = db.prepare(`
      SELECT json_extract(a.value, '$.empresa') AS empresa, json_extract(a.value, '$.codigo') AS codigo,
        i.aplicado_en AS aplicadoEn
      FROM catalogos_v2 c JOIN importaciones_v2 i ON i.id = c.importacion_id
      JOIN json_each(c.contenido, '$.actividades') a
      WHERE i.aplicado_en IS NOT NULL AND a.type = 'object'
      ORDER BY c.version
    `).all() as { empresa: string | null; codigo: string | null; aplicadoEn: string }[];
    for (const { empresa, codigo, aplicadoEn } of historial) {
      if (typeof empresa !== 'string' || typeof codigo !== 'string') continue;
      const clave = claveActividad(empresa, codigo);
      const alta = fechaCivilGuayaquil(aplicadoEn);
      if (alta && !altas.has(clave)) altas.set(clave, alta);
    }
  }
  const entradas = catalogo ? (JSON.parse(catalogo.contenido) as { actividades?: unknown[] }).actividades ?? [] : [];
  const actividades: ActividadPlan[] = entradas.flatMap((entrada) => {
    const leida = ActividadLeida.safeParse(entrada);
    if (!leida.success) return [];
    const actividad = leida.data;
    const inicioPlan = actividad.inicioPlan ?? altas.get(claveActividad(actividad.empresa, actividad.codigo));
    return [{ ...actividad, ...(inicioPlan && { inicioPlan }) }];
  });
  return { versionCatalogo: catalogo?.version ?? 0, actividades };
}

function leerValidadas(db: Database.Database): IntervencionRealizada[] {
  const marcas = ESTADOS_VALIDADOS.map(() => '?').join(',');
  const filas = db.prepare(`
    SELECT json_extract(estado_json, '$.planResuelto.entrada.codigoActividad') AS codigoActividad,
      json_extract(estado_json, '$.planResuelto.entrada.empresa') AS empresa,
      CASE WHEN inicio.seq IS NOT NULL THEN inicio.capturado_en ELSE
        (SELECT json_extract(e.value, '$.capturadoEnDispositivo') FROM json_each(p.estado_json, '$.custodia') e
          WHERE json_extract(e.value, '$.tipo') = 'entrega-registrada' ORDER BY e.key DESC LIMIT 1)
      END AS capturadoEn,
      estado,
      COALESCE(json_extract(estado_json, '$.planResuelto.entrada.numeroIot'),
        json_extract(estado_json, '$.planResuelto.entrada.numeroOrden')) AS referencia
    FROM proyecciones_v2 p
    LEFT JOIN eventos_v2 inicio ON inicio.seq = (
      SELECT e.seq FROM eventos_v2 e
      WHERE e.intervencion_id = p.intervencion_id AND e.tipo = 'intervencion-iniciada'
        AND e.seq <= p.ultimo_seq AND e.seq > (
          SELECT MAX(plan.seq) FROM eventos_v2 plan
          WHERE plan.intervencion_id = p.intervencion_id AND plan.seq <= p.ultimo_seq
            AND plan.tipo IN ('intervencion-planificada', 'intervencion-replanificada')
        )
      ORDER BY e.seq LIMIT 1
    )
    WHERE estado IN (${marcas}) AND json_extract(estado_json, '$.planResuelto.entrada.codigoActividad') IS NOT NULL
  `).all(...ESTADOS_VALIDADOS) as IntervencionRealizada[];
  // Los históricos sin captura utilizable no fijan una nueva cadencia.
  return filas.filter(({ capturadoEn }) => typeof capturadoEn === 'string' && Number.isFinite(Date.parse(capturadoEn)));
}

export const preventivo = new Hono<EntornoApi>()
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
    console.error('Error al proyectar el plan preventivo', { peticionId, codigo, clase: error.name });
    return c.json({ error: { codigo: 'ERROR_INTERNO', mensaje: 'No se pudo proyectar el plan preventivo.' }, peticionId }, 500);
  })
  .get('/v2/preventivo', (c) => {
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    const db = c.get('db');
    return db.transaction(() => {
      // Mismos permisos que el tablero: cualquier rol de la sesión; el mantenedor solo ve su empresa.
      const { actor } = resolverSesion(db, c.req.raw.headers);
      if (actor.rol === 'mantenedor' && !actor.empresa) {
        throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'El mantenedor necesita una empresa para consultar su plan.');
      }
      const parametros = new URL(c.req.url).searchParams;
      const consulta = Consulta.safeParse(Object.fromEntries(parametros));
      if (!consulta.success || parametros.size !== new Set(parametros.keys()).size) {
        throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', `Indica una fecha desde válida y de 1 a ${MAX_SEMANAS_PREVENTIVO} semanas.`);
      }
      const fechaFijada = consulta.data.desde ?? c.get('demo')?.nocheDemo;
      const ahora = new Date();
      const desde = fechaFijada ?? nocheActual(ahora);
      const diaCivilConsulta = fechaFijada ? null : fechaCivilGuayaquil(ahora.toISOString());
      const semanas = consulta.data.semanas ?? SEMANAS_POR_DEFECTO;
      const plan = leerPlan(db);
      const propia = (empresa: string) => actor.rol !== 'mantenedor' || claveCatalogo(empresa) === actor.empresa;
      const actividades = plan.actividades.filter(({ empresa }) => propia(empresa));
      const inicioPlan = actividades.flatMap((actividad) => actividad.inicioPlan ?? []).sort()[0] ?? null;
      const proyeccion = proyectarPreventivo(actividades, leerValidadas(db).filter(({ empresa }) => propia(empresa)), desde, semanas,
        diaCivilConsulta ? { diaCivilConsulta } : undefined);
      return c.json({
        ...proyeccion, versionCatalogo: plan.versionCatalogo, inicioPlan, actividades: actividades.length,
      } satisfies RespuestaPreventivo);
    })();
  });
