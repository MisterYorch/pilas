import type Database from 'better-sqlite3';
import { z } from 'zod';
import {
  ClavePublicaRelevoSchema, FirmaRelevoSchema, importarClaveCifrado, mensajeInscripcion, verificarFirma,
} from '../../../../packages/dominio/src/relevo/crypto.js';
import type { ActorV2, SesionV2 } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import { ErrorRegistro } from './error-registro-v2.js';

const Inscripcion = z.strictObject({
  dispositivoId: z.uuidv4(),
  firmaPublica: ClavePublicaRelevoSchema,
  cifradoPublico: ClavePublicaRelevoSchema,
  prueba: FirmaRelevoSchema,
});
const MAX_DISPOSITIVOS_POR_ACTOR = 32;

type Dispositivo = { rol: string; empresa: string | null; firmaPublica: string; cifradoPublico: string };

export function dispositivoInscrito(db: Database.Database, actorId: string, dispositivoId: string) {
  return db.prepare(`SELECT rol, empresa_clave AS empresa, firma_publica AS firmaPublica, cifrado_publico AS cifradoPublico
    FROM dispositivos_relevo WHERE actor_id = ? AND dispositivo_id = ?`).get(actorId, dispositivoId) as Dispositivo | undefined;
}

export function correspondeAlActor(dispositivo: Dispositivo, actor: ActorV2) {
  return dispositivo.rol === actor.rol && dispositivo.empresa === (actor.empresa ?? null);
}

export async function comprobarInscripcion(sesion: SesionV2, valor: unknown) {
  const leido = Inscripcion.safeParse(valor);
  if (!leido.success) throw new ErrorRegistro(422, 'FORMATO', 'La inscripción del dispositivo no tiene el formato esperado.');
  const { dispositivoId, firmaPublica, cifradoPublico, prueba } = leido.data;
  const mensaje = mensajeInscripcion(sesion.servidorId, sesion.actor.id, dispositivoId, firmaPublica, cifradoPublico);
  const [valida, cifrado] = await Promise.all([
    verificarFirma('inscripcion', mensaje, prueba, firmaPublica),
    importarClaveCifrado(cifradoPublico).catch(() => undefined),
  ]);
  if (!valida || !cifrado || firmaPublica === cifradoPublico) {
    throw new ErrorRegistro(403, 'CLAVE_NO_VERIFICADA', 'No se pudo verificar la inscripción del dispositivo.');
  }
  return leido.data;
}

export function inscribirDispositivo(db: Database.Database, { actor }: SesionV2,
  { dispositivoId, firmaPublica, cifradoPublico }: z.infer<typeof Inscripcion>) {
  return db.transaction(() => {
    const previo = dispositivoInscrito(db, actor.id, dispositivoId);
    if (previo) {
      if (!correspondeAlActor(previo, actor) || previo.firmaPublica !== firmaPublica || previo.cifradoPublico !== cifradoPublico) {
        throw new ErrorRegistro(409, 'DISPOSITIVO_YA_INSCRITO', 'Este dispositivo tiene otra inscripción. Revisa su alta en la estación.');
      }
    } else {
      const limite = db.prepare('SELECT COUNT(*) >= ? AS lleno FROM dispositivos_relevo WHERE actor_id = ?')
        .get(MAX_DISPOSITIVOS_POR_ACTOR, actor.id) as { lleno: number };
      if (limite.lleno) throw new ErrorRegistro(409, 'CUPO_DISPOSITIVOS', 'Se alcanzó el cupo de dispositivos de este actor.');
      const alta = db.prepare(`INSERT INTO dispositivos_relevo
        (dispositivo_id, actor_id, rol, empresa_clave, firma_publica, cifrado_publico) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT DO NOTHING`).run(dispositivoId, actor.id, actor.rol, actor.empresa ?? null, firmaPublica, cifradoPublico);
      if (!alta.changes) throw new ErrorRegistro(409, 'CLAVE_YA_INSCRITA', 'La clave ya corresponde a otro dispositivo.');
    }
    return db.prepare(`SELECT d.actor_id AS actorId, d.dispositivo_id AS dispositivoId, d.cifrado_publico AS cifradoPublico
      FROM dispositivos_relevo d JOIN actores_v2 a ON a.id = d.actor_id
      WHERE a.rol = 'supervisor' AND d.rol = a.rol AND d.empresa_clave IS a.empresa_clave
      ORDER BY d.actor_id, d.dispositivo_id`).all();
  }).immediate();
}
