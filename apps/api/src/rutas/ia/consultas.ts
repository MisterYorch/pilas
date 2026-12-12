import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { sumarDias } from '@compufest/dominio';
import { nocheActual } from '../../../../../packages/dominio/src/conflictos/tiempo.js';
import { claveSistemaRiesgo, RespuestaRiesgoSchema } from '../../../../../packages/dominio/src/riesgo/contrato.js';
import type { InformeCumplimiento } from '../../../../../packages/dominio/src/cumplimiento/index.js';
import { EstadoIntervencionV2Schema } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import type { ConfiguracionDemo } from '../../configuracion-demo.js';
import { ErrorRegistro } from '../error-registro-v2.js';
import { RespuestaConflictosSchema } from '../noche.js';
import { leerIntervencion } from '../registro-v2.js';
import { consultarTrabajos } from '../tablero/datos.js';
import { cabecerasSesion, type SesionIA } from './credenciales.js';

export type ContextoIA = {
  db: Database.Database;
  sesion: SesionIA;
  demo: ConfiguracionDemo;
  consultar: (url: string, init: RequestInit) => Promise<Response>;
};

const texto = z.string().trim().min(1).max(160);
const desde = z.iso.date().describe('Primer día civil en Quito, AAAA-MM-DD, incluido.');
const hasta = z.iso.date().describe('Día civil de fin en Quito, AAAA-MM-DD, excluido.');
const periodo = { desde, hasta };
type Periodo = { desde: string; hasta: string };
const identificador = texto.describe('Identificador exacto devuelto por una herramienta de Pilas.');
const motivo = z.string().trim().min(1).max(1400);
const choque = z.strictObject({
  ...periodo,
  id: z.string().regex(/^choque-[a-f0-9]{32}$/),
}).describe('Copia este objeto de la respuesta de listar_choques.');

export type ChoqueIA = z.infer<typeof choque>;
export type NuevaSugerencia = {
  tipo: 'prioridad' | 'nota';
  trabajoId: string;
  otrosIds: string[];
  texto: string;
  choque?: ChoqueIA;
};

export function exigirPlanificador({ actor }: SesionIA) {
  if (actor.rol === 'mantenedor') {
    throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'Esta consulta requiere el rol Supervisor u Operador.');
  }
}

function comprobarPeriodo({ desde, hasta }: Periodo, dias = 31) {
  if (hasta <= desde || (Date.parse(hasta) - Date.parse(desde)) / 86_400_000 > dias) {
    throw new ErrorRegistro(422, 'PERIODO_INVALIDO', `Indica un período de 1 a ${dias} días. La fecha hasta queda excluida.`);
  }
}

async function leerRuta(ctx: ContextoIA, ruta: string, parametros: Periodo | { noche: string }) {
  const respuesta = await ctx.consultar(`http://pilas.interna${ruta}?${new URLSearchParams(parametros)}`, {
    headers: cabecerasSesion(ctx.sesion),
  });
  if (!respuesta.ok) {
    const problema = await respuesta.json() as { error?: string | { codigo: string; mensaje: string } };
    const detalle = problema.error;
    const error = typeof detalle === 'string' ? { mensaje: detalle } : detalle;
    const status = respuesta.status === 403 ? 403 : respuesta.status === 413 ? 413 : respuesta.status >= 500 ? 503 : 422;
    throw new ErrorRegistro(status, (error && 'codigo' in error && error.codigo) || 'CONSULTA_NO_DISPONIBLE',
      error?.mensaje ?? 'Pilas no pudo completar la consulta.');
  }
  return respuesta.json();
}

export async function consultarChoques(ctx: ContextoIA, rango: Periodo) {
  exigirPlanificador(ctx.sesion);
  comprobarPeriodo(rango);
  const resultado = RespuestaConflictosSchema.parse(await leerRuta(ctx, '/v2/conflictos', rango));
  const decisiones = resultado.decisiones.map((decision) => {
    const partes = [resultado.versionCatalogoReglas, decision.reglaId, decision.decision, [...decision.intervencionIds].sort()];
    const id = 'choque-' + createHash('sha256').update(JSON.stringify(partes)).digest('hex').slice(0, 32);
    return { ...decision, choque: { desde: rango.desde, hasta: rango.hasta, id } };
  });
  return { ...resultado, decisiones };
}

export async function validarChoque(ctx: ContextoIA, choque: ChoqueIA, trabajoId: string) {
  const { decisiones } = await consultarChoques(ctx, { desde: choque.desde, hasta: choque.hasta });
  const vigente = decisiones.find((decision) => decision.choque.id === choque.id
    && decision.decision === 'conflicto' && new Set(decision.intervencionIds).size > 1);
  if (!vigente || !vigente.intervencionIds.includes(trabajoId)) {
    throw new ErrorRegistro(422, 'CHOQUE_NO_VIGENTE', 'El trabajo debe pertenecer a un choque vigente. Consulta de nuevo listar_choques.');
  }
  return vigente.intervencionIds.filter((id) => id !== trabajoId);
}

const MAX_RESULTADOS = 100;
function limitar<T>(resultados: T[]) {
  return { total: resultados.length, parcial: resultados.length > MAX_RESULTADOS, resultados: resultados.slice(0, MAX_RESULTADOS) };
}

const nombresFactores = {
  plan: 'riesgo del plan', fallas: 'fallas recientes', atraso: 'minutos de atraso',
  vueltas: 'vueltas canceladas', emergencia: 'afectación a emergencias',
};
const valorFactor = (valor: string | number | boolean | null) =>
  typeof valor === 'boolean' ? (valor ? 'sí' : 'no') : String(valor);

async function prioridades(ctx: ContextoIA, rango: Periodo) {
  comprobarPeriodo(rango, 7);
  const noches = [];
  for (let noche = rango.desde; noche < rango.hasta; noche = sumarDias(noche, 1)) {
    const { intervenciones, versionConfig } = RespuestaRiesgoSchema.parse(await leerRuta(ctx, '/riesgo', { noche }));
    noches.push({ noche, versionConfig, ...limitar(intervenciones) });
  }
  const recomendaciones = [];
  if (ctx.sesion.actor.rol !== 'mantenedor') {
    const { decisiones } = await consultarChoques(ctx, rango);
    const evaluaciones = new Map(noches.flatMap(({ resultados }) => resultados.map((item) => [item.id, item] as const)));
    for (const { choque, intervencionIds, decision } of decisiones.slice(0, MAX_RESULTADOS)) {
      if (decision !== 'conflicto' || intervencionIds.length !== 2) continue;
      const primero = evaluaciones.get(intervencionIds[0]!);
      const segundo = evaluaciones.get(intervencionIds[1]!);
      if (primero?.puntaje == null || segundo?.puntaje == null || primero.puntaje === segundo.puntaje
        || primero.factoresUsados.join() !== segundo.factoresUsados.join()) continue;
      const [mayor, menor] = primero.puntaje > segundo.puntaje ? [primero, segundo] : [segundo, primero];
      const diferencias = mayor.factores.flatMap(({ factor, valor }) => {
        const otroValor = menor.factores.find((dato) => dato.factor === factor)?.valor;
        return mayor.factoresUsados.includes(factor) && otroValor != null && valor !== otroValor
          ? [`${nombresFactores[factor]} (${valorFactor(valor)} frente a ${valorFactor(otroValor)})`] : [];
      });
      recomendaciones.push({
        choque, trabajoPrimero: mayor.id, otroTrabajo: menor.id,
        motivo: [
          `Revisar primero el trabajo con mayor riesgo documentado (${mayor.puntaje} frente a ${menor.puntaje} sobre 100), con los mismos factores disponibles.`,
          diferencias.length > 0 ? `La comparación considera ${diferencias.join(', ')}.` : '',
        ].filter(Boolean).join(' '),
        evidencia: [mayor, menor].map(({ id, cobertura, factores, factoresUsados }) => ({
          id, cobertura, factores: factores.filter(({ factor }) => factoresUsados.includes(factor)),
        })),
      });
    }
  }
  return { noches, recomendaciones, criterio: 'Prioridad de revisión por riesgo. Si faltan datos comparables o hay empate, la decisión requiere revisión humana.' };
}

function fallas(ctx: ContextoIA, filtro: { zona?: string; sistema?: string; semanas: number }) {
  exigirPlanificador(ctx.sesion);
  const hasta = ctx.demo.nocheDemo ?? nocheActual(new Date());
  const desde = sumarDias(hasta, 1 - 7 * filtro.semanas);
  const filas = ctx.db.prepare<{
    desde: string; hasta: string; zona: string | null; sistema: string | null;
  }, { zona: string; sistema: string; fallas: number; fuente_json: string }>(`
    SELECT zona, sistema, valor AS fallas, fuente_json FROM riesgo
    WHERE factor='fallas' AND periodo_hasta BETWEEN @desde AND @hasta
      AND (@zona IS NULL OR zona=@zona) AND (@sistema IS NULL OR sistema=@sistema)
    ORDER BY periodo_hasta DESC, zona, sistema LIMIT 101
  `).all({ desde, hasta, zona: filtro.zona ?? null, sistema: filtro.sistema ? claveSistemaRiesgo(filtro.sistema) : null });
  return {
    desde, hasta, sinDatos: filas.length === 0, parcial: filas.length > MAX_RESULTADOS,
    cortes: filas.slice(0, MAX_RESULTADOS).map(({ fuente_json, ...fila }) => ({ ...fila, fuente: JSON.parse(fuente_json) as unknown })),
    criterio: 'Conteos de los períodos documentados que terminan en el rango. Los cortes pueden solaparse. La falta de filas indica falta de cobertura.',
  };
}

function herramienta<S extends z.ZodObject>(
  descripcion: string, schema: S, propuesta: boolean,
  ejecutar: (ctx: ContextoIA, args: z.output<S>) => object | Promise<object>,
) {
  const inputSchema = z.toJSONSchema(schema, { target: 'draft-7' });
  return {
    descripcion, propuesta, inputSchema,
    ejecutar(ctx: ContextoIA, argumentos: unknown) {
      const parsed = schema.safeParse(argumentos);
      if (!parsed.success) {
        const campos = [...new Set(parsed.error.issues.map(({ path }) => path[0]).filter(Boolean))].join(', ');
        throw new ErrorRegistro(422, 'PARAMETROS_INVALIDOS',
          campos ? `Revisa los parámetros: ${campos}.` : 'Los parámetros no coinciden con la herramienta. Consulta tools/list.');
      }
      return ejecutar(ctx, parsed.data);
    },
  };
}

const coinciden = (valor: string, filtro: string | undefined) =>
  filtro === undefined || claveSistemaRiesgo(valor) === claveSistemaRiesgo(filtro);

export const herramientas = {
  listar_trabajos: herramienta(
    'Lista trabajos del Tablero en un período de hasta 31 días. Filtra por empresa, nombre o código de zona, o estado. Usa el id devuelto para abrir un trabajo.',
    z.strictObject({ ...periodo, empresa: texto.optional(), zona: texto.optional(), estado: EstadoIntervencionV2Schema.optional() }), false,
    (ctx, { empresa, zona, estado, ...rango }) => {
      comprobarPeriodo(rango);
      const trabajos = consultarTrabajos(ctx.db, ctx.sesion.actor, rango.desde, rango.hasta)
        .filter((item) => coinciden(item.empresa, empresa) && (!estado || item.estado === estado));
      const filas = ctx.db.prepare<[string], { id: string; zona: string }>(`
        SELECT intervencion_id AS id, zona FROM proyecciones_v2
        WHERE intervencion_id IN (SELECT value FROM json_each(?))
      `).all(JSON.stringify(trabajos.map(({ id }) => id)));
      const zonas = new Map(filas.map(({ id, zona }) => [id, zona]));
      return limitar(trabajos.map((trabajo) => ({ ...trabajo, codigoZona: zonas.get(trabajo.id) }))
        .filter((trabajo) => coinciden(trabajo.zona, zona) || coinciden(trabajo.codigoZona ?? '', zona)));
    },
  ),
  ver_trabajo: herramienta(
    'Consulta la ficha de un trabajo visible para la persona, con su estado, plan, hallazgos y cadena de custodia.',
    z.strictObject({ id: identificador }), false, (ctx, { id }) => leerIntervencion(ctx.db, ctx.sesion, id),
  ),
  listar_choques: herramienta(
    'Consulta choques y casos por confirmar para Supervisor u Operador. Devuelve regla, explicación, trabajos y referencia que puedes usar al proponer prioridad.',
    z.strictObject(periodo), false, async (ctx, rango) => {
      const { corteSeq, versionCatalogoReglas, decisiones } = await consultarChoques(ctx, rango);
      return { corteSeq, versionCatalogoReglas, ...limitar(decisiones) };
    },
  ),
  que_revisar_primero: herramienta(
    'Consulta Qué revisar primero por noche, hasta siete días. Cita los factores, fuentes y cobertura. Con factores comparables, recomienda qué trabajo de cada choque revisar primero.',
    z.strictObject(periodo), false, prioridades,
  ),
  cumplimiento: herramienta(
    'Consulta, como Supervisor, cuántos trabajos se aprobaron de los programados. Incluye el criterio, el corte y las exclusiones, con filtro de empresa opcional.',
    z.strictObject({ ...periodo, empresa: texto.optional() }), false, async (ctx, { empresa, ...rango }) => {
      comprobarPeriodo(rango);
      const informe = await leerRuta(ctx, '/v2/indicadores', rango) as InformeCumplimiento;
      return {
        metadatos: {
          ...informe.metadatos,
          inicioIndeterminado: informe.exclusiones.filter((fila) => fila.codigo === 'INICIO_INDETERMINADO' && coinciden(fila.empresa, empresa)).length,
        },
        cumplimiento: limitar(informe.cumplimiento.filter((fila) => coinciden(fila.empresa, empresa))),
        exclusiones: limitar(informe.exclusiones.filter((fila) => coinciden(fila.empresa, empresa))),
      };
    },
  ),
  fallas_repetidas: herramienta(
    'Consulta conteos documentados de fallas por código de zona o sistema para Supervisor u Operador. Indica de 1 a 52 semanas y al menos una zona o sistema. Conserva fuentes y períodos de cada corte.',
    z.strictObject({ zona: texto.optional(), sistema: texto.optional(), semanas: z.number().int().min(1).max(52) })
      .refine(({ zona, sistema }) => !!(zona || sistema), { message: 'Indica zona o sistema.' }), false, fallas,
  ),
  proponer_prioridad: herramienta(
    'Deja para un Supervisor una sugerencia sobre qué trabajo de un choque revisar primero. Usa la referencia de listar_choques, el id de uno de sus trabajos y un motivo sustentado. Requiere permiso de propuestas.',
    z.strictObject({ choque, trabajoPrimero: identificador, motivo }), true, async (ctx, { choque, trabajoPrimero, motivo }) => ({
      sugerencia: {
        tipo: 'prioridad', choque, trabajoId: trabajoPrimero, texto: motivo,
        otrosIds: await validarChoque(ctx, choque, trabajoPrimero),
      } satisfies NuevaSugerencia,
    }),
  ),
  proponer_nota: herramienta(
    'Deja para revisión una nota en un trabajo visible. Requiere permiso de propuestas. Una persona decide si se añade al registro.',
    z.strictObject({ trabajo: identificador, texto: motivo }), true, (ctx, { trabajo, texto }) => ({
      sugerencia: { tipo: 'nota', trabajoId: trabajo, texto, otrosIds: [] } satisfies NuevaSugerencia,
    }),
  ),
};

export const catalogoHerramientas = Object.entries(herramientas).map(([nombre, { descripcion, propuesta }]) =>
  ({ nombre, descripcion, propuesta }));
