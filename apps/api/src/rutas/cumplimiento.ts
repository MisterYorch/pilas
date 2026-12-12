import type Database from 'better-sqlite3';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { evaluarCumplimiento, zonaHoraria } from '../../../../packages/dominio/src/cumplimiento/index.js';
import type { EntornoApi } from '../entorno.js';
import { crearExcel, mimeExcel } from './cumplimiento/excel.js';
import { leerIntervencionesAlCorte } from './cumplimiento/registro.js';
import { responderNoImplementado } from './no-implementado.js';

const dia = 24 * 60 * 60 * 1000;
const maximoFilas = 10_000;
const consultaIndicadores = z.strictObject({
  desde: z.iso.date(),
  hasta: z.iso.date(),
  corte: z.string().regex(/^(0|[1-9]\d{0,18})$/).optional(),
});
const horaGuayaquil = new Intl.DateTimeFormat('en', { timeZone: zonaHoraria, timeZoneName: 'longOffset' });

type Actor = { id: string; rol: string };
type Accion = 'indicadores' | 'exportar';
type Problema = { estado: 400 | 401 | 403 | 409 | 413 | 503; codigo: string; mensaje: string };
const solicitudInvalida = { estado: 400, codigo: 'SOLICITUD_INVALIDA', mensaje: 'Indique un período válido de 1 a 31 días y un corte existente.' } as const;
const problemas = {
  solicitudInvalida,
  sinRegistro: { estado: 503, codigo: 'REINTENTAR', mensaje: 'El registro confirmado todavía no está disponible.' },
  sinActor: { estado: 401, codigo: 'ACTOR_NO_RECONOCIDO', mensaje: 'Seleccione un actor inscrito.' },
  prohibido: { estado: 403, codigo: 'ACCION_NO_PERMITIDA', mensaje: 'Los indicadores están reservados al supervisor.' },
  cambioSesion: { estado: 409, codigo: 'CONTEXTO_CAMBIO', mensaje: 'La sesión cambió. Vuelva a consultar el período.' },
  muchasFilas: { estado: 413, codigo: 'LIMITE_EXCEDIDO', mensaje: 'El resultado supera 10 000 filas. Consulte un período más corto.' },
} satisfies Record<string, Problema>;

function desfaseGuayaquil(instante: number): number {
  const zona = horaGuayaquil.formatToParts(instante).find(({ type }) => type === 'timeZoneName')?.value;
  if (zona === 'GMT') return 0;
  const partes = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(zona ?? '');
  if (!partes) throw new Error('No se pudo interpretar el desfase de Guayaquil.');
  const [, signo, horas, minutos, segundos = '0'] = partes;
  return (signo === '-' ? -1 : 1) * ((Number(horas) * 60 + Number(minutos)) * 60 + Number(segundos)) * 1000;
}

function inicioCivil(fechaUtc: number): string {
  const candidato = fechaUtc - desfaseGuayaquil(fechaUtc);
  const ajustado = fechaUtc - desfaseGuayaquil(candidato);
  // Si el reloj salta sobre medianoche, se usa el primer instante posterior al salto.
  return new Date(Math.max(candidato, ajustado)).toISOString();
}

function registrarConsulta(
  db: Database.Database, actor: Actor | undefined, peticionId: string, accion: Accion,
  objetivo: string | null, resultado: 'aceptado' | 'denegado' | 'fallido', codigo: string | null,
) {
  db.prepare(`INSERT INTO auditoria_v2 (fecha_utc, actor_id, rol, peticion_id, accion, objetivo, resultado, codigo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(new Date().toISOString(), actor?.id ?? null, actor?.rol ?? null, peticionId, accion, objetivo, resultado, codigo);
}

async function consultar(c: Context<EntornoApi>, accion: Accion) {
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  const peticionId = crypto.randomUUID();
  const db = c.get('db');
  let actor: Actor | undefined;
  let registroDisponible = false;
  const error = ({ estado, codigo, mensaje }: Problema) => c.json({ error: { codigo, mensaje }, peticionId }, estado);

  try {
    const lectura = db.transaction(() => {
      const tablas = db.prepare<[], { total: number }>(`SELECT COUNT(*) AS total FROM sqlite_schema
        WHERE type = 'table' AND name IN ('eventos_v2', 'actores_v2', 'meta_v2', 'auditoria_v2')`).get();
      registroDisponible = tablas?.total === 4;
      if (!registroDisponible) return { problema: problemas.sinRegistro };

      const actorId = c.req.header('X-Actor-Id');
      if (!actorId) return { problema: problemas.sinActor };
      actor = db.prepare<[string], Actor>('SELECT id, rol FROM actores_v2 WHERE id = ?').get(actorId);
      if (!actor) return { problema: problemas.sinActor };
      if (actor.rol !== 'supervisor') return { problema: problemas.prohibido };

      const metadatos = db.prepare<[], { clave: string; valor: string }>(`SELECT clave, valor FROM meta_v2
        WHERE clave IN ('servidorId', 'revisionPermisos')`).all();
      const contexto = new Map(metadatos.map(({ clave, valor }) => [clave, valor]));
      if (contexto.size < 2) return { problema: problemas.sinRegistro };
      if (contexto.get('servidorId') !== c.req.header('X-Servidor-Id') ||
          contexto.get('revisionPermisos') !== c.req.header('X-Revision-Permisos')) {
        return { problema: problemas.cambioSesion };
      }

      const parametros = new URL(c.req.url).searchParams;
      const query = consultaIndicadores.safeParse(Object.fromEntries(parametros));
      if (!query.success || new Set(parametros.keys()).size !== parametros.size) return { problema: solicitudInvalida };
      const desde = Date.parse(query.data.desde);
      const hasta = Date.parse(query.data.hasta);
      if (hasta <= desde || hasta - desde > 31 * dia) return { problema: solicitudInvalida };
      const actual = db.prepare<[], { seq: bigint }>('SELECT COALESCE(MAX(seq), 0) AS seq FROM eventos_v2').safeIntegers().get()!.seq;
      const corte = query.data.corte === undefined ? actual : BigInt(query.data.corte);
      if (corte > actual) return { problema: solicitudInvalida };

      const rango = { desde: inicioCivil(desde), hasta: inicioCivil(hasta) };
      const informe = evaluarCumplimiento(
        { corteSeq: String(corte), intervenciones: leerIntervencionesAlCorte(db, corte, rango, actual) }, rango,
      );
      const filas = informe.cumplimiento.length + informe.exclusiones.length + informe.hallazgos.length
        + informe.noConformidades.length + informe.trabajos.length + 1;
      return filas > maximoFilas ? { problema: problemas.muchasFilas } : { informe };
    })();

    if (lectura.problema) {
      if (registroDisponible) registrarConsulta(db, actor, peticionId, accion, null, 'denegado', lectura.problema.codigo);
      if (lectura.problema.estado === 503) c.header('Retry-After', '2');
      return error(lectura.problema);
    }
    const { informe } = lectura;
    if (accion === 'indicadores') return c.json(informe);
    const bytes = await crearExcel(informe);
    registrarConsulta(db, actor, peticionId, accion, informe.metadatos.corteSeq, 'aceptado', null);
    return c.body(bytes, 200, { 'Content-Type': mimeExcel, 'Content-Disposition': 'attachment; filename="ventana-segura.xlsx"' });
  } catch (causa) {
    const transitorio = causa instanceof Error && 'code' in causa && typeof causa.code === 'string' && /^SQLITE_(BUSY|LOCKED)/.test(causa.code);
    const codigo = transitorio ? 'REINTENTAR' : 'ERROR_INTERNO';
    try {
      if (registroDisponible) registrarConsulta(db, actor, peticionId, accion, null, 'fallido', codigo);
    } catch (falloAuditoria) {
      console.error('Cumplimiento: auditoría no disponible', peticionId, falloAuditoria instanceof Error ? falloAuditoria.name : 'Error');
    }
    if (transitorio) {
      c.header('Retry-After', '2');
      return error({ estado: 503, codigo, mensaje: 'El registro está ocupado. Vuelva a intentarlo.' });
    }
    console.error('Cumplimiento: error de lectura o exportación', peticionId, causa instanceof Error ? causa.name : 'Error');
    return c.json({ error: { codigo, mensaje: 'No se pudo generar el informe de cumplimiento.' }, peticionId }, 500);
  }
}

export const cumplimiento = new Hono<EntornoApi>()
  .get('/cumplimiento', (c) => responderNoImplementado(c, 'cumplimiento'))
  .get('/v2/indicadores', (c) => consultar(c, 'indicadores'))
  .get('/v2/exportar', (c) => consultar(c, 'exportar'));
