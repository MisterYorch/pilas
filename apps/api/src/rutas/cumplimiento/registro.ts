import type Database from 'better-sqlite3';
import { z } from 'zod';
import type { IntervencionEnCorte, RangoCumplimiento } from '../../../../../packages/dominio/src/cumplimiento/index.js';
import type { EventoConfirmadoV2, ProyeccionV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import { reducirEventoV2 } from '../../../../../packages/dominio/src/sincronizacion/proyeccion.js';

type FilaEvento = Omit<EventoConfirmadoV2, 'datos' | 'actor' | 'avisos'> & {
  actorId: string;
  rol: EventoConfirmadoV2['actor']['rol'];
  datosJson: string;
  avisosJson: string;
};

type IntervencionProyectada = {
  proyeccion: ProyeccionV2;
  motivoCancelacion: string | null;
  evidenciasCorreccion: Map<string, string[]>;
};

const datosCancelacion = z.object({ motivo: z.string() });
const datosCorreccion = z.object({ hallazgoId: z.string(), evidencias: z.array(z.string()).default([]) });

function leerDatos(datosJson: string, importacionId: EventoConfirmadoV2['importacionId']): EventoConfirmadoV2['datos'] {
  const datos: EventoConfirmadoV2['datos'] = JSON.parse(datosJson);
  if (importacionId === null) return datos;

  // La plantilla histórica guarda zonas_estacion como texto libre. C-SYNC lo representa como lista.
  const plan = datos.planResuelto;
  if (plan && typeof plan === 'object' && !Array.isArray(plan)) {
    const { entrada } = plan;
    if (entrada && typeof entrada === 'object' && !Array.isArray(entrada) && typeof entrada.zonasEstacion === 'string') {
      entrada.zonasEstacion = [entrada.zonasEstacion];
    }
  }
  return datos;
}

const tiposPlan = "('intervencion-planificada', 'intervencion-replanificada')";
const tiposDetalle = "('intervencion-cancelada', 'hallazgo-corregido')";
const inicioPlan = "json_extract(p.datos_json, '$.planResuelto.inicioUtc')";

function actualizarDetalles(actual: IntervencionProyectada, tipo: string, datos: EventoConfirmadoV2['datos']): void {
  if (tipo === 'intervencion-cancelada') {
    actual.motivoCancelacion = datosCancelacion.parse(datos).motivo;
  } else if (tipo === 'hallazgo-corregido') {
    const { hallazgoId, evidencias } = datosCorreccion.parse(datos);
    const acumuladas = actual.evidenciasCorreccion.get(hallazgoId);
    if (acumuladas) acumuladas.push(...evidencias);
    else actual.evidenciasCorreccion.set(hallazgoId, evidencias);
  }
}

function conProyeccion(proyeccion: ProyeccionV2): IntervencionProyectada {
  return { proyeccion, motivoCancelacion: null, evidenciasCorreccion: new Map() };
}

function paraInforme({ proyeccion, motivoCancelacion, evidenciasCorreccion }: IntervencionProyectada): IntervencionEnCorte {
  const { id, estado, planResuelto: { entrada, inicioUtc }, hallazgos } = proyeccion;
  return {
    id, estado, inicioUtc, empresa: entrada.empresa, sistema: entrada.sistema ?? null, motivoCancelacion,
    referencia: entrada.numeroIot || entrada.numeroOrden || null,
    descripcion: entrada.descripcion ?? '',
    hallazgos: hallazgos.map(({ hallazgoId, clase, severidad, descripcion, registradoEn, cerradoEn, evidencias }) => ({
      id: hallazgoId, clase, severidad, descripcion, registradoEn, cerradoEn,
      evidencias: [...(evidencias ?? []), ...(evidenciasCorreccion.get(hallazgoId) ?? [])],
    })),
  };
}

function leerActual(db: Database.Database, rango: RangoCumplimiento): IntervencionEnCorte[] {
  const proyecciones = db.prepare<RangoCumplimiento, { estado_json: string }>(`
    SELECT estado_json FROM proyecciones_v2
    WHERE (inicio_utc >= @desde AND inicio_utc < @hasta) OR inicio_utc IS NULL
  `);
  const detalles = db.prepare<{ id: string }, { tipo: string; datos_json: string }>(`
    SELECT e.tipo, e.datos_json FROM eventos_v2 e
    WHERE e.intervencion_id = @id AND e.tipo IN ${tiposDetalle}
      AND e.seq > (
        SELECT MAX(p.seq) FROM eventos_v2 p
        WHERE p.intervencion_id = @id AND p.tipo IN ${tiposPlan}
      )
    ORDER BY e.seq
  `);
  const resultado: IntervencionEnCorte[] = [];
  for (const { estado_json } of proyecciones.iterate(rango)) {
    const estado = conProyeccion(JSON.parse(estado_json) as ProyeccionV2);
    const { id, estado: fase, planResuelto, hallazgos } = estado.proyeccion;
    if (planResuelto.inicioUtc !== null && (fase === 'cancelada' || hallazgos.length)) {
      for (const { tipo, datos_json } of detalles.iterate({ id })) {
        actualizarDetalles(estado, tipo, JSON.parse(datos_json));
      }
    }
    resultado.push(paraInforme(estado));
  }
  return resultado;
}

function leerHistorico(db: Database.Database, corte: bigint, rango?: RangoCumplimiento): IntervencionEnCorte[] {
  // El inicio que manda es el del último plan visible, aunque se moviera fuera del rango.
  const planes = `SELECT p.intervencion_id, p.seq FROM eventos_v2 p WHERE p.tipo IN ${tiposPlan} AND p.seq <= @corte`;
  const candidatos = rango
    ? `${planes} AND ${inicioPlan} >= @desde AND ${inicioPlan} < @hasta
      UNION ALL
      ${planes} AND ${inicioPlan} IS NULL`
    : planes;
  const ids = db.prepare<Partial<RangoCumplimiento> & { corte: bigint }, { intervencion_id: string }>(`
    SELECT p.intervencion_id FROM (${candidatos}) p
    WHERE NOT EXISTS (
      SELECT 1 FROM eventos_v2 posterior
      WHERE posterior.intervencion_id = p.intervencion_id AND posterior.tipo IN ${tiposPlan}
        AND posterior.seq > p.seq AND posterior.seq <= @corte
    )
  `);
  const eventos = db.prepare<[string, bigint], FilaEvento>(`
    SELECT id, intervencion_id AS intervencionId, CAST(seq AS TEXT) AS seq, version, esquema, tipo,
      actor_id AS actorId, rol, revision_permisos AS revisionPermisos, dispositivo_id AS dispositivoId,
      capturado_en AS capturadoEnDispositivo, sincronizado_en AS sincronizadoEnServidor,
      datos_json AS datosJson, avisos_json AS avisosJson, importacion_id AS importacionId
    FROM eventos_v2 WHERE intervencion_id = ? AND seq <= ? ORDER BY version
  `);
  const resultado: IntervencionEnCorte[] = [];
  for (const { intervencion_id } of ids.iterate({ ...rango, corte })) {
    let actual: IntervencionProyectada | undefined;
    for (const { actorId, rol, datosJson, avisosJson, ...fila } of eventos.iterate(intervencion_id, corte)) {
      const evento: EventoConfirmadoV2 = {
        ...fila, actor: { id: actorId, rol }, datos: leerDatos(datosJson, fila.importacionId), avisos: JSON.parse(avisosJson),
      };
      const proyeccion = reducirEventoV2(actual?.proyeccion, evento);
      if (!actual || evento.tipo === 'intervencion-replanificada') actual = conProyeccion(proyeccion);
      else actual.proyeccion = proyeccion;
      actualizarDetalles(actual, evento.tipo, evento.datos);
    }
    if (actual) resultado.push(paraInforme(actual));
  }
  return resultado;
}

export function leerIntervencionesAlCorte(
  db: Database.Database, corte: bigint, rango?: RangoCumplimiento, actual?: bigint,
): IntervencionEnCorte[] {
  if (rango && corte === actual) {
    const maxima = db.prepare<[], { seq: bigint | null }>('SELECT MAX(ultimo_seq) AS seq FROM proyecciones_v2')
      .safeIntegers().get()?.seq;
    if (maxima === corte) return leerActual(db, rango);
  }
  return leerHistorico(db, corte, rango);
}
