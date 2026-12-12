import type Database from 'better-sqlite3';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  catalogoReglasV1, componerNoche, crearVentana, esFecha, evaluarDecisiones,
  instanteCivil, IntervencionSchema, resolverIntervalo, SeveridadReglaSchema, sumarDias, ZonaSchema,
  type Intervencion, type IntervencionConId, type VentanaNocturna, type Zona,
} from '@compufest/dominio';
import { nocheActual } from '../../../../packages/dominio/src/conflictos/tiempo.js';
import type { ActorV2 } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import type { EntornoApi } from '../entorno.js';
import { ErrorRegistro, resolverSesion } from './sincronizacion.js';

/** Tope de intervenciones de una noche en la pantalla `/noche`. El encargo TMP-34 pide 3 000 sin congelar. */
export const LIMITE_CANDIDATAS = 5000;
/** Tope de candidatas de `GET /v2/conflictos` publicado en `docs/contratos/api-v2-propuesta.md`. */
export const LIMITE_CANDIDATAS_V2 = 1000;
const DIAS_MAXIMOS = 31;

const ConfianzaSchema = z.enum(['alta', 'media', 'baja']);
const RolSchema = z.enum(['supervisor', 'operador', 'mantenedor']);

export const DecisionConflictoSchema = z.object({
  reglaId: z.string(),
  decision: z.enum(['conflicto', 'indeterminado']),
  severidad: SeveridadReglaSchema,
  parametros: z.record(z.string(), z.json()),
  explicacion: z.string().min(1),
  intervencionIds: z.array(z.string()).min(1),
}).strict();

export const RespuestaConflictosSchema = z.object({
  corteSeq: z.string().regex(/^\d+$/),
  versionCatalogoReglas: z.number().int().positive(),
  decisiones: z.array(DecisionConflictoSchema),
}).strict();

const TrabajoSchema = z.object({
  id: z.string(), orden: z.string(), numeroOrden: z.string().optional(), numeroIot: z.string().optional(), empresa: z.string(),
  sistema: z.string().optional(), tipo: z.enum(['mantenimiento', 'inspeccion', 'prueba']), descripcion: z.string(), zona: z.string(),
  via: z.enum(['1', '2', 'ambas']).nullable(), inicio: z.string(), fin: z.string(), inicioConsta: z.boolean(), finConsta: z.boolean(),
  confianza: ConfianzaSchema.nullable(), requiereCorteTraccion: z.boolean().nullable(), requiereEnergia: z.boolean().nullable(),
  categoriaRiesgo: ConfianzaSchema.nullable(), conflictosOcultos: z.number().int().nonnegative(),
}).strict();

const ConflictoNocheSchema = z.object({
  codigo: z.string().regex(/^C-\d+$/), clave: z.string(), trabajos: z.array(z.string()).min(1), ordenes: z.array(z.string()).min(1),
  zonas: z.array(z.string()), severidad: SeveridadReglaSchema, decision: z.enum(['conflicto', 'indeterminado']),
  frase: z.string().min(1), desde: z.string(), hasta: z.string(), desdeConsta: z.boolean(), hastaConsta: z.boolean(), minutos: z.number().int().nonnegative(), confianza: ConfianzaSchema,
  pendientes: z.array(z.string()),
  reglas: z.array(z.object({
    reglaId: z.string(), tipo: z.string(), severidad: SeveridadReglaSchema, decision: z.enum(['conflicto', 'indeterminado']),
    explicacion: z.string(), explicacionCatalogo: z.string(), parametros: z.record(z.string(), z.unknown()), fuente: z.string().optional(),
    confianza: ConfianzaSchema, pendientes: z.array(z.string()),
  }).strict()).min(1),
}).strict();

export const RespuestaNocheSchema = z.object({
  fecha: z.string(), noches: z.array(z.string()),
  ventana: z.object({ cierre: z.string(), apertura: z.string() }).strict(),
  origenVentana: z.enum(['configuracion', 'consulta']),
  cierre: z.string(), apertura: z.string(), ejeDesde: z.string(), ejeHasta: z.string(),
  zonas: z.array(ZonaSchema), empresas: z.array(z.string()), trabajos: z.array(TrabajoSchema), conflictos: z.array(ConflictoNocheSchema),
  versionCatalogo: z.number().int().positive(),
  resumen: z.object({
    trabajos: z.number().int(), trabajosVisibles: z.number().int(), empresas: z.number().int(), conflictos: z.number().int(),
    bloquean: z.number().int(), porVerificar: z.number().int(), porConfirmar: z.number().int(), ocultosPorConfianza: z.number().int(),
    horaNoConsta: z.number().int(),
  }).strict(),
  corteSeq: z.string().regex(/^\d+$/),
  generadoEn: z.iso.datetime(),
  sintetico: z.boolean(),
}).strict();

export type RespuestaNoche = z.infer<typeof RespuestaNocheSchema>;

interface Fuente {
  intervenciones: IntervencionConId[];
  zonas: Zona[];
  corteSeq: string;
  sintetico: boolean;
}

function tablaExiste(db: Database.Database, nombre: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nombre));
}

const ProyeccionPlanSchema = z.object({
  planResuelto: z.object({ entrada: z.record(z.string(), z.unknown()), zona: ZonaSchema }),
});
// Misma forma de catálogo que escribe la importación y lee el registro común en catalogos_v2.contenido.
const CatalogoZonasSchema = z.looseObject({ zonas: z.array(z.unknown()), marca: z.string().optional() });

/** Zonas válidas de un catálogo; una zona con campos nulos o inválidos no tumba el resto del eje. */
function zonasDe(catalogo: z.infer<typeof CatalogoZonasSchema>): Zona[] {
  return catalogo.zonas.flatMap((dato) => {
    const limpia = dato && typeof dato === 'object' ? Object.fromEntries(Object.entries(dato).filter(([, valor]) => valor !== null)) : dato;
    const zona = ZonaSchema.safeParse(limpia);
    return zona.success ? [zona.data] : [];
  });
}
const MARCA_SINTETICA = 'Datos inventados';
const seleccionarProyecciones = 'SELECT intervencion_id AS id, estado, estado_json AS json FROM proyecciones_v2';
const fechaInicio = "json_extract(estado_json, '$.planResuelto.entrada.inicio.fecha')";
const fechaFin = "json_extract(estado_json, '$.planResuelto.entrada.fin.fecha')";

export const consultaCandidatasConflictos = `
  ${seleccionarProyecciones} WHERE rowid IN (
    SELECT rowid FROM proyecciones_v2
    WHERE (${fechaInicio} >= @anterior AND ${fechaInicio} < @hasta)
      OR (${fechaFin} >= @desde AND ${fechaInicio} < @anterior)
  ) ORDER BY rowid
`;

/**
 * Adaptador de lectura. Lee los eventos de planificación del registro v1 (`intervencion-programada`) y,
 * si el registro común v2 ya creó `proyecciones_v2`, sus intervenciones, con prioridad por empresa
 * y número. Las zonas salen de `catalogos_v2` o, si no existe, del último evento v1 `catalogo-zonas`.
 */
function leerFuente(
  db: Database.Database,
  { soloActivas = false, rango }: { soloActivas?: boolean; rango?: { desde: string; hasta: string } } = {},
): Fuente {
  const intervenciones = new Map<string, IntervencionConId>();
  const clave = ({ empresa, numeroIot, numeroOrden, numeroAviso }: Intervencion, id: string) => {
    const ejecutora = empresa.normalize('NFC').trim().toLowerCase();
    if (numeroIot || numeroOrden) return JSON.stringify([ejecutora, numeroIot ?? '', numeroOrden ?? '']);
    if (numeroAviso) return `aviso:${JSON.stringify([ejecutora, numeroAviso.normalize('NFC').trim().toLowerCase()])}`;
    return JSON.stringify(['id', id]);
  };
  let zonas: Zona[] = [];
  let corte = 0;
  let sintetico = false;

  if (tablaExiste(db, 'eventos')) {
    const filas = db.prepare(`SELECT rowid AS fila, id, tipo, payload FROM eventos
      WHERE tipo IN ('intervencion-programada', 'catalogo-zonas') ORDER BY creado_en, rowid`).all() as Array<{ fila: number; id: string; tipo: string; payload: string }>;
    for (const fila of filas) {
      corte = Math.max(corte, fila.fila);
      let datos: unknown;
      try { datos = JSON.parse(fila.payload); } catch { continue; }
      if (fila.tipo === 'catalogo-zonas') {
        const catalogo = CatalogoZonasSchema.safeParse(datos);
        if (catalogo.success) {
          zonas = zonasDe(catalogo.data);
          sintetico ||= catalogo.data.marca === MARCA_SINTETICA;
        }
        continue;
      }
      const intervencion = IntervencionSchema.safeParse(datos);
      if (intervencion.success) intervenciones.set(clave(intervencion.data, fila.id), { id: fila.id, intervencion: intervencion.data });
    }
  }

  if (tablaExiste(db, 'proyecciones_v2')) {
    // Una copia v1 debe quedar eclipsada incluso cuando la última versión v2 se movió a otra noche.
    // Mientras coexistan planes legados, se conserva la deduplicación con el conjunto completo.
    const acotar = rango && intervenciones.size === 0;
    const filas = (acotar
      ? db.prepare(consultaCandidatasConflictos).iterate({ ...rango, anterior: sumarDias(rango.desde, -1) })
      : db.prepare(`${seleccionarProyecciones} ORDER BY rowid`).iterate()) as Iterable<{ id: string; estado: string; json: string }>;
    for (const fila of filas) {
      if (!soloActivas && fila.estado === 'cancelada') continue;
      let datos: unknown;
      try { datos = JSON.parse(fila.json); } catch { continue; }
      const proyeccion = ProyeccionPlanSchema.safeParse(datos);
      if (!proyeccion.success) continue;
      // El plan v2 no es un evento v1: misma conversión que el registro común (zonasEstacion es lista en v2 y texto en v1).
      const { entrada, zona } = proyeccion.data.planResuelto;
      const zonasEstacion = Array.isArray(entrada.zonasEstacion) ? entrada.zonasEstacion.join(', ') : entrada.zonasEstacion;
      const intervencion = IntervencionSchema.safeParse({ ...entrada, zona, ...(zonasEstacion === undefined ? {} : { zonasEstacion }) });
      if (!intervencion.success) continue;
      const claveIntervencion = clave(intervencion.data, fila.id);
      if (soloActivas && (fila.estado === 'cancelada' || fila.estado === 'aprobada')) {
        // La proyección vigente tiene prioridad sobre una posible copia del plan en v1.
        intervenciones.delete(claveIntervencion);
      } else {
        intervenciones.set(claveIntervencion, { id: fila.id, intervencion: intervencion.data });
      }
    }
    if (tablaExiste(db, 'eventos_v2')) {
      const fila = db.prepare('SELECT MAX(seq) AS seq FROM eventos_v2').get() as { seq: number | null };
      corte = Math.max(corte, fila.seq ?? 0);
    }
  }

  if (tablaExiste(db, 'catalogos_v2')) {
    const fila = db.prepare('SELECT contenido FROM catalogos_v2 ORDER BY version DESC LIMIT 1').get() as { contenido: string } | undefined;
    let datos: unknown;
    try { datos = fila ? JSON.parse(fila.contenido) : undefined; } catch { datos = undefined; }
    const catalogo = CatalogoZonasSchema.safeParse(datos);
    if (catalogo.success && catalogo.data.zonas.length) zonas = zonasDe(catalogo.data);
  }
  const lista = [...intervenciones.values()];
  // Los datos sintéticos se declaran a sí mismos: la plantilla marca su fuente con «Datos inventados».
  sintetico ||= lista.some(({ intervencion }) => intervencion.fuente?.documento?.includes(MARCA_SINTETICA));
  return { intervenciones: lista, zonas, corteSeq: String(corte), sintetico };
}

function ventanaConfigurada(db: Database.Database): VentanaNocturna {
  if (!tablaExiste(db, 'noche_ventana')) return crearVentana();
  const fila = db.prepare('SELECT cierre, apertura FROM noche_ventana WHERE id = 1').get() as { cierre: string; apertura: string } | undefined;
  try {
    return fila ? crearVentana(fila.cierre, fila.apertura) : crearVentana();
  } catch {
    return crearVentana();
  }
}

type Campo = { ruta: string; codigo: string; mensaje: string };

function responderError(c: Context, estado: 400 | 401 | 403 | 413 | ErrorRegistro['status'], codigo: string, mensaje: string, detalles?: unknown) {
  c.header('Cache-Control', 'no-store');
  return c.json({ error: { codigo, mensaje, ...(detalles === undefined ? {} : { detalles }) }, peticionId: crypto.randomUUID() }, estado);
}

/** La guía y las consultas legadas conservan el selector simulado. Ambos caminos resuelven un actor inscrito. */
function resolverActorNoche(c: Context<EntornoApi>): { actor: ActorV2 } | { error: Response } {
  const headers = c.req.raw.headers;
  const autenticada = c.get('sesiones') !== undefined;
  const hayAlcance = headers.has('X-Servidor-Id') || headers.has('X-Revision-Permisos');
  const conContexto = hayAlcance || headers.has('X-Actor-Id');

  try {
    if (autenticada || conContexto) return { actor: resolverSesion(c.get('db'), headers, hayAlcance || !autenticada).actor };
    const simulado = RolSchema.safeParse(headers.get('X-Rol-Simulado') ?? 'supervisor');
    if (!simulado.success) return { error: solicitudInvalida(c, [
      { ruta: 'X-Rol-Simulado', codigo: 'valor_invalido', mensaje: 'Usa supervisor, operador o mantenedor.' },
    ]) };
    return { actor: resolverSesion(c.get('db'), new Headers({ 'X-Actor-Id': simulado.data }), false).actor };
  } catch (error) {
    if (!(error instanceof ErrorRegistro)) throw error;
    return { error: responderError(c, error.status, error.codigo, error.message) };
  }
}

/**
 * Actor de `/v2/conflictos` con la misma semántica que el registro común (`resolverSesion`): actor inscrito
 * y contexto de sesión; sin rol simulado ni Supervisor por defecto. El rol simulado queda para `/noche`, la demo.
 */
function exigirPlanificador(c: Context<EntornoApi>): Response | undefined {
  let rol: string;
  try {
    rol = resolverSesion(c.get('db'), c.req.raw.headers).actor.rol;
  } catch (error) {
    if (!(error instanceof ErrorRegistro)) throw error;
    return responderError(c, error.status, error.codigo, error.message);
  }
  if (rol === 'mantenedor') return responderError(c, 403, 'ACCION_NO_PERMITIDA', 'El mantenedor no consulta la planificación completa de la noche. Usa el rol Supervisor u Operador.');
  return undefined;
}

function leerFiltros(c: Context, campos: Campo[]) {
  const confianza = c.req.query('confianza') ?? 'alta';
  const confianzaValida = ConfianzaSchema.safeParse(confianza);
  if (!confianzaValida.success) campos.push({ ruta: 'confianza', codigo: 'valor_invalido', mensaje: 'Usa alta, media o baja.' });
  const limpiar = (valores: string[] | undefined) => (valores ?? []).map((valor) => valor.trim()).filter(Boolean);
  return {
    empresas: limpiar(c.req.queries('empresa')),
    zonas: limpiar(c.req.queries('zona')),
    confianza: confianzaValida.success ? confianzaValida.data : 'alta' as const,
    soloPendientes: c.req.query('pendientes') === '1',
  };
}

function leerVentana(c: Context<EntornoApi>, campos: Campo[]): { ventana: VentanaNocturna; origen: 'configuracion' | 'consulta' } {
  const configurada = ventanaConfigurada(c.get('db'));
  const cierre = c.req.query('cierre');
  const apertura = c.req.query('apertura');
  if (cierre === undefined && apertura === undefined) return { ventana: configurada, origen: 'configuracion' };
  try {
    return { ventana: crearVentana(cierre ?? configurada.cierre, apertura ?? configurada.apertura), origen: 'consulta' };
  } catch (error) {
    campos.push({ ruta: cierre !== undefined ? 'cierre' : 'apertura', codigo: 'ventana_invalida', mensaje: (error as Error).message });
    return { ventana: configurada, origen: 'configuracion' };
  }
}

function solicitudInvalida(c: Context, campos: Campo[]) {
  return responderError(c, 400, 'SOLICITUD_INVALIDA', 'Revisa los parámetros de la consulta.', { campos });
}

export const noche = new Hono<EntornoApi>()
  .get('/noche', (c) => {
    // UX-FLUJOS §2: Operador y Mantenedor ven la noche en solo lectura; la pantalla no escribe nada.
    const sesion = resolverActorNoche(c);
    if ('error' in sesion) return sesion.error;
    const { actor } = sesion;
    if (actor.rol === 'mantenedor' && !actor.empresa) {
      return responderError(c, 403, 'ACCION_NO_PERMITIDA', 'El servidor aún no confirma la empresa del mantenedor.');
    }
    const campos: Campo[] = [];
    const fecha = c.req.query('fecha');
    if (fecha !== undefined && !esFecha(fecha)) campos.push({ ruta: 'fecha', codigo: 'fecha_invalida', mensaje: 'Usa una fecha AAAA-MM-DD existente.' });
    // La pantalla abre con confianza alta; «Mostrar todos» baja el filtro.
    const filtros = leerFiltros(c, campos);
    const { ventana, origen } = leerVentana(c, campos);
    if (campos.length) return solicitudInvalida(c, campos);

    const fuente = leerFuente(c.get('db'));
    const nocheDemo = c.get('demo').nocheDemo;
    const hoy = nocheDemo ?? nocheActual(new Date());
    // Acota el conjunto antes de derivar noches, totales, ejes o contrapartes de conflictos.
    const intervenciones = actor.rol === 'mantenedor'
      ? fuente.intervenciones.filter(({ intervencion }) => intervencion.empresa.trim().normalize('NFC').toLowerCase() === actor.empresa)
      : fuente.intervenciones;
    const nocheDe = intervenciones.map(({ intervencion }) => resolverIntervalo(intervencion, ventana).noche);
    // TMP-168: Línea abre la misma noche que el Tablero aunque esté vacía; las noches con trabajos se navegan con el selector.
    const elegida = fecha ?? hoy;
    const enLaNoche = nocheDe.filter((noche) => noche === elegida).length;
    if (enLaNoche > LIMITE_CANDIDATAS) {
      return responderError(c, 413, 'LIMITE_EXCEDIDO', `La noche tiene ${enLaNoche} intervenciones; el máximo es ${LIMITE_CANDIDATAS}.`);
    }
    const vista = componerNoche(intervenciones, { fecha: elegida, hoy, ventana, zonas: fuente.zonas, filtros });
    c.header('Cache-Control', 'no-store');
    return c.json({ ...vista, origenVentana: origen, corteSeq: fuente.corteSeq, generadoEn: new Date().toISOString(), sintetico: fuente.sintetico });
  })
  .get('/v2/conflictos', (c) => {
    const prohibido = exigirPlanificador(c);
    if (prohibido) return prohibido;
    const campos: Campo[] = [];
    const desde = c.req.query('desde');
    const hasta = c.req.query('hasta');
    if (!esFecha(desde)) campos.push({ ruta: 'desde', codigo: 'fecha_invalida', mensaje: 'desde es obligatoria, AAAA-MM-DD.' });
    if (!esFecha(hasta)) campos.push({ ruta: 'hasta', codigo: 'fecha_invalida', mensaje: 'hasta es obligatoria, AAAA-MM-DD.' });
    if (esFecha(desde) && esFecha(hasta)) {
      if (hasta <= desde) campos.push({ ruta: 'hasta', codigo: 'rango_invalido', mensaje: 'hasta debe ser posterior a desde.' });
      else if (hasta > sumarDias(desde, DIAS_MAXIMOS)) campos.push({ ruta: 'hasta', codigo: 'rango_invalido', mensaje: `El rango admite hasta ${DIAS_MAXIMOS} días.` });
    }
    for (const parametro of Object.keys(c.req.queries())) {
      if (parametro !== 'desde' && parametro !== 'hasta') {
        campos.push({ ruta: parametro, codigo: 'parametro_desconocido', mensaje: 'Esta consulta solo acepta desde y hasta.' });
      }
    }
    if (campos.length || !desde || !hasta) return solicitudInvalida(c, campos);

    const db = c.get('db');
    const { ventana, fuente } = db.transaction(() => ({
      ventana: ventanaConfigurada(db),
      fuente: leerFuente(db, { soloActivas: true, rango: { desde, hasta } }),
    }))();
    const inicioRango = instanteCivil(desde, '00:00');
    const finRango = instanteCivil(hasta, '00:00');
    const candidatas = fuente.intervenciones.filter(({ intervencion }) => {
      const intervalo = resolverIntervalo(intervencion, ventana);
      const cruza = intervalo.inicio < finRango && intervalo.fin > inicioRango;
      const diaEnRango = (!intervalo.inicioConsta || !intervalo.finConsta) && intervencion.inicio.fecha >= desde && intervencion.inicio.fecha < hasta;
      return cruza || diaEnRango;
    });
    if (candidatas.length > LIMITE_CANDIDATAS_V2) {
      return responderError(c, 413, 'LIMITE_EXCEDIDO', `El rango tiene ${candidatas.length} intervenciones candidatas; el máximo es ${LIMITE_CANDIDATAS_V2}.`);
    }

    const intervenciones = candidatas.map(({ intervencion }) => intervencion);
    const decisiones = evaluarDecisiones(intervenciones, [], catalogoReglasV1, { ventana }).map(({ conflicto, indices }) => ({
      reglaId: conflicto.reglaId,
      decision: conflicto.decision ?? 'conflicto',
      severidad: conflicto.severidad ?? 'alerta',
      parametros: conflicto.parametros ?? {},
      explicacion: conflicto.explicacion,
      intervencionIds: indices.map((indice) => candidatas[indice]!.id),
    }));
    c.header('Cache-Control', 'no-store');
    return c.json({ corteSeq: fuente.corteSeq, versionCatalogoReglas: catalogoReglasV1.version, decisiones });
  });
