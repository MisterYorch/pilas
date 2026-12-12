import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { CredencialIA } from '../../../../../packages/dominio/src/ia/contrato.js';
import { ErrorRegistro } from '../error-registro-v2.js';
import { resolverSesion } from '../registro-v2.js';

export type UsuarioDeActor = (actorId: string) => string | null | undefined;
export type SesionIA = ReturnType<typeof resolverSesion> & { usuario: string | null };

export function resolverSesionIA(db: Database.Database, headers: Headers, usuarioDe: UsuarioDeActor): SesionIA {
  const sesion = resolverSesion(db, headers);
  const usuario = usuarioDe(sesion.actor.id);
  if (usuario === undefined) throw new ErrorRegistro(401, 'CUENTA_NO_DISPONIBLE', 'El actor no tiene una cuenta activa en Pilas.');
  return { ...sesion, usuario };
}
type FilaCredencial = {
  id: string; actor_id: string; rol: string; empresa: string | null; revision: string; propuestas: number;
  nombre: string; creada_en: string; usuario: string | null;
};

const MAX_CREDENCIALES = 5;
const MAX_LLAMADAS_MINUTO = 30;
const huella = (token: string) => createHash('sha256').update(token).digest('hex');
export const actorIA = (sesion: SesionIA) => `IA de ${sesion.usuario ?? sesion.actor.id}`;

export function cabecerasSesion({ actor, servidorId, revisionPermisos }: SesionIA) {
  return new Headers({
    'X-Actor-Id': actor.id, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos,
  });
}

function publica(fila: FilaCredencial): CredencialIA {
  return { id: fila.id, nombre: fila.nombre, permitePropuestas: !!fila.propuestas, creadaEn: fila.creada_en };
}

export function credenciales(db: Database.Database, sesion: SesionIA) {
  return db.prepare<[string, string, string | null], FilaCredencial>(
    'SELECT * FROM credenciales_ia WHERE actor_id=? AND revision=? AND usuario IS ? AND revocada_en IS NULL ORDER BY creada_en DESC',
  ).all(sesion.actor.id, sesion.revisionPermisos, sesion.usuario).map(publica);
}

export function crearCredencial(db: Database.Database, sesion: SesionIA, nombre: string, propuestas: boolean) {
  return db.transaction(() => {
    if (credenciales(db, sesion).length >= MAX_CREDENCIALES) {
      throw new ErrorRegistro(409, 'LIMITE_CREDENCIALES', 'Revoca una clave antes de crear otra. Puedes tener hasta cinco activas.');
    }
    const token = `pilas_${randomBytes(32).toString('base64url')}`;
    const { actor, revisionPermisos } = sesion;
    const id = randomUUID();
    const creadaEn = new Date().toISOString();
    db.prepare(`INSERT INTO credenciales_ia
      (id,huella,actor_id,rol,empresa,revision,nombre,propuestas,creada_en,usuario) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(id, huella(token), actor.id, actor.rol, actor.empresa ?? null, revisionPermisos, nombre, Number(propuestas), creadaEn, sesion.usuario);
    return { token, credencial: { id, nombre, permitePropuestas: propuestas, creadaEn } satisfies CredencialIA };
  }).immediate();
}

export function revocarCredencial(db: Database.Database, sesion: SesionIA, id: string) {
  const cambio = db.prepare(`UPDATE credenciales_ia SET revocada_en=COALESCE(revocada_en, ?)
    WHERE id=? AND actor_id=? AND revision=? AND usuario IS ?`)
    .run(new Date().toISOString(), id, sesion.actor.id, sesion.revisionPermisos, sesion.usuario);
  if (!cambio.changes) throw new ErrorRegistro(404, 'NO_ENCONTRADO', 'No se encontró la clave de esta sesión.');
}

function rechazarToken(): never {
  throw new ErrorRegistro(401, 'CLAVE_INVALIDA', 'La clave de Pilas es inválida, está revocada o cambió su alcance. Crea una clave nueva.');
}

export function autenticarIA(db: Database.Database, autorizacion: string | undefined, usuarioDe: UsuarioDeActor) {
  const token = /^Bearer (pilas_[A-Za-z0-9_-]{43})$/i.exec(autorizacion ?? '')?.[1];
  if (!token) return rechazarToken();
  const credencial = db.prepare<[string], FilaCredencial>(
    'SELECT * FROM credenciales_ia WHERE huella=? AND revocada_en IS NULL',
  ).get(huella(token));
  if (!credencial) return rechazarToken();
  try {
    const servidorId = db.prepare("SELECT valor FROM meta_v2 WHERE clave='servidorId'").pluck().get() as string;
    const sesion = resolverSesionIA(db, new Headers({
      'X-Actor-Id': credencial.actor_id, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': credencial.revision,
    }), usuarioDe);
    if (sesion.usuario !== credencial.usuario || sesion.actor.rol !== credencial.rol
      || (sesion.actor.empresa ?? null) !== credencial.empresa) return rechazarToken();
    return { sesion, credencial };
  } catch (error) {
    if (error instanceof ErrorRegistro) return rechazarToken();
    throw error;
  }
}

export type IdentidadIA = ReturnType<typeof autenticarIA>;

export function admitirLlamada(db: Database.Database, id: string) {
  const minuto = Math.floor(Date.now() / 60_000);
  const fila = db.prepare<[number, number, string, number, number], { llamadas: number }>(`
    UPDATE credenciales_ia SET llamadas=CASE WHEN minuto=? THEN llamadas+1 ELSE 1 END, minuto=?
    WHERE id=? AND revocada_en IS NULL AND (minuto<>? OR llamadas<=?) RETURNING llamadas
  `).get(minuto, minuto, id, minuto, MAX_LLAMADAS_MINUTO);
  if (fila && fila.llamadas <= MAX_LLAMADAS_MINUTO) return 'admitida';
  return fila ? 'primer_exceso' : 'exceso';
}
