import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  ActividadSchema, instanteCivil, IntervencionSchema, ItemChecklistSchema, nocheDeInstante, ZonaSchema, type Actividad, type Intervencion,
} from '@compufest/dominio';
import { claveActividad, indexarActividades } from '@compufest/dominio/importacion';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { CONFIG_INICIAL, puntuarIntervencion, type ConfigRiesgo, type NivelRiesgo } from '../../../../packages/dominio/src/riesgo/index.js';
import {
  CargaRiesgoSchema,
  ConfigRiesgoSchema,
  FechaNocheSchema,
  ReciboCargaRiesgoSchema,
  RespuestaRiesgoSchema,
  claveSistemaRiesgo,
  type CargaRiesgo,
  type EvaluacionRiesgo,
  type EvidenciaRiesgo,
} from '../../../../packages/dominio/src/riesgo/contrato.js';
import type { EntornoApi } from '../entorno.js';
import { limitarEscritura } from '../limites-escritura.js';

type RegistroRiesgo = { valor: number; fuente_json: string };
type Historico = RegistroRiesgo & { factor: 'fallas' | 'atraso' | 'vueltas' };
type PlanDeNoche = { id: string; intervencion: Intervencion; actividad?: EvaluacionRiesgo['actividad'] };
type ActorRegistro = { rol: 'supervisor' | 'operador' | 'mantenedor'; empresa_clave: string | null };

const nivelesDelPlan = { alta: 'alto', media: 'medio', baja: 'bajo' } satisfies Record<string, NivelRiesgo>;
const PlanResueltoSchema = z.object({ entrada: z.record(z.string(), z.unknown()), zona: ZonaSchema });
const ActividadesSchema = z.array(ActividadSchema);
const ChecklistSchema = z.array(ItemChecklistSchema);
const PlanV2ParaRiesgoSchema = z.object(IntervencionSchema.shape).omit({ zonasEstacion: true });

function consultarConfig(config: string | undefined): ConfigRiesgo | undefined {
  if (config === undefined) return CONFIG_INICIAL;
  if (config.length > 1024) return;
  try {
    return ConfigRiesgoSchema.safeParse(JSON.parse(config)).data;
  } catch {
    return;
  }
}

function registroV2Activo(db: Database.Database) {
  return db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'proyecciones_v2'").get() !== undefined;
}

function buscarActor(db: Database.Database, id: string) {
  return db.prepare('SELECT rol, empresa_clave FROM actores_v2 WHERE id = ?').get(id) as ActorRegistro | undefined;
}

function planesLegados(db: Database.Database, noche: string): PlanDeNoche[] {
  const filas = db.prepare(`
    SELECT id, payload
    FROM eventos
    WHERE tipo = 'intervencion-programada'
      AND json_extract(payload, '$.inicio.fecha') IN (?, date(?, '+1 day'))
  `).all(noche, noche) as { id: string; payload: string }[];
  return filas.flatMap(({ id, payload }) => {
    const plan = IntervencionSchema.safeParse(JSON.parse(payload));
    return plan.success ? [{ id, intervencion: plan.data }] : [];
  });
}

function planesDelRegistro(db: Database.Database, noche: string, actor: ActorRegistro): PlanDeNoche[] {
  const filas = db.prepare(`
    SELECT p.intervencion_id AS id,
           i.empresa_clave AS empresaClave,
           json_extract(p.estado_json, '$.planResuelto') AS plan,
           json_extract(p.estado_json, '$.checklist') AS checklist,
           p.catalogo_version AS versionCatalogo
    FROM proyecciones_v2 p
    JOIN identidades_v2 i ON i.id = p.intervencion_id
    WHERE p.estado <> 'cancelada'
      AND json_extract(p.estado_json, '$.planResuelto.entrada.inicio.fecha') IN (?, date(?, '+1 day'))
      AND (? <> 'mantenedor' OR i.empresa_clave = ?)
  `).all(noche, noche, actor.rol, actor.empresa_clave) as {
    id: string; empresaClave: string; plan: string; checklist: string | null; versionCatalogo: number;
  }[];
  const leerActividades = db.prepare("SELECT json_extract(contenido, '$.actividades') FROM catalogos_v2 WHERE version = ?").pluck();
  const actividadesPorVersion = new Map<number, Map<string, Actividad | null>>();
  return filas.flatMap(({ id, empresaClave, plan, checklist, versionCatalogo }) => {
    const resuelto = PlanResueltoSchema.safeParse(JSON.parse(plan));
    if (!resuelto.success) return [];
    const intervencion = PlanV2ParaRiesgoSchema.safeParse({ ...resuelto.data.entrada, zona: resuelto.data.zona });
    if (!intervencion.success) return [];
    const { codigoActividad } = intervencion.data;
    if (!codigoActividad) return [{ id, intervencion: intervencion.data }];

    // Lee la edición que quedó asociada a la intervención y los controles que quedaron en su ficha.
    let actividades = actividadesPorVersion.get(versionCatalogo);
    if (!actividades) {
      const json = leerActividades.get(versionCatalogo) as string | null | undefined;
      const catalogo = ActividadesSchema.safeParse(JSON.parse(json ?? '[]')).data ?? [];
      actividades = indexarActividades(catalogo).porClave;
      actividadesPorVersion.set(versionCatalogo, actividades);
    }
    const actividad = actividades.get(claveActividad(empresaClave, codigoActividad));
    const controles = ChecklistSchema.safeParse(JSON.parse(checklist ?? '[]')).data ?? [];
    return [{
      id,
      intervencion: intervencion.data,
      actividad: {
        codigo: codigoActividad,
        fuenteDocumento: actividad?.fuenteDocumento,
        fuentePagina: actividad?.fuentePagina,
        controles,
      },
    }];
  });
}

function correspondeALaNoche({ inicio }: Intervencion, noche: string): boolean {
  // C-NOCHE agrupa desde el mediodía hasta el siguiente (ADR 0014); una hora ausente queda en su fecha declarada.
  if (inicio.hora === undefined) return inicio.fecha === noche;
  return nocheDeInstante(instanteCivil(inicio.fecha, inicio.hora)) === noche;
}

function evaluarNoche(db: Database.Database, noche: string, config: ConfigRiesgo, actor?: ActorRegistro): EvaluacionRiesgo[] {
  const planes = new Map<string, PlanDeNoche>();
  if (actor?.rol !== 'mantenedor') {
    for (const plan of planesLegados(db, noche)) planes.set(plan.id, plan);
  }
  if (actor) {
    for (const plan of planesDelRegistro(db, noche, actor)) planes.set(plan.id, plan);
  }
  const buscarHistorico = db.prepare(`
    SELECT r.factor, r.valor, r.fuente_json
    FROM riesgo r
    WHERE r.zona = ? AND r.sistema = ? AND r.periodo_hasta = (
      SELECT max(periodo_hasta) FROM riesgo
      WHERE zona = r.zona AND sistema = r.sistema AND factor = r.factor AND periodo_hasta <= ?
    )
  `);
  const buscarEmergencia = db.prepare(`
    SELECT valor, fuente_json FROM riesgo_emergencia
    WHERE intervencion_id = ? AND periodo_hasta <= ?
    ORDER BY periodo_hasta DESC LIMIT 1
  `);
  const intervenciones = [...planes.values()].filter(({ intervencion }) => correspondeALaNoche(intervencion, noche));
  const evaluaciones = intervenciones.map(({ id, intervencion, actividad }) => {
    const historico = intervencion.sistema
      ? buscarHistorico.all(intervencion.zona.codigo.trim(), claveSistemaRiesgo(intervencion.sistema), noche) as Historico[]
      : [];
    const porFactor = new Map(historico.map((fila) => [fila.factor, fila]));
    const emergencia = buscarEmergencia.get(id, noche) as RegistroRiesgo | undefined;
    const riesgoPlan = intervencion.categoriaRiesgo ? nivelesDelPlan[intervencion.categoriaRiesgo] : null;
    const tocaSistemaEmergencia = emergencia ? Boolean(emergencia.valor) : null;
    const evidenciaHistorica = (factor: Historico['factor']): EvidenciaRiesgo => {
      const fila = porFactor.get(factor);
      return { factor, valor: fila?.valor ?? null, fuente: fila ? JSON.parse(fila.fuente_json) : null };
    };
    const fallas = evidenciaHistorica('fallas');
    const atraso = evidenciaHistorica('atraso');
    const vueltas = evidenciaHistorica('vueltas');
    const resultado = puntuarIntervencion({
      riesgoPlan,
      fallasRecientes: porFactor.get('fallas')?.valor,
      minutosAtraso: porFactor.get('atraso')?.valor,
      vueltasCanceladas: porFactor.get('vueltas')?.valor,
      tocaSistemaEmergencia,
    }, config);
    const fuentePlan = riesgoPlan === null ? null : {
      referencia: intervencion.fuente?.documento?.trim() || 'Intervención programada',
      pagina: intervencion.fuente?.pagina,
      desde: intervencion.inicio.fecha,
      hasta: intervencion.fin?.fecha ?? intervencion.inicio.fecha,
    };

    return {
      id,
      descripcion: intervencion.descripcion,
      orden: intervencion.numeroOrden ?? null,
      iot: intervencion.numeroIot ?? null,
      empresa: intervencion.empresa,
      zona: intervencion.zona.nombre || intervencion.zona.codigo,
      sistema: intervencion.sistema ?? null,
      fechaInicio: intervencion.inicio.fecha,
      horaInicio: intervencion.inicio.hora ?? null,
      confianza: intervencion.confianza ?? null,
      ...(actividad ? { actividad } : {}),
      ...resultado,
      factores: [
        { factor: 'plan', valor: riesgoPlan, fuente: fuentePlan },
        fallas,
        atraso,
        vueltas,
        { factor: 'emergencia', valor: tocaSistemaEmergencia, fuente: emergencia ? JSON.parse(emergencia.fuente_json) : null },
      ],
    } satisfies EvaluacionRiesgo;
  });

  return evaluaciones.sort((a, b) =>
    (b.puntaje ?? -1) - (a.puntaje ?? -1)
    || b.cobertura - a.cobertura
    || Number(a.horaInicio === null) - Number(b.horaInicio === null)
    || a.fechaInicio.localeCompare(b.fechaInicio)
    || (a.horaInicio ?? '').localeCompare(b.horaInicio ?? '')
    || a.id.localeCompare(b.id, 'es'));
}

class PeriodoYaCargado extends Error {}

function cargarEvidencia(db: Database.Database, carga: CargaRiesgo) {
  const leerHistorico = db.prepare('SELECT valor, fuente_json FROM riesgo WHERE zona = ? AND sistema = ? AND factor = ? AND periodo_hasta = ?');
  const insertarHistorico = db.prepare('INSERT INTO riesgo (zona, sistema, factor, periodo_hasta, valor, fuente_json) VALUES (?, ?, ?, ?, ?, ?)');
  const leerEmergencia = db.prepare('SELECT valor, fuente_json FROM riesgo_emergencia WHERE intervencion_id = ? AND periodo_hasta = ?');
  const insertarEmergencia = db.prepare('INSERT INTO riesgo_emergencia (intervencion_id, periodo_hasta, valor, fuente_json) VALUES (?, ?, ?, ?)');

  return db.transaction(() => {
    let incorporados = 0;
    let existentes = 0;
    const incorporar = (
      leer: Database.Statement,
      insertar: Database.Statement,
      clave: string[],
      valor: number,
      fuente: CargaRiesgo['historico'][number]['fuente'],
    ) => {
      const previa = leer.get(...clave) as RegistroRiesgo | undefined;
      const fuenteJson = JSON.stringify(fuente);
      if (!previa) {
        insertar.run(...clave, valor, fuenteJson);
        incorporados += 1;
      } else if (previa.valor === valor && previa.fuente_json === fuenteJson) {
        existentes += 1;
      } else {
        throw new PeriodoYaCargado();
      }
    };
    for (const fila of carga.historico) {
      incorporar(leerHistorico, insertarHistorico, [fila.zona, fila.sistema, fila.factor, fila.fuente.hasta], fila.valor, fila.fuente);
    }
    for (const fila of carga.emergencia) {
      incorporar(leerEmergencia, insertarEmergencia, [fila.intervencionId, fila.fuente.hasta], Number(fila.valor), fila.fuente);
    }
    return { incorporados, existentes };
  }).immediate();
}

export const riesgo = new Hono<EntornoApi>()
  .use('/riesgo/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .get('/riesgo', (c) => {
    const noche = FechaNocheSchema.safeParse(c.req.query('noche'));
    if (!noche.success) return c.json({ error: 'Indica la fecha de inicio de la noche (AAAA-MM-DD).' }, 400);

    const config = consultarConfig(c.req.query('config'));
    if (!config) return c.json({ error: 'La configuración debe indicar pesos entre 0 y 100 y topes mayores que cero.' }, 400);
    const huella = createHash('sha256').update(JSON.stringify(config)).digest('hex');
    const db = c.get('db');
    const actorId = c.req.header('X-Actor-Id');
    const usaRegistro = actorId !== undefined && registroV2Activo(db);
    const actor = usaRegistro ? buscarActor(db, actorId) : undefined;
    if (usaRegistro && !actor) return c.json({ error: 'Selecciona un actor inscrito para consultar el registro.' }, 401);

    return c.json(RespuestaRiesgoSchema.parse({
      noche: noche.data,
      config,
      versionConfig: `riesgo-v1:${huella}`,
      intervenciones: db.transaction(() => evaluarNoche(db, noche.data, config, actor))(),
    }));
  })
  .post('/riesgo/cargas', async (c, next) => {
    const db = c.get('db');
    let actorId: string | undefined;
    if (registroV2Activo(db)) {
      actorId = c.req.header('X-Actor-Id');
      const actor = buscarActor(db, actorId ?? '');
      if (!actor) return c.json({ error: 'Selecciona un actor inscrito para cargar evidencia.' }, 401);
      if (actor.rol !== 'supervisor') return c.json({ error: 'La carga de evidencia corresponde al supervisor.' }, 403);
    }
    const limitada = limitarEscritura(c, 'riesgo', actorId);
    if (limitada) return limitada;
    await next();
  }, bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) => c.json({ error: 'La carga supera 1 MiB.' }, 413),
  }), async (c) => {
    const db = c.get('db');
    const tipo = c.req.header('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase();
    if (tipo !== 'application/json') return c.json({ error: 'Envía la carga como application/json.' }, 415);

    let cuerpo: unknown;
    try {
      cuerpo = await c.req.json();
    } catch {
      return c.json({ error: 'El cuerpo debe ser JSON válido.' }, 400);
    }
    const carga = CargaRiesgoSchema.safeParse(cuerpo);
    if (!carga.success) return c.json({ error: 'La evidencia de riesgo no es válida.', detalles: carga.error.issues }, 422);

    try {
      const recibo = ReciboCargaRiesgoSchema.parse(cargarEvidencia(db, carga.data));
      return c.json(recibo, recibo.incorporados > 0 ? 201 : 200);
    } catch (error) {
      if (error instanceof PeriodoYaCargado) {
        return c.json({ error: 'Ya existe evidencia distinta para la misma clave y fin de período.' }, 409);
      }
      throw error;
    }
  });
