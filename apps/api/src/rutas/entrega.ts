import { Hono } from 'hono';
import { IntervencionSchema, type Intervencion } from '@compufest/dominio';
import type Database from 'better-sqlite3';
import { RolEntregaSchema, type VistaEntrega } from '../../../../packages/dominio/src/entrega/contrato.js';
import {
  evaluarEntrega, proyectarEntrega, siguienteEtapaEntrega, type ActorEntrega, type ContextoEntrega,
} from '../../../../packages/dominio/src/entrega/index.js';
import { claveCatalogo } from '@compufest/dominio/importacion';
import type { EntornoApi } from '../entorno.js';
import { leerCompuertaV2 } from './entrega/lectura-registro.js';
import { ErrorRegistro, leerIntervencion, resolverSesion } from './sincronizacion.js';

type Orden = ReturnType<typeof leerCompuertaV2>;

const actorSimulado = (rol: ActorEntrega['rol']) => ({ id: rol, rol });

function aperturaConfigurada(inicio: Intervencion['inicio'], hora: string): string | null {
  if (!inicio.hora || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return null;
  const dia = new Date(`${inicio.fecha}T12:00:00Z`);
  if (!Number.isFinite(dia.valueOf())) return null;
  // Un trabajo iniciado después del mediodía pertenece a la ventana que cruza medianoche.
  if (inicio.hora >= '12:00') dia.setUTCDate(dia.getUTCDate() + 1);
  return new Date(`${dia.toISOString().slice(0, 10)}T${hora}:00-05:00`).toISOString();
}

function leerLegado(db: Database.Database, id: string): Orden | null {
  const filas = db.prepare(`
    SELECT id, payload, creado_en AS fecha FROM eventos
    WHERE tipo = 'intervencion-programada'
      AND (id = ? OR (json_valid(payload) AND (json_extract(payload, '$.numeroIot') = ? OR json_extract(payload, '$.numeroOrden') = ?)))
    ORDER BY (id = ?) DESC, rowid DESC LIMIT 2
  `).all(id, id, id, id) as { id: string; payload: string; fecha: string }[];
  const fila = filas.find((fila) => fila.id === id) ?? (filas.length === 1 ? filas[0] : undefined);
  if (!fila) return null;

  const plan = IntervencionSchema.parse(JSON.parse(fila.payload));
  const proyeccion = proyectarEntrega([{
    id: fila.id, tipo: 'intervencion-planificada', actor: actorSimulado('supervisor'),
    capturadoEnDispositivo: null, sincronizadoEnServidor: new Date(fila.fecha).toISOString(), datos: { checklist: [] },
  }])!;
  return {
    plan, proyeccion,
    contexto: {
      evidenciasDisponibles: new Set<string>(),
      incidenciasTramo: [{ codigo: 'DATOS_PENDIENTES', mensaje: 'La orden requiere confirmación en el registro común para evaluar su tramo.' }],
    },
  };
}

function vista(
  id: string, modo: VistaEntrega['modo'], orden: Orden, actor: ActorEntrega, consultadoEn: string, horaApertura: string,
): VistaEntrega {
  const { proyeccion, contexto } = orden;
  const firma = [...proyeccion.custodia].reverse().find(({ tipo }) => tipo === 'aprobacion-registrada');
  const esAprobada = proyeccion.estado === 'aprobada';
  const contextoVisible: ContextoEntrega = actor.rol !== 'mantenedor'
    ? contexto
    : {
      ...contexto,
      incidenciasTramo: Array.from(new Set(contexto.incidenciasTramo.map(({ codigo }) => codigo)), (codigo) => ({
        codigo, mensaje: codigo === 'HALLAZGO_TRAMO' ? 'Hay un hallazgo abierto en el tramo.' : 'Operador o Supervisor debe revisar el tramo.',
      })),
    };
  const decision = evaluarEntrega(proyeccion, {
    tipo: 'aprobacion-registrada', actor: esAprobada && firma ? firma.actor : actor,
  }, contextoVisible);
  const bloqueosAprobacion = esAprobada
    ? decision.filter(({ codigo }) => codigo !== 'ETAPA_INVALIDA')
    : decision;
  const siguiente = siguienteEtapaEntrega(proyeccion.estado);
  const bloqueosProximaEtapa = siguiente && siguiente.tipo !== 'aprobacion-registrada'
    ? evaluarEntrega(proyeccion, { tipo: siguiente.tipo, actor }, contextoVisible)
    : [];
  return {
    id, modo, plan: orden.plan, apertura: aperturaConfigurada(orden.plan.inicio, horaApertura), consultadoEn,
    proyeccion, bloqueosAprobacion, bloqueosProximaEtapa,
    liberada: modo !== 'legado' && esAprobada && Boolean(firma) && bloqueosAprobacion.length === 0,
    evidenciasDisponibles: [...contexto.evidenciasDisponibles],
  };
}

export const entrega = new Hono<EntornoApi>()
  .use('/entrega/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .get('/entrega/:id', (c) => {
    const rutaId = c.req.param('id');
    if (!rutaId || rutaId.length > 160) return c.json({ error: 'Identificador de intervención inválido.' }, 400);
    const demo = rutaId === 'demo';
    const id = demo ? process.env.ENTREGA_DEMO_ID : rutaId;
    const autenticada = c.get('sesiones') !== undefined;
    const rol = RolEntregaSchema.safeParse(autenticada ? 'supervisor' : c.req.query('rol') ?? 'supervisor');
    if (!rol.success) return c.json({ error: 'Selecciona un rol simulado válido.' }, 400);

    const db = c.get('db');
    const fechaConsulta = new Date().toISOString();
    const horaApertura = process.env.APERTURA_ENTREGA ?? '05:30';
    const demoPendiente = 'La intervención sintética de entrega aún no está preparada en el registro.';
    if (!id) return c.json({ error: demoPendiente }, 404);

    try {
      return db.transaction(() => {
        const perteneceAlRegistro = db.prepare('SELECT 1 FROM identidades_v2 WHERE id = ?').get(id);
        if (perteneceAlRegistro) {
          const sesion = resolverSesion(db, c.req.raw.headers);
          const orden = leerCompuertaV2(db, leerIntervencion(db, sesion, id));
          return c.json(vista(id, demo ? 'sintetico' : 'registro', orden, sesion.actor, fechaConsulta, horaApertura));
        }

        if (demo) return c.json({ error: demoPendiente }, 404);
        const orden = leerLegado(db, id);
        const actor = autenticada ? resolverSesion(db, c.req.raw.headers, false).actor : actorSimulado(rol.data);
        const empresa = 'empresa' in actor ? actor.empresa : undefined;
        if (!orden || (empresa && claveCatalogo(orden.plan.empresa) !== empresa)) {
          return c.json({ error: 'Intervención no encontrada.' }, 404);
        }
        return c.json(vista(id, 'legado', orden, actor, fechaConsulta, horaApertura));
      })();
    } catch (error) {
      if (error instanceof ErrorRegistro) {
        return c.json({ error: error.message }, error.status);
      }
      return c.json({ error: 'No se pudo confirmar el estado del tramo. Reintenta la consulta.' }, 503);
    }
  });
