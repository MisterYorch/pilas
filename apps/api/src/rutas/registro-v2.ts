import type Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ItemChecklistSchema, ZonaSchema } from '@compufest/dominio';
import { claveActividad, claveCatalogo as clave, ItemChecklistCatalogoSchema } from '@compufest/dominio/importacion';
import type {
  AckV2, ActorV2, CatalogoPlanificacion, EventoConfirmadoV2, EventoPropuestoV2, PaginaV2, PlanEntradaV2,
  ProyeccionV2, SesionV2,
} from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import { reducirEventoV2 } from '../../../../packages/dominio/src/sincronizacion/proyeccion.js';
import { conRequisitosDeSeguridad } from '../../../../packages/dominio/src/inspeccion/index.js';
import { decidirEvento, evaluarAprobacion } from './guardas-v2.js';
import { ErrorRegistro } from './error-registro-v2.js';
import { leerActividadesCatalogo, puntosDeActividad } from './catalogo-actividades.js';
import { evidenciaIntegra } from './inspeccion-evidencias.js';

type FilaActor = Omit<ActorV2, 'empresa'> & { empresa: string | null };
type ContextoSesion = Pick<SesionV2, 'servidorId' | 'revisionPermisos' | 'actor'>;

function actorDe({ empresa, ...actor }: FilaActor): ActorV2 {
  return empresa === null ? actor : { ...actor, empresa };
}

function validarSesion(
  headers: Headers, actor: ActorV2 | undefined, servidorId: string, revisionPermisos: string, exigirContexto: boolean,
): ContextoSesion {
  if (!actor) throw new ErrorRegistro(401, 'ACTOR_NO_RECONOCIDO', 'Selecciona un actor de la sesión simulada.');
  if (exigirContexto && (servidorId !== headers.get('X-Servidor-Id') || revisionPermisos !== headers.get('X-Revision-Permisos'))) {
    throw new ErrorRegistro(409, 'CONTEXTO_CAMBIO', 'Recarga la sesión y revisa las capturas guardadas en el contexto anterior.');
  }
  return { servidorId, revisionPermisos, actor };
}

export function resolverSesion(db: Database.Database, headers: Headers, exigirContexto = true): SesionV2 {
  const metadatos = db.prepare("SELECT clave, valor FROM meta_v2 WHERE clave IN ('servidorId','revisionPermisos')")
    .all() as Array<{ clave: string; valor: string }>;
  const { servidorId, revisionPermisos } = Object.fromEntries(metadatos.map(({ clave, valor }) => [clave, valor]));
  const actores = db.prepare<[], FilaActor>('SELECT id, rol, empresa_clave AS empresa FROM actores_v2 ORDER BY id').all().map(actorDe);
  const actor = actores.find(({ id }) => id === headers.get('X-Actor-Id'));
  return { ...validarSesion(headers, actor, servidorId!, revisionPermisos!, exigirContexto), modo: 'simulado', actores };
}

function prepararContextoSesion(db: Database.Database) {
  return db.prepare<[string | null], FilaActor & Omit<ContextoSesion, 'actor'>>(`
    SELECT id, rol, empresa_clave AS empresa,
      (SELECT valor FROM meta_v2 WHERE clave='servidorId') AS servidorId,
      (SELECT valor FROM meta_v2 WHERE clave='revisionPermisos') AS revisionPermisos
    FROM actores_v2 WHERE id=?
  `);
}

const contextosSesion = new WeakMap<Database.Database, ReturnType<typeof prepararContextoSesion>>();

export function resolverContextoSesion(db: Database.Database, headers: Headers): ContextoSesion {
  let consulta = contextosSesion.get(db);
  if (!consulta) {
    consulta = prepararContextoSesion(db);
    contextosSesion.set(db, consulta);
  }
  const fila = consulta.get(headers.get('X-Actor-Id'));
  if (!fila) return validarSesion(headers, undefined, '', '', true);
  const { servidorId, revisionPermisos, ...actor } = fila;
  return validarSesion(headers, actorDe(actor), servidorId, revisionPermisos, true);
}

const columnasEvento = `
  e.id, CAST(e.seq AS TEXT) AS seq, e.esquema, e.intervencion_id AS intervencionId, e.version,
  e.dispositivo_id AS dispositivoId, e.capturado_en AS capturadoEnDispositivo,
  e.sincronizado_en AS sincronizadoEnServidor, e.tipo, e.datos_json, e.actor_id, e.rol,
  e.revision_permisos AS revisionPermisos, e.avisos_json, e.importacion_id AS importacionId`;

type FilaEvento = Omit<EventoConfirmadoV2, 'datos' | 'actor' | 'avisos'> & {
  datos_json: string; actor_id: string; rol: ActorV2['rol']; avisos_json: string;
};

function confirmado({ actor_id, rol, datos_json, avisos_json, ...fila }: FilaEvento): EventoConfirmadoV2 {
  const datos: EventoConfirmadoV2['datos'] = JSON.parse(datos_json);
  if (fila.tipo === 'intervencion-planificada' || fila.tipo === 'intervencion-replanificada') {
    const { plan, planResuelto } = datos;
    normalizarEntrada(plan);
    if (planResuelto && typeof planResuelto === 'object' && !Array.isArray(planResuelto)) {
      normalizarEntrada(planResuelto.entrada);
    }
  }
  return { ...fila, datos, actor: { id: actor_id, rol }, avisos: JSON.parse(avisos_json) };
}

function normalizarEntrada(entrada: EventoConfirmadoV2['datos'][string] | undefined) {
  if (entrada && typeof entrada === 'object' && !Array.isArray(entrada) && typeof entrada.zonasEstacion === 'string') {
    entrada.zonasEstacion = [entrada.zonasEstacion];
  }
}

function proyeccionDe(json: string): ProyeccionV2 {
  const proyeccion = JSON.parse(json) as ProyeccionV2;
  normalizarEntrada(proyeccion.planResuelto.entrada);
  return proyeccion;
}

function filtrarEvaluacion(
  db: Database.Database,
  actor: ActorV2,
  evaluacion: ProyeccionV2['evaluacionUltima'],
): ProyeccionV2['evaluacionUltima'] {
  if (!evaluacion || !actor.empresa) return evaluacion;
  const visible = db.prepare('SELECT 1 FROM identidades_v2 WHERE id=? AND empresa_clave=?');
  return {
    ...evaluacion,
    decisiones: evaluacion.decisiones.map((decision) => ({
      reglaId: decision.reglaId, severidad: decision.severidad, decision: decision.decision, parametros: decision.parametros,
      explicacion: 'Resultado de la regla para una intervención de tu empresa.',
      intervencionIds: decision.intervencionIds.filter((id) => !!visible.get(id, actor.empresa)),
    })),
  };
}

export function leerCambios(
  db: Database.Database, { actor }: SesionV2,
  { despues, hasta, limite }: { despues: string; hasta?: string; limite: number },
): PaginaV2 {
  return db.transaction(() => {
    const { maximo } = db.prepare('SELECT CAST(COALESCE(MAX(seq), 0) AS TEXT) AS maximo FROM eventos_v2').get() as { maximo: string };
    const corte = hasta ?? maximo;
    if (BigInt(despues) > BigInt(corte) || BigInt(corte) > BigInt(maximo)) {
      throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'El cursor queda fuera del corte del registro.');
    }
    const filtro = actor.empresa === undefined ? '' : 'AND i.empresa_clave = @empresa';
    const filas = db.prepare(`
      SELECT ${columnasEvento} FROM eventos_v2 e JOIN identidades_v2 i ON i.id=e.intervencion_id
      WHERE e.seq > @despues AND e.seq <= @hasta ${filtro}
      ORDER BY e.seq LIMIT @limite`)
      .all({ despues: BigInt(despues), hasta: BigInt(corte), empresa: actor.empresa ?? null, limite: limite + 1 }) as FilaEvento[];
    const eventos = filas.slice(0, limite).map((fila) => {
      const evento = confirmado(fila);
      if (evento.tipo === 'aprobacion-registrada' && actor.empresa) {
        const evaluacion = evento.datos.evaluacion as unknown as ProyeccionV2['evaluacionUltima'];
        evento.datos.evaluacion = z.json().parse(filtrarEvaluacion(db, actor, evaluacion));
      }
      return evento;
    });
    const hayMas = filas.length > limite;
    return { eventos, hasta: corte, siguiente: hayMas ? eventos.at(-1)!.seq : corte, hayMas };
  })();
}

function noEncontrado(): never {
  throw new ErrorRegistro(404, 'NO_ENCONTRADO', 'No se encontró la intervención.');
}

function buscarIntervencion(db: Database.Database, id: string) {
  return db.prepare(`
    SELECT i.empresa_clave AS empresa, p.estado_json AS estado
    FROM identidades_v2 i LEFT JOIN proyecciones_v2 p ON p.intervencion_id = i.id
    WHERE i.id = ?`).get(id) as { empresa: string; estado: string | null } | undefined;
}

function intervencionVisible(db: Database.Database, actor: ActorV2, id: string) {
  const fila = buscarIntervencion(db, id);
  if (!fila?.estado || (actor.rol === 'mantenedor' && actor.empresa !== fila.empresa)) noEncontrado();
  return { empresa: fila.empresa, estado: fila.estado };
}

export function leerIntervencion(db: Database.Database, { actor }: SesionV2, id: string): ProyeccionV2 {
  const proyeccion = proyeccionDe(intervencionVisible(db, actor, id).estado);
  return { ...proyeccion, evaluacionUltima: filtrarEvaluacion(db, actor, proyeccion.evaluacionUltima) };
}

export function leerHistorialIntervencion(db: Database.Database, { actor }: SesionV2, id: string) {
  const { estado } = intervencionVisible(db, actor, id);
  const { empresa } = proyeccionDe(estado).planResuelto.entrada;
  const filas = db.prepare(`
    SELECT ${columnasEvento}
    FROM eventos_v2 e WHERE e.intervencion_id=?
    ORDER BY e.sincronizado_en, e.seq
  `).all(id) as FilaEvento[];
  return { empresa, eventos: filas.map(confirmado) };
}

const existeTabla = (db: Database.Database, tabla: string) => !!db
  .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(tabla);

const CatalogoSync = z.looseObject({
  zonas: z.array(ZonaSchema),
  actividades: z.array(z.unknown()).default([]),
  checklist: z.array(ItemChecklistCatalogoSchema).default([]),
});

function ultimoCatalogo(db: Database.Database) {
  return existeTabla(db, 'catalogos_v2')
    ? db.prepare('SELECT version, contenido FROM catalogos_v2 ORDER BY version DESC LIMIT 1').get() as
      { version: number; contenido: string } | undefined
    : undefined;
}

export function leerCatalogoPlanificacion(db: Database.Database, actor: ActorV2): CatalogoPlanificacion {
  if (actor.rol !== 'supervisor') {
    throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'El catálogo de planificación corresponde al supervisor.');
  }
  const fila = ultimoCatalogo(db);
  if (!fila) return { zonas: [], actividades: [] };
  const catalogo = CatalogoSync.parse(JSON.parse(fila.contenido));
  const actividades = [...leerActividadesCatalogo(catalogo.actividades).porClave.values()].flatMap((actividad) =>
    actividad ? [{ codigo: actividad.codigo, empresa: actividad.empresa, sistema: actividad.sistema, descripcion: actividad.descripcion }] : []);
  return { zonas: catalogo.zonas.map(({ codigo, nombre }) => ({ codigo, nombre })), actividades };
}

function resolverPlan(db: Database.Database, entrada: PlanEntradaV2) {
  const fila = ultimoCatalogo(db);
  if (!fila) {
    throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'Importa el catálogo antes de planificar: la zona no consta.');
  }
  const catalogo = CatalogoSync.parse(JSON.parse(fila.contenido));
  const zona = catalogo.zonas.find(({ codigo }) => clave(codigo) === clave(entrada.zona));
  if (!zona) throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'La zona no consta en el catálogo.');
  let checklist: z.infer<typeof ItemChecklistSchema>[] = [];
  if (entrada.codigoActividad !== undefined) {
    const key = claveActividad(entrada.empresa, entrada.codigoActividad);
    const indice = leerActividadesCatalogo(catalogo.actividades);
    const actividad = indice.porClave.get(key);
    if (!actividad) {
      throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'El código debe identificar una actividad de la empresa de la intervención.');
    }
    const propios = puntosDeActividad(indice, catalogo.checklist, key);
    checklist = conRequisitosDeSeguridad(actividad, propios);
  }
  const supuestos: string[] = [];
  const inicioUtc = entrada.inicio.hora
    ? new Date(`${entrada.inicio.fecha}T${entrada.inicio.hora}:00-05:00`).toISOString()
    : null;
  if (!inicioUtc) supuestos.push('Hora de inicio no consta.');
  let finUtc = null;
  if (entrada.fin?.fecha && entrada.fin.hora) {
    finUtc = new Date(`${entrada.fin.fecha}T${entrada.fin.hora}:00-05:00`).toISOString();
    if (inicioUtc && finUtc <= inicioUtc) throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'El fin debe ser posterior al inicio.');
  } else {
    supuestos.push(entrada.fin?.hora ? 'Fecha de fin pendiente de confirmar.' : 'Hora de fin no consta.');
  }
  return { planResuelto: { entrada, zona, inicioUtc, finUtc, supuestos }, checklist, versionCatalogo: fila.version };
}

function guardarAlias(db: Database.Database, empresa: string, id: string, plan: PlanEntradaV2) {
  const ver = db.prepare('SELECT intervencion_id FROM alias_v2 WHERE empresa_clave=? AND tipo=? AND valor=?');
  const insertar = db.prepare('INSERT INTO alias_v2 (empresa_clave,tipo,valor,intervencion_id) VALUES (?,?,?,?)');
  for (const [tipo, alias] of [['orden', plan.numeroOrden], ['iot', plan.numeroIot]] as const) {
    if (alias === undefined) continue;
    const valor = clave(alias);
    const anterior = ver.get(empresa, tipo, valor) as { intervencion_id: string } | undefined;
    if (!anterior) insertar.run(empresa, tipo, valor, id);
    else if (anterior.intervencion_id !== id) throw new ErrorRegistro(409, 'ALIAS_EN_USO', 'El alias ya está asignado.', { tipo });
  }
}

function jsonCanonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(jsonCanonico).join(',')}]`;
  if (valor && typeof valor === 'object') {
    return `{${Object.entries(valor).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([k, v]) => `${JSON.stringify(k)}:${jsonCanonico(v)}`).join(',')}}`;
  }
  return JSON.stringify(valor);
}

function comprobarEvidencias(
  db: Database.Database,
  propuesta: EventoPropuestoV2,
  actor: ActorV2,
  anterior: ProyeccionV2 | undefined,
) {
  const evidenciaDirecta = 'evidencias' in propuesta.datos ? propuesta.datos.evidencias ?? [] : [];
  if (evidenciaDirecta.length > 0) {
    const subida = existeTabla(db, 'subidas_v2') && existeTabla(db, 'evidencias_evento_v2') && db
      .prepare('SELECT 1 FROM subidas_v2 WHERE intervencion_id=? AND sha256=? AND actor_id=?');
    const pendientes = evidenciaDirecta.filter((hash) => !subida || !subida.get(propuesta.intervencionId, hash, actor.id));
    if (pendientes.length > 0) {
      throw new ErrorRegistro(409, 'EVIDENCIA_PENDIENTE', 'Sube la evidencia antes de enviar la captura.', { sha256: pendientes });
    }
  }

  let idReferencia: string | undefined;
  if (propuesta.tipo === 'hallazgo-cerrado') idReferencia = propuesta.datos.correccionEventoId;
  if (propuesta.tipo === 'aprobacion-registrada') {
    idReferencia = anterior?.custodia.find(({ tipo }) => tipo === 'entrega-registrada')?.eventoId;
  }
  if (idReferencia) {
    const filas = existeTabla(db, 'evidencias_evento_v2') && existeTabla(db, 'blobs_v2')
      ? db.prepare(`
        SELECT b.sha256, b.bytes FROM evidencias_evento_v2 ee
        JOIN eventos_v2 e ON e.seq = ee.evento_seq JOIN blobs_v2 b ON b.sha256 = ee.sha256
        WHERE e.id = ?`).all(idReferencia) as Array<{ sha256: string; bytes: number }>
      : [];
    if (!filas.length || filas.some(({ sha256, bytes }) => !evidenciaIntegra(sha256, bytes))) {
      throw new ErrorRegistro(503, 'EVIDENCIA_DANADA', 'La evidencia definitiva requiere revisión.');
    }
  }
  return evidenciaDirecta;
}

export function registrar(
  db: Database.Database,
  sesion: SesionV2,
  propuesta: EventoPropuestoV2,
  peticionId = randomUUID(),
): AckV2 {
  const headers = new Headers({
    'X-Actor-Id': sesion.actor.id, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos,
  });
  const transaccion = db.transaction(() => {
    const { actor, revisionPermisos } = resolverSesion(db, headers);
    const objetivo = buscarIntervencion(db, propuesta.intervencionId);
    const alta = propuesta.tipo === 'intervencion-planificada';
    if ((!objetivo?.estado && !alta) || (objetivo && actor.rol === 'mantenedor' && actor.empresa !== objetivo.empresa)) noEncontrado();
    const huella = createHash('sha256').update(jsonCanonico([actor.id, actor.rol, propuesta])).digest('hex');
    const previo = db.prepare(`SELECT ${columnasEvento}, e.huella_solicitud FROM eventos_v2 e WHERE e.id=?`)
      .get(propuesta.id) as (FilaEvento & { huella_solicitud: string }) | undefined;
    if (previo) {
      if (actor.empresa && buscarIntervencion(db, previo.intervencionId)?.empresa !== actor.empresa) noEncontrado();
      const { huella_solicitud, ...evento } = previo;
      if (huella_solicitud === huella && evento.actor_id === actor.id && evento.intervencionId === propuesta.intervencionId) {
        return { duplicado: true, evento: confirmado(evento) };
      }
      throw new ErrorRegistro(409, 'ID_REUTILIZADO', 'El identificador ya se usó para otra operación.');
    }
    const anterior = objetivo?.estado ? proyeccionDe(objetivo.estado) : undefined;
    const versionBase = anterior?.version ?? 0;
    const comentario = propuesta.tipo === 'comentario-agregado';
    const baseValida = comentario ? propuesta.versionBase <= versionBase : propuesta.versionBase === versionBase;
    if (!baseValida || (alta && objetivo)) {
      throw new ErrorRegistro(409, 'VERSION_DESACTUALIZADA', 'La intervención cambió. Revisa la versión actual.', {
        intervencionId: propuesta.intervencionId, versionActual: versionBase, ultimoSeq: anterior?.ultimoSeq ?? '0',
      });
    }

    decidirEvento(db, actor, propuesta, anterior);
    const evidencias = comprobarEvidencias(db, propuesta, actor, anterior);
    let datos: EventoConfirmadoV2['datos'] = propuesta.datos;
    if (propuesta.tipo === 'intervencion-planificada' || propuesta.tipo === 'intervencion-replanificada') {
      const { plan } = propuesta.datos;
      const empresa = clave(plan.empresa);
      if (alta) db.prepare('INSERT INTO identidades_v2 (id, empresa_clave) VALUES (?,?)').run(propuesta.intervencionId, empresa);
      if (objetivo && objetivo.empresa !== empresa) {
        throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'La empresa de una intervención no cambia.');
      }
      guardarAlias(db, empresa, propuesta.intervencionId, plan);
      const resuelto = resolverPlan(db, plan);
      datos = z.record(z.string(), z.json()).parse({ ...datos, ...resuelto });
    }
    if (anterior && propuesta.tipo === 'aprobacion-registrada') {
      // El evaluador también consulta las proyecciones vecinas. Actualiza su formato
      // en la misma transacción sin tocar los eventos originales.
      db.prepare(`
        UPDATE proyecciones_v2
        SET estado_json = json_set(estado_json, '$.planResuelto.entrada.zonasEstacion',
          json_array(json_extract(estado_json, '$.planResuelto.entrada.zonasEstacion')))
        WHERE json_type(estado_json, '$.planResuelto.entrada.zonasEstacion') = 'text'
      `).run();
      datos = { ...datos, evaluacion: z.json().parse(evaluarAprobacion(db, anterior)) };
    }
    const ahora = new Date();
    const sincronizadoEnServidor = ahora.toISOString();
    const avisos = Math.abs(ahora.getTime() - Date.parse(propuesta.capturadoEnDispositivo)) > 86_400_000
      ? ['RELOJ_DESFASADO']
      : [];
    if (propuesta.tipo === 'entrega-registrada' && anterior?.estado === 'planificada') {
      avisos.push('INICIO_NO_REGISTRADO');
    }
    const version = (anterior?.versionRegistro ?? versionBase) + 1;
    const versionOperativa = comentario ? versionBase : versionBase + 1;
    if (version !== versionOperativa) datos = { ...datos, versionOperativa };
    const { seq } = db.prepare(`
      INSERT INTO eventos_v2 (id, intervencion_id, version, esquema, tipo, actor_id, rol, revision_permisos,
        dispositivo_id, capturado_en, sincronizado_en, huella_solicitud, datos_json, avisos_json, importacion_id)
      VALUES (?,?,?,2,?,?,?,?,?,?,?,?,?,?,NULL) RETURNING CAST(seq AS TEXT) AS seq`)
      .get(propuesta.id, propuesta.intervencionId, version, propuesta.tipo, actor.id, actor.rol, revisionPermisos,
        propuesta.dispositivoId, propuesta.capturadoEnDispositivo, sincronizadoEnServidor, huella,
        JSON.stringify(datos), JSON.stringify(avisos)) as { seq: string };
    const { id, intervencionId, dispositivoId, capturadoEnDispositivo, tipo } = propuesta;
    const evento: EventoConfirmadoV2 = {
      id, intervencionId, dispositivoId, capturadoEnDispositivo, tipo, seq, version, esquema: 2,
      sincronizadoEnServidor, datos, actor: { id: actor.id, rol: actor.rol }, revisionPermisos, avisos, importacionId: null,
    };
    if (evidencias.length > 0) {
      const vincular = db.prepare('INSERT INTO evidencias_evento_v2 (evento_seq, sha256) VALUES (?,?)');
      for (const hash of evidencias) vincular.run(BigInt(seq), hash);
    }
    const estado = reducirEventoV2(anterior, evento);
    const { inicioUtc, finUtc, zona, entrada: planEntrada } = estado.planResuelto;
    db.prepare(`
      INSERT INTO proyecciones_v2 (intervencion_id, version, ultimo_seq, catalogo_version, inicio_utc, fin_utc,
        zona, sistema_clave, estado, estado_json) VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(intervencion_id) DO UPDATE SET version=excluded.version, ultimo_seq=excluded.ultimo_seq,
        catalogo_version=excluded.catalogo_version, inicio_utc=excluded.inicio_utc, fin_utc=excluded.fin_utc,
        zona=excluded.zona, sistema_clave=excluded.sistema_clave, estado=excluded.estado, estado_json=excluded.estado_json`)
      .run(intervencionId, version, BigInt(seq), estado.versionCatalogo, inicioUtc, finUtc, zona.codigo,
        planEntrada.sistema === undefined ? null : clave(planEntrada.sistema), estado.estado, JSON.stringify(estado));
    db.prepare(`
      INSERT INTO auditoria_v2 (fecha_utc, actor_id, rol, peticion_id, accion, objetivo, resultado, evento_seq)
      VALUES (?,?,?,?,?,?,'aceptado',?)`).run(sincronizadoEnServidor, actor.id, actor.rol, peticionId, tipo, intervencionId, BigInt(seq));
    return { duplicado: false, evento };
  });

  try {
    return transaccion.immediate();
  } catch (error) {
    if (error instanceof ErrorRegistro) error.peticionId = peticionId;
    if (error instanceof ErrorRegistro && [403, 404, 409, 422].includes(error.status)) {
      db.prepare(`
        INSERT INTO auditoria_v2 (fecha_utc, actor_id, rol, peticion_id, accion, objetivo, resultado, codigo)
        VALUES (?,(SELECT id FROM actores_v2 WHERE id=?),?,?,?,?,'denegado',?)`)
        .run(new Date().toISOString(), sesion.actor.id, sesion.actor.rol, peticionId, propuesta.tipo,
          error.status === 404 ? null : propuesta.intervencionId, error.codigo);
    }
    throw error;
  }
}
