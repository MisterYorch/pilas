import { z } from 'zod';
import type Database from 'better-sqlite3';
import { evaluarConflictos, IntervencionSchema, ZonaSchema, type Intervencion } from '@compufest/dominio';
import { EventoCadenaSchema } from '../../../../../packages/dominio/src/entrega/contrato.js';
import type { ProyeccionV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import { zonasComoLista } from '../importacion/zonas-estacion.js';
import { evidenciaIntegra } from '../inspeccion-evidencias.js';
import {
  etapasEntrega, type BloqueoEntrega, type ContextoEntrega, type EtapaEntrega, type EventoCadena, type ProyeccionEntrega,
} from '../../../../../packages/dominio/src/entrega/index.js';

const estadoRegistroSchema = z.object({
  planResuelto: z.object({
    entrada: z.looseObject({
      empresa: z.string(), descripcion: z.string(), via: z.enum(['1', '2', 'ambas']).optional(),
      zonasEstacion: z.union([z.array(z.string()), z.string()]).transform(zonasComoLista).optional(),
    }),
    zona: ZonaSchema,
    inicioUtc: z.iso.datetime().nullable(),
    finUtc: z.iso.datetime().nullable(),
  }),
  hallazgos: z.array(z.object({ hallazgoId: z.string(), abierto: z.boolean() })),
});
type EstadoRegistro = z.infer<typeof estadoRegistroSchema>;
type Fila = { id: string; estado: string; datos: string };

function tablaDisponible(db: Database.Database, nombre: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(nombre));
}

function planDe(resuelto: EstadoRegistro['planResuelto']): Intervencion {
  return IntervencionSchema.parse({
    ...resuelto.entrada, zona: resuelto.zona,
    zonasEstacion: resuelto.entrada.zonasEstacion?.join(', '),
  });
}

function mismaZonaOAdyacente(a: Intervencion['zona'], b: Intervencion['zona']): boolean {
  return a.codigo === b.codigo || (a.adyacentes !== undefined || b.adyacentes !== undefined
    ? Boolean(a.adyacentes?.includes(b.codigo) || b.adyacentes?.includes(a.codigo))
    : Math.abs(a.ordenLineal - b.ordenLineal) === 1);
}

function coincideVia(a: Intervencion['via'], b: Intervencion['via']): boolean {
  return a === undefined || b === undefined || a === b || a === 'ambas' || b === 'ambas';
}

function paraComparar(plan: Intervencion, resuelto: EstadoRegistro['planResuelto']): Intervencion | null {
  if (!resuelto.inicioUtc || !resuelto.finUtc) return null;
  const parte = (instante: string) => ({ fecha: instante.slice(0, 10), hora: instante.slice(11, 16) });
  return { ...plan, inicio: parte(resuelto.inicioUtc), fin: parte(resuelto.finUtc) };
}

function incidenciasV2(db: Database.Database, id: string, plan: Intervencion, resuelto: EstadoRegistro['planResuelto']): BloqueoEntrega[] {
  const incidencias: BloqueoEntrega[] = [];
  const evaluable = paraComparar(plan, resuelto);
  if (!evaluable || !plan.via) {
    incidencias.push({ codigo: 'DATOS_PENDIENTES', mensaje: 'Confirma la vía y el horario del trabajo para evaluar el tramo.' });
  }
  const otras = db.prepare(`
    SELECT intervencion_id AS id, estado, estado_json AS datos FROM proyecciones_v2
    WHERE intervencion_id <> ? AND estado <> 'cancelada'
      AND (zona = ? OR inicio_utc IS NULL OR fin_utc IS NULL OR (inicio_utc < ? AND fin_utc > ?))
    ORDER BY intervencion_id
  `).all(id, plan.zona.codigo, resuelto.finUtc, resuelto.inicioUtc) as Fila[];

  for (const fila of otras) {
    const otra = estadoRegistroSchema.parse(JSON.parse(fila.datos));
    if (!mismaZonaOAdyacente(plan.zona, otra.planResuelto.zona) ||
        !coincideVia(plan.via, otra.planResuelto.entrada.via)) continue;
    if (otra.planResuelto.zona.codigo === plan.zona.codigo) {
      for (const hallazgo of otra.hallazgos) {
        if (hallazgo.abierto) incidencias.push({
          codigo: 'HALLAZGO_TRAMO', mensaje: `Hallazgo ${hallazgo.hallazgoId} abierto en el tramo.`,
          referencia: hallazgo.hallazgoId, intervencionId: fila.id,
        });
      }
    }
    if (fila.estado === 'aprobada' || !evaluable) continue;
    const otraPlan = planDe(otra.planResuelto);
    const comparable = paraComparar(otraPlan, otra.planResuelto);
    if (!comparable) {
      if (Math.abs(Date.parse(otraPlan.inicio.fecha) - Date.parse(plan.inicio.fecha)) <= 86_400_000) {
        incidencias.push({ codigo: 'DATOS_PENDIENTES', mensaje: 'Falta el horario de otro trabajo que puede coincidir en el tramo.', intervencionId: fila.id });
      }
      continue;
    }
    for (const conflicto of evaluarConflictos([evaluable, comparable])) {
      incidencias.push({
        codigo: conflicto.decision === 'indeterminado' ? 'DATOS_PENDIENTES' : 'CONFLICTO_TRAMO',
        mensaje: conflicto.explicacion, referencia: conflicto.reglaId, intervencionId: fila.id,
      });
    }
  }
  return incidencias;
}

function evidenciasRegistradas(db: Database.Database, id: string): Set<string> {
  if (!tablaDisponible(db, 'evidencias_evento_v2') || !tablaDisponible(db, 'blobs_v2')) return new Set();
  const fotos = db.prepare(`
    SELECT DISTINCT foto.sha256, foto.bytes FROM evidencias_evento_v2 vinculo
    JOIN eventos_v2 e ON e.seq = vinculo.evento_seq
    JOIN blobs_v2 foto ON foto.sha256 = vinculo.sha256
    WHERE e.intervencion_id = ?
  `).all(id) as { sha256: string; bytes: number }[];
  return new Set(fotos.filter(({ sha256, bytes }) => evidenciaIntegra(sha256, bytes)).map(({ sha256 }) => sha256));
}

function completarCadena(db: Database.Database, actual: ProyeccionV2): ProyeccionEntrega {
  // Entrega proyecta la cadena operativa. El registro conserva los comentarios y sus versiones.
  const registros = db.prepare(`
    SELECT id, tipo, actor_id, rol, capturado_en AS capturadoEnDispositivo,
      sincronizado_en AS sincronizadoEnServidor, json_remove(datos_json, '$.versionOperativa') AS datos
    FROM eventos_v2 WHERE intervencion_id = ? AND tipo <> 'comentario-agregado' ORDER BY seq
  `).all(actual.id) as (Omit<EventoCadena, 'actor' | 'datos'> & { actor_id: string; rol: string; datos: string })[];
  const eventos = registros.map(({ actor_id, rol, datos, ...row }) =>
    EventoCadenaSchema.parse({ ...row, actor: { id: actor_id, rol }, datos: JSON.parse(datos) }),
  );
  const porId = new Map(eventos.map((evento) => [evento.id, evento]));
  const hallazgos = new Map(eventos
    .filter((evento) => evento.tipo === 'hallazgo-registrado')
    .map((evento) => [evento.datos.hallazgoId, evento]));
  function buscar<T extends EventoCadena['tipo']>(id: string, tipo: T): EventoCadena<T> {
    const evento = porId.get(id);
    if (!evento || evento.tipo !== tipo) throw new Error('Falta un evento referenciado en la proyección de la intervención.');
    return evento as EventoCadena<T>;
  }
  const primeraEntrega = eventos.findIndex(({ tipo }) => tipo === 'entrega-registrada');
  const ejecutores = eventos.filter(({ tipo }, indice) =>
    tipo === 'entrega-registrada' || tipo === 'hallazgo-corregido' ||
    (tipo === 'respuesta-checklist' && indice < primeraEntrega));
  return {
    estado: actual.estado, version: actual.version, checklist: actual.checklist,
    hallazgos: actual.hallazgos.map(({ hallazgoId, correccionEventoId, cierreEventoId }) => {
      const registro = hallazgos.get(hallazgoId);
      if (!registro) throw new Error('Falta el registro de un hallazgo de la intervención.');
      return {
        registro,
        correccion: correccionEventoId ? buscar(correccionEventoId, 'hallazgo-corregido') : null,
        cierre: cierreEventoId ? buscar(cierreEventoId, 'hallazgo-cerrado') : null,
      };
    }),
    custodia: actual.custodia.map(({ eventoId, tipo }) => {
      const etapa = etapasEntrega.find((etapa) => etapa.tipo === tipo);
      if (!etapa) throw new Error('Hay una etapa de custodia desconocida.');
      return buscar<EtapaEntrega>(eventoId, etapa.tipo);
    }),
    respuestas: actual.respuestas.map(({ eventoId }) => buscar(eventoId, 'respuesta-checklist')),
    ejecutores: [...new Set(ejecutores.map(({ actor }) => actor.id.normalize('NFC').trim().toLowerCase()))],
    cancelacion: eventos.find((evento) => evento.tipo === 'intervencion-cancelada') ?? null,
  };
}

export function leerCompuertaV2(db: Database.Database, actual: ProyeccionV2) {
  const { id, planResuelto } = actual;
  const plan = planDe(planResuelto);
  const contexto: ContextoEntrega = {
    evidenciasDisponibles: evidenciasRegistradas(db, id),
    incidenciasTramo: incidenciasV2(db, id, plan, planResuelto),
  };
  return { plan, proyeccion: completarCadena(db, actual), contexto };
}
