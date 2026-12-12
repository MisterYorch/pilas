import type Database from 'better-sqlite3';
import { crearVentana, esHora, inicioNocheUtc } from '../../../../../packages/dominio/src/conflictos/tiempo.js';
import { claveSistemaRiesgo } from '../../../../../packages/dominio/src/riesgo/contrato.js';
import type { ActorV2, ProyeccionV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import {
  componerTrabajo, indexarConflictos, LIMITE_TRABAJOS_TABLERO, nocheTablero, type DatosTablero,
} from '../../../../../packages/dominio/src/tablero/index.js';
import { ErrorRegistro } from '../error-registro-v2.js';

type FilaTrabajo = { id: string; inicio: string | null; estado_json: string; actualizadoEn: string; cerradoEn: string | null };
type DatoActividad = { codigo: string; empresa: string; duracionMin?: number };
type Factor = 'fallas' | 'atraso' | 'vueltas' | 'emergencia';

const claveActividad = (empresa: string, codigo: string) =>
  JSON.stringify([claveSistemaRiesgo(empresa), claveSistemaRiesgo(codigo)]);

function ventanaConfigurada(db: Database.Database) {
  const fila = db.prepare('SELECT cierre, apertura FROM noche_ventana WHERE id=1')
    .get() as { cierre: string; apertura: string } | undefined;
  if (fila && esHora(fila.cierre) && esHora(fila.apertura) && fila.cierre > fila.apertura) {
    return crearVentana(fila.cierre, fila.apertura);
  }
}

function leerEvidencia(db: Database.Database, proyecciones: ProyeccionV2[]) {
  const referencias = proyecciones.map(({ id, planResuelto: { zona, entrada } }) => ({
    id, zona: zona.codigo.trim(), sistema: entrada.sistema ? claveSistemaRiesgo(entrada.sistema) : null,
    noche: nocheTablero(entrada.inicio.fecha, entrada.inicio.hora),
  }));
  const factores = db.prepare(`
    WITH trabajos AS MATERIALIZED (
      SELECT value->>'$.id' AS id, value->>'$.zona' AS zona, value->>'$.sistema' AS sistema, value->>'$.noche' AS noche
      FROM json_each(?)
    )
    SELECT t.id, r.factor, r.valor FROM trabajos t
    JOIN riesgo r ON r.zona=t.zona AND r.sistema=t.sistema AND r.periodo_hasta = (
      SELECT MAX(periodo_hasta) FROM riesgo
      WHERE zona=r.zona AND sistema=r.sistema AND factor=r.factor AND periodo_hasta <= t.noche
    )
    UNION ALL
    SELECT t.id, 'emergencia', e.valor FROM trabajos t
    JOIN riesgo_emergencia e ON e.intervencion_id=t.id AND e.periodo_hasta = (
      SELECT MAX(periodo_hasta) FROM riesgo_emergencia WHERE intervencion_id=t.id AND periodo_hasta <= t.noche
    )
  `).all(JSON.stringify(referencias)) as { id: string; factor: Factor; valor: number }[];
  const factoresPorTrabajo = new Map<string, Partial<Record<Factor, number>>>();
  for (const { id, factor, valor } of factores) {
    const valores = factoresPorTrabajo.get(id) ?? {};
    valores[factor] = valor;
    factoresPorTrabajo.set(id, valores);
  }

  const versiones = new Set(proyecciones.filter(({ planResuelto }) => planResuelto.entrada.codigoActividad)
    .map(({ versionCatalogo }) => versionCatalogo));
  const catalogos = db.prepare(`
    SELECT version, json_extract(contenido, '$.actividades') AS actividades
    FROM catalogos_v2 WHERE version IN (SELECT value FROM json_each(?))
  `).all(JSON.stringify([...versiones])) as { version: number; actividades: string | null }[];
  const actividadesPorVersion = new Map(catalogos.map(({ version, actividades }) => {
    const lista = JSON.parse(actividades ?? '[]') as DatoActividad[];
    return [version, new Map(lista.map((item) => [claveActividad(item.empresa, item.codigo), item]))] as const;
  }));

  return ({ id, planResuelto: { entrada }, versionCatalogo }: ProyeccionV2): Pick<DatosTablero, 'riesgo' | 'duracionMin'> => {
    const { fallas, atraso, vueltas, emergencia } = factoresPorTrabajo.get(id) ?? {};
    const actividad = entrada.codigoActividad
      ? actividadesPorVersion.get(versionCatalogo)?.get(claveActividad(entrada.empresa, entrada.codigoActividad))
      : undefined;
    return {
      duracionMin: actividad?.duracionMin,
      riesgo: {
        fallasRecientes: fallas, minutosAtraso: atraso, vueltasCanceladas: vueltas,
        tocaSistemaEmergencia: emergencia === undefined ? null : Boolean(emergencia),
      },
    };
  };
}

export function consultarTrabajos(db: Database.Database, actor: ActorV2, desde: string, hasta: string) {
  const empresa = actor.rol === 'mantenedor'
    ? 'CROSS JOIN identidades_v2 i ON i.id = p.intervencion_id AND i.empresa_clave = @empresa' : '';
  const fechaPlan = "json_extract(p.estado_json, '$.planResuelto.entrada.inicio.fecha')";
  const horaInicio = "json_type(p.estado_json, '$.planResuelto.entrada.inicio.hora')";
  const horaFin = "json_type(p.estado_json, '$.planResuelto.entrada.fin.hora')";
  const conInicio = 'SELECT p.intervencion_id AS id, p.inicio_utc AS inicio, p.estado_json, p.ultimo_seq, p.estado';
  const filas = db.prepare(`
    SELECT t.id, t.inicio, t.estado_json, e.sincronizado_en AS actualizadoEn,
      CASE WHEN t.estado IN ('aprobada', 'cancelada') THEN (
        SELECT cierre.sincronizado_en FROM eventos_v2 cierre
        WHERE cierre.intervencion_id = t.id AND cierre.version <= e.version
          AND cierre.tipo = CASE t.estado WHEN 'aprobada' THEN 'aprobacion-registrada' ELSE 'intervencion-cancelada' END
        ORDER BY cierre.version DESC LIMIT 1
      ) END AS cerradoEn
    FROM (
      ${conInicio} FROM proyecciones_v2 p ${empresa}
      WHERE p.inicio_utc >= @inicio AND p.inicio_utc < @fin AND ${horaInicio} = 'text'
      UNION ALL
      ${conInicio} FROM proyecciones_v2 p ${empresa}
      WHERE p.fin_utc > @inicio AND p.inicio_utc < @inicio AND ${horaInicio} = 'text' AND ${horaFin} = 'text'
      UNION ALL
      SELECT p.intervencion_id, NULL, p.estado_json, p.ultimo_seq, p.estado
      FROM proyecciones_v2 p ${empresa}
      WHERE (p.inicio_utc IS NULL OR ${horaInicio} IS NOT 'text')
        AND ${fechaPlan} >= @desde AND ${fechaPlan} < @hasta
    ) t
    CROSS JOIN eventos_v2 e ON e.seq = t.ultimo_seq
    LIMIT @limite
  `).all({
    desde, hasta, inicio: inicioNocheUtc(desde), fin: inicioNocheUtc(hasta),
    empresa: actor.empresa ?? null, limite: LIMITE_TRABAJOS_TABLERO + 1,
  }) as FilaTrabajo[];
  if (filas.length > LIMITE_TRABAJOS_TABLERO) {
    throw new ErrorRegistro(413, 'LIMITE_EXCEDIDO',
      `El tablero admite hasta ${LIMITE_TRABAJOS_TABLERO} trabajos por consulta. Reduce el rango.`);
  }
  filas.sort((a, b) => {
    const inicioA = a.inicio ?? '\uffff';
    const inicioB = b.inicio ?? '\uffff';
    if (inicioA !== inicioB) return inicioA < inicioB ? -1 : 1;
    return a.id < b.id ? -1 : a.id === b.id ? 0 : 1;
  });
  const proyecciones = filas.map(({ estado_json }) => JSON.parse(estado_json) as ProyeccionV2);
  const ventana = ventanaConfigurada(db);
  const conflictos = indexarConflictos(proyecciones, ventana);
  const evidenciaDe = leerEvidencia(db, proyecciones);
  return proyecciones.map((proyeccion, indice) => {
    const { actualizadoEn, cerradoEn } = filas[indice]!;
    const trabajo = componerTrabajo(proyeccion, actor, {
      actualizadoEn, ventana, conflictos: conflictos.get(proyeccion.id), ...evidenciaDe(proyeccion),
    });
    return cerradoEn ? { ...trabajo, cerradoEn } : trabajo;
  });
}
