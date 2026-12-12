import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { crearVentana, evaluarDecisiones, type Intervencion } from '@compufest/dominio';
import { Hono } from 'hono';
import { z } from 'zod';
import { derivarAvisos, type ConflictoParaAviso, type TrabajoParaAvisos } from '../../../../packages/dominio/src/avisos/index.js';
import { inicioNocheUtc, sumarDias } from '../../../../packages/dominio/src/conflictos/tiempo.js';
import { RolV2Schema, type ProyeccionV2 } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import type { EntornoApi } from '../entorno.js';
import { ErrorRegistro } from './error-registro-v2.js';
import { resolverSesion } from './registro-v2.js';

const Consulta = z.strictObject({
  rol: RolV2Schema,
  desde: z.iso.datetime({ offset: true })
    .refine((valor) => Number.isFinite(Date.parse(valor)))
    .transform((valor) => new Date(valor).toISOString()).optional(),
});

interface FilaTrabajo {
  estadoJson: string;
  inicioCampo: string | null;
  inicioConfirmado: string | null;
  planId: string;
  planConfirmadoEn: string;
}

function leerTrabajos(db: Database.Database, empresa: string | null, noche?: string) {
  const rango = noche ? { noche, inicio: inicioNocheUtc(noche), fin: inicioNocheUtc(sumarDias(noche, 1)) } : {};
  const filas = db.prepare(`
    SELECT p.estado_json AS estadoJson, plan.id AS planId, plan.sincronizado_en AS planConfirmadoEn,
      (SELECT e.sincronizado_en FROM eventos_v2 e
       WHERE e.intervencion_id = p.intervencion_id AND e.tipo IN ('respuesta-checklist', 'hallazgo-registrado')
       AND p.estado = 'planificada' ORDER BY e.version LIMIT 1) AS inicioCampo,
      (SELECT e.sincronizado_en FROM eventos_v2 e
       WHERE e.intervencion_id = p.intervencion_id AND e.tipo = 'intervencion-iniciada'
       AND p.estado = 'en_curso' ORDER BY e.version LIMIT 1) AS inicioConfirmado
    FROM proyecciones_v2 p
    JOIN identidades_v2 i ON i.id = p.intervencion_id
    JOIN eventos_v2 plan ON plan.seq = (
      SELECT e.seq FROM eventos_v2 e WHERE e.intervencion_id = p.intervencion_id
        AND e.tipo IN ('intervencion-planificada', 'intervencion-replanificada')
      ORDER BY e.version DESC LIMIT 1)
    WHERE p.estado <> 'cancelada' ${empresa === null ? '' : 'AND i.empresa_clave = @empresa'}
      ${noche ? `AND ((p.inicio_utc >= @inicio AND p.inicio_utc < @fin) OR
        (p.inicio_utc IS NULL AND json_extract(p.estado_json, '$.planResuelto.entrada.inicio.fecha') = @noche))` : ''}
    ORDER BY p.intervencion_id`).all({ empresa, ...rango }) as FilaTrabajo[];

  return filas.map(({ estadoJson, inicioCampo, inicioConfirmado, planId, planConfirmadoEn }) => ({
    proyeccion: JSON.parse(estadoJson) as ProyeccionV2,
    inicioCampo: inicioCampo ?? undefined,
    inicioConfirmado: inicioConfirmado ?? undefined,
    planId, planConfirmadoEn,
  } satisfies TrabajoParaAvisos & { planId: string; planConfirmadoEn: string }));
}

function leerConflictos(db: Database.Database, trabajos: ReturnType<typeof leerTrabajos>): ConflictoParaAviso[] {
  const activos = trabajos.filter(({ proyeccion: { estado, planResuelto } }) =>
    estado !== 'aprobada' && planResuelto.inicioUtc !== null && planResuelto.finUtc !== null);
  const intervenciones: Intervencion[] = activos.map(({ proyeccion }) => {
    const { entrada, zona } = proyeccion.planResuelto;
    const zonas = entrada.zonasEstacion;
    return {
      ...entrada, zona, cuadrilla: entrada.cuadrilla ?? [],
      zonasEstacion: Array.isArray(zonas) ? zonas.join(', ') : zonas,
    };
  });
  const horario = db.prepare('SELECT cierre, apertura FROM noche_ventana WHERE id=1').get() as
    { cierre: string; apertura: string } | undefined;
  const ventana = crearVentana(horario?.cierre, horario?.apertura);
  return evaluarDecisiones(intervenciones, [], undefined, { ventana }).flatMap(({ conflicto, indices }) => {
    if (conflicto.decision !== 'conflicto' || indices.length !== 2) return [];
    const implicados = indices.map((indice) => activos[indice]!);
    return [{
      reglaId: conflicto.reglaId, severidad: conflicto.severidad ?? 'alerta',
      intervencionIds: implicados.map(({ proyeccion }) => proyeccion.id),
      clave: implicados.map(({ planId }) => planId).sort().join(':'),
      momento: implicados.map(({ planConfirmadoEn }) => planConfirmadoEn).sort().at(-1)!,
    }];
  });
}

function leerAvisos(db: Database.Database, headers: Headers, consulta: z.infer<typeof Consulta>, noche?: string) {
  return db.transaction(() => {
    const { actor } = resolverSesion(db, headers);
    const { rol, desde } = consulta;
    if (actor.rol !== rol) throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'El rol debe coincidir con tu sesión.');
    if (rol === 'mantenedor' && !actor.empresa) return [];
    const trabajos = leerTrabajos(db, actor.empresa ?? null, noche);
    const conflictos = rol === 'mantenedor' ? [] : leerConflictos(db, trabajos);
    return derivarAvisos(trabajos, conflictos, rol).filter(({ momento }) => !desde || momento >= desde);
  })();
}

export const avisos = new Hono<EntornoApi>()
  .use('/v2/avisos', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    await next();
  })
  .onError((error, c) => {
    const peticionId = randomUUID();
    if (error instanceof ErrorRegistro) {
      return c.json({ error: { codigo: error.codigo, mensaje: error.message }, peticionId }, error.status);
    }
    const codigo = (error as Error & { code?: string }).code;
    if (codigo?.startsWith('SQLITE_BUSY') || codigo?.startsWith('SQLITE_LOCKED')) {
      c.header('Retry-After', '2');
      return c.json({ error: { codigo: 'REINTENTAR', mensaje: 'El registro está ocupado.' }, peticionId }, 503);
    }
    console.error('Error al leer avisos v2', { peticionId, codigo, clase: error.name });
    return c.json({ error: { codigo: 'ERROR_INTERNO', mensaje: 'No se pudieron consultar los avisos.' }, peticionId }, 500);
  })
  .get('/v2/avisos', (c) => {
    const query = new URL(c.req.url).searchParams;
    const consulta = Consulta.safeParse(Object.fromEntries(query));
    if (!consulta.success || query.size !== new Set(query.keys()).size) {
      throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'Indica un rol válido y, opcionalmente, un instante ISO en desde.');
    }
    return c.json({ avisos: leerAvisos(c.get('db'), c.req.raw.headers, consulta.data, c.get('demo').nocheDemo) });
  });
