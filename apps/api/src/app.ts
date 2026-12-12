import type Database from 'better-sqlite3';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { EventoSchema } from '@compufest/dominio';
import type { EntornoApi } from './entorno.js';
import { configurarMantenedor, leerConfiguracionDemo } from './configuracion-demo.js';
import { migrar } from './migraciones/index.js';
import { crearLimitesEscritura, limitarEscritura } from './limites-escritura.js';
import { importar } from './rutas/importar.js';
import { noche } from './rutas/noche.js';
import { riesgo } from './rutas/riesgo.js';
import { inspeccion } from './rutas/inspeccion.js';
import { abrirAlmacenEvidencias } from './rutas/inspeccion-evidencias.js';
import { entrega } from './rutas/entrega.js';
import { cumplimiento } from './rutas/cumplimiento.js';
import { crearSesiones, identificarActor, leerConfiguracionSesion, sesion } from './rutas/sesion.js';
import { sincronizacion } from './rutas/sincronizacion.js';
import { flujo } from './rutas/flujo.js';
import { busqueda } from './rutas/busqueda.js';
import { trabajos } from './rutas/trabajos.js';
import { avisos } from './rutas/avisos.js';
import { tablero } from './rutas/tablero.js';
import { relevo } from './rutas/relevo.js';
import { conexionIA, iaNoDisponible, transporteIA } from './rutas/ia/index.js';
import { preventivo } from './rutas/preventivo.js';

const MAX_CAPTURA_LEGADA = 64 * 1024;
const MAX_FILAS_LEGADAS = 1_000;
const MAX_BYTES_HISTORIAL_LEGADO = 8 * 1024 * 1024;

type FilaLegada = { id: string; tipo: string; payload: string; creadoEn: string };

export function createApp(db: Database.Database, {
  configuracionSesion = leerConfiguracionSesion(process.env), exigirCuentas = false,
}: { configuracionSesion?: ReturnType<typeof leerConfiguracionSesion> | null; exigirCuentas?: boolean } = {}) {
  const sesiones = configuracionSesion ? crearSesiones(configuracionSesion) : undefined;
  if (exigirCuentas && !sesiones) throw new Error('Configura las cuentas de acceso antes de iniciar Pilas.');
  const demo = leerConfiguracionDemo(process.env);
  const instancia = process.env.PILAS_API_INSTANCIA;
  const limitesEscritura = crearLimitesEscritura();
  migrar(db);
  if (configuracionSesion) {
    const actorInscrito = db.prepare('SELECT 1 FROM actores_v2 WHERE id=?');
    if (configuracionSesion.cuentas.some(({ actorId }) => !actorInscrito.get(actorId))) {
      throw new Error('Cada cuenta de demo requiere un actor inscrito en el padrón.');
    }
  }
  const guardarEvidencia = abrirAlmacenEvidencias(db);
  configurarMantenedor(db, demo.empresaMantenedor.clave);
  const insertEvento = db.prepare('INSERT OR IGNORE INTO eventos (id, tipo, payload, creado_en) VALUES (?, ?, ?, ?)');
  const usuarios = new Map<string, string>(configuracionSesion?.cuentas.map(({ actorId, usuario }) => [actorId, usuario]));
  const usuarioDe = (actorId: string) => configuracionSesion ? usuarios.get(actorId) : null;
  // Conectar su IA solo existe con cuentas o en un ensayo declarado. La sala, sin cuentas, no la expone.
  const iaHabilitada = !!configuracionSesion || process.env.PILAS_IA_ENSAYO === '1';
  // El adaptador MCP resuelve el alcance desde la clave. Su consulta interna reutiliza
  // las rutas de dominio con ese alcance y solo admite lecturas, sin inventar una cookie.
  const consultasIA = new Hono<EntornoApi>()
    .use('*', (c, next) => { c.set('db', db); c.set('demo', demo); return next(); })
    .route('/', noche)
    .route('/', riesgo)
    .route('/', cumplimiento);
  const consultarIA = async (url: string, init: RequestInit) =>
    consultasIA.fetch(new Request(url, { method: 'GET', headers: init.headers }));
  const app = new Hono<EntornoApi>()
    .use('*', async (c, next) => {
      c.set('db', db);
      c.set('sesiones', sesiones);
      c.set('demo', demo);
      c.set('limitesEscritura', limitesEscritura);
      c.set('guardarEvidencia', guardarEvidencia);
      c.header('Cache-Control', 'no-store');
      c.header('X-Content-Type-Options', 'nosniff');
      c.header('X-Frame-Options', 'DENY');
      c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
      if (c.req.path !== '/mcp' && /^Bearer\s+pilas_/i.test(c.req.header('Authorization') ?? '')) {
        return c.json({ error: { codigo: 'CLAVE_SOLO_MCP', mensaje: 'La clave del asistente solo permite llamadas a /mcp.' } }, 403);
      }
      return next();
    })
    .route('/', iaHabilitada ? transporteIA(consultarIA, usuarioDe) : iaNoDisponible())
    .use('*', identificarActor)
    .route('/', sesion)
    .route('/', importar)
    .route('/', noche)
    .route('/', riesgo)
    .route('/', inspeccion)
    .route('/', entrega)
    .route('/', cumplimiento)
    .route('/', sincronizacion)
    .route('/', flujo)
    .route('/', busqueda)
    .route('/', trabajos)
    .route('/', avisos)
    .route('/', tablero)
    .route('/', relevo)
    .route('/', preventivo);
  // Sin IA, iaNoDisponible ya respondió 404 en /v2/ia/*; la gestión de claves ni siquiera se monta.
  if (iaHabilitada) app.route('/', conexionIA(consultarIA, usuarioDe));

  app.get('/salud', (c) => c.json({ estado: 'ok', instancia }));
  app.post('/eventos', async (c, next) => {
    const limitada = limitarEscritura(c, 'legado');
    if (limitada) return limitada;
    if (c.req.header('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
      return c.json({ error: 'Envía la captura como application/json.' }, 415);
    }
    await next();
  }, bodyLimit({
    maxSize: MAX_CAPTURA_LEGADA,
    onError: (c) => c.json({ error: 'La captura supera 64 KiB.' }, 413),
  }), async (c) => {
    let body: unknown;
    try { body = await c.req.json(); } catch { return c.json({ error: 'El cuerpo debe ser JSON válido.' }, 400); }
    let parsed;
    try { parsed = EventoSchema.safeParse(body); } catch (error) {
      if (error instanceof RangeError) return c.json({ error: 'La captura tiene demasiados niveles anidados.' }, 400);
      throw error;
    }
    if (!parsed.success) return c.json({ error: 'Evento inválido.', detalles: parsed.error.issues }, 400);
    const evento = { ...parsed.data, creadoEn: parsed.data.creadoEn ? new Date(parsed.data.creadoEn).toISOString() : new Date().toISOString() };
    const result = insertEvento.run(evento.id, evento.tipo, JSON.stringify(evento.payload), evento.creadoEn);
    return c.json({ id: evento.id, duplicado: result.changes === 0 }, result.changes === 0 ? 200 : 201);
  });
  app.get('/eventos', (c) => {
    const desde = c.req.query('desde');
    if (desde && !Number.isFinite(Date.parse(desde))) return c.json({ error: 'El parámetro desde debe ser una fecha ISO válida.' }, 400);
    const desdeUtc = desde ? new Date(desde).toISOString() : undefined;
    const filas = db.prepare<{ desde: string | null; limite: number }, FilaLegada>(`
      SELECT id, tipo, payload, creado_en AS creadoEn FROM eventos
      ${desdeUtc === undefined ? '' : 'WHERE creado_en >= @desde'}
      ORDER BY creado_en, rowid LIMIT @limite
    `).iterate({ desde: desdeUtc ?? null, limite: MAX_FILAS_LEGADAS + 1 });
    const partes: string[] = [];
    let bytes = 2;
    for (const fila of filas) {
      const parte = JSON.stringify({ ...fila, payload: JSON.parse(fila.payload) });
      bytes += Buffer.byteLength(parte) + Number(partes.length > 0);
      if (partes.length === MAX_FILAS_LEGADAS || bytes > MAX_BYTES_HISTORIAL_LEGADO) {
        return c.json({ error: 'El historial supera el límite de consulta. Usa desde para acotar el resultado.' }, 413);
      }
      partes.push(parte);
    }
    return c.body(`[${partes.join(',')}]`, 200, { 'Content-Type': 'application/json; charset=utf-8' });
  });
  return app;
}
