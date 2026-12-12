import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { LlamadaIA, SugerenciaIA } from '../../../../../packages/dominio/src/ia/contrato.js';
import { ErrorRegistro } from '../error-registro-v2.js';
import { avisarCambioConfirmado } from '../flujo.js';
import { leerIntervencion, registrar, resolverSesion } from '../registro-v2.js';
import { validarChoque, type ChoqueIA, type ContextoIA, type NuevaSugerencia } from './consultas.js';
import { actorIA, cabecerasSesion, type IdentidadIA, type SesionIA } from './credenciales.js';

type FilaSugerencia = {
  id: string; tipo: SugerenciaIA['tipo']; trabajo_id: string; otros_ids: string;
  texto: string; choque_json: string | null; actor: string; actor_id: string;
  creada_en: string; estado: SugerenciaIA['estado']; revisada_por: string | null; revisada_en: string | null;
};

export const MAX_PENDIENTES_EMPRESA = 200;

export function registrarLlamada(
  db: Database.Database, { sesion, credencial }: IdentidadIA,
  herramienta: string, parametros: string, resultado: LlamadaIA['resultado'], codigo: string | null = null,
) {
  return db.prepare(`INSERT INTO auditoria_v2
    (fecha_utc,actor_id,rol,peticion_id,accion,resultado,codigo,actor_mostrado,parametros_resumen,credencial_ia_id)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(new Date().toISOString(), sesion.actor.id, sesion.actor.rol, randomUUID(), herramienta, resultado, codigo,
      actorIA(sesion), parametros, credencial.id).lastInsertRowid;
}

export function ultimasLlamadas(db: Database.Database, sesion: SesionIA) {
  return db.prepare<[string, string, string | null], LlamadaIA>(`
    SELECT a.id, a.actor_mostrado AS actor, a.accion AS herramienta, a.parametros_resumen AS parametros,
      a.resultado, a.codigo, a.fecha_utc AS hora
    FROM auditoria_v2 a JOIN credenciales_ia c ON c.id=a.credencial_ia_id
    WHERE a.actor_id=? AND c.revision=? AND c.usuario IS ? ORDER BY a.id DESC LIMIT 20
  `).all(sesion.actor.id, sesion.revisionPermisos, sesion.usuario);
}

export function guardarSugerencia(
  db: Database.Database, identidad: IdentidadIA, propuesta: NuevaSugerencia, herramienta: string, parametros: string,
) {
  return db.transaction(() => {
    for (const id of [propuesta.trabajoId, ...propuesta.otrosIds]) leerIntervencion(db, identidad.sesion, id);
    const trabajo = propuesta.trabajoId;
    const choque = propuesta.choque ? JSON.stringify(propuesta.choque) : null;
    const previa = db.prepare(`SELECT id FROM sugerencias_ia
      WHERE credencial_id=? AND tipo=? AND trabajo_id=? AND texto=? AND choque_json IS ? AND estado='pendiente'`)
      .pluck().get(identidad.credencial.id, propuesta.tipo, trabajo, propuesta.texto, choque) as string | undefined;
    const auditoriaId = registrarLlamada(db, identidad, herramienta, parametros, 'aceptado');
    if (previa) return { id: previa, estado: 'pendiente', trabajo, repetida: true };
    // El tope es por empresa de la clave: una empresa no puede llenar la cola de revisión de las demás.
    const pendientes = db.prepare(`SELECT COUNT(*) FROM sugerencias_ia s JOIN credenciales_ia c ON c.id=s.credencial_id
      WHERE s.estado='pendiente' AND c.empresa IS ?`).pluck().get(identidad.credencial.empresa) as number;
    if (pendientes >= MAX_PENDIENTES_EMPRESA) {
      throw new ErrorRegistro(409, 'REVISION_PENDIENTE', 'Tu empresa tiene demasiadas sugerencias pendientes. Pide una revisión en Pilas.');
    }
    const id = randomUUID();
    db.prepare(`INSERT INTO sugerencias_ia
      (id,auditoria_id,credencial_id,tipo,trabajo_id,otros_ids,texto,choque_json,creada_en) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(id, auditoriaId, identidad.credencial.id, propuesta.tipo, trabajo, JSON.stringify(propuesta.otrosIds),
        propuesta.texto, choque, new Date().toISOString());
    return { id, estado: 'pendiente', trabajo, actor: actorIA(identidad.sesion) };
  }).immediate();
}

const camposSugerencia = 's.*, c.actor_id, a.actor_mostrado AS actor';
const desdeSugerencias = `FROM sugerencias_ia s JOIN credenciales_ia c ON c.id=s.credencial_id
  JOIN auditoria_v2 a ON a.id=s.auditoria_id`;
const alcance = `(@rol='supervisor' OR (c.actor_id=@actor AND c.usuario IS @usuario))
  AND (@rol<>'mantenedor' OR (@empresa=c.empresa AND EXISTS (
    SELECT 1 FROM identidades_v2 i WHERE i.id=s.trabajo_id AND i.empresa_clave=@empresa
  )))`;

function alcanceDe({ actor, usuario }: SesionIA) {
  return { rol: actor.rol, actor: actor.id, empresa: actor.empresa ?? null, usuario };
}

export function trabajosConSugerencias(db: Database.Database, sesion: SesionIA) {
  return db.prepare<ReturnType<typeof alcanceDe>, string>(`
    SELECT DISTINCT s.trabajo_id FROM sugerencias_ia s JOIN credenciales_ia c ON c.id=s.credencial_id
    WHERE s.estado='pendiente' AND ${alcance}
  `).pluck().all(alcanceDe(sesion));
}

function verTrabajo(db: Database.Database, sesion: SesionIA, id: string) {
  const { planResuelto: { entrada } } = leerIntervencion(db, sesion, id);
  return { id, titulo: entrada.descripcion || entrada.numeroIot || entrada.numeroOrden || id };
}

function exponerSugerencia(db: Database.Database, sesion: SesionIA, fila: FilaSugerencia): SugerenciaIA {
  return {
    id: fila.id, tipo: fila.tipo, trabajoId: fila.trabajo_id, trabajo: verTrabajo(db, sesion, fila.trabajo_id).titulo,
    otrosTrabajos: (JSON.parse(fila.otros_ids) as string[]).map((id) => verTrabajo(db, sesion, id)),
    texto: fila.texto, actor: fila.actor, creadaEn: fila.creada_en,
    estado: fila.estado, revisadaPor: fila.revisada_por, revisadaEn: fila.revisada_en,
  };
}

export function sugerencias(db: Database.Database, sesion: SesionIA) {
  return db.prepare<ReturnType<typeof alcanceDe>, FilaSugerencia>(`
    SELECT ${camposSugerencia} ${desdeSugerencias} WHERE ${alcance}
    ORDER BY (s.estado='pendiente') DESC, COALESCE(s.revisada_en,s.creada_en) DESC, s.id LIMIT 220
  `).all(alcanceDe(sesion)).map((fila) => exponerSugerencia(db, sesion, fila));
}

type Decision = 'aceptada' | 'descartada';

export async function revisarSugerencia(ctx: ContextoIA, id: string, decision: Decision) {
  const { db, sesion } = ctx;
  const consultarFila = () => {
    const fila = db.prepare<{ id: string } & ReturnType<typeof alcanceDe>, FilaSugerencia>(`
      SELECT ${camposSugerencia} ${desdeSugerencias} WHERE s.id=@id AND ${alcance}
    `).get({ id, ...alcanceDe(sesion) });
    if (!fila) throw new ErrorRegistro(404, 'NO_ENCONTRADA', 'No se encontró la sugerencia de esta sesión.');
    if (fila.tipo === 'prioridad' && sesion.actor.rol !== 'supervisor') {
      throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'La revisión de prioridades corresponde al Supervisor.');
    }
    if (fila.estado !== 'pendiente' && fila.estado !== decision) {
      throw new ErrorRegistro(409, 'YA_REVISADA', 'Otra persona ya revisó la sugerencia.');
    }
    return fila;
  };
  const previa = consultarFila();
  if (previa.estado === 'pendiente' && decision === 'aceptada' && previa.choque_json) {
    await validarChoque(ctx, JSON.parse(previa.choque_json) as ChoqueIA, previa.trabajo_id);
  }

  const huboComentario = db.transaction(() => {
    const actual = consultarFila();
    if (actual.estado === decision) return false;
    const humana = resolverSesion(db, cabecerasSesion(sesion));
    const ahora = new Date().toISOString();
    let comentario = false;
    if (decision === 'aceptada') {
      const trabajo = leerIntervencion(db, humana, actual.trabajo_id);
      const frase = actual.tipo === 'prioridad' ? 'Prioridad de revisión aceptada · revisar primero este trabajo' : 'Sugerencia de nota aceptada';
      registrar(db, humana, {
        id, dispositivoId: randomUUID(), intervencionId: trabajo.id, versionBase: trabajo.version,
        capturadoEnDispositivo: ahora, tipo: 'comentario-agregado',
        datos: { texto: `${frase} (${actual.actor}). ${actual.texto}` },
      });
      comentario = true;
    }
    db.prepare('UPDATE sugerencias_ia SET estado=?, revisada_por=?, revisada_en=? WHERE id=?')
      .run(decision, humana.actor.id, ahora, id);
    db.prepare(`INSERT INTO auditoria_v2 (fecha_utc,actor_id,rol,peticion_id,accion,objetivo,resultado)
      VALUES (?,?,?,?,?,?,'aceptado')`).run(ahora, humana.actor.id, humana.actor.rol, randomUUID(), decision === 'aceptada' ? 'aceptar-sugerencia-ia' : 'descartar-sugerencia-ia', id);
    return comentario;
  }).immediate();
  if (huboComentario) avisarCambioConfirmado(db);
  return exponerSugerencia(db, sesion, consultarFila());
}
