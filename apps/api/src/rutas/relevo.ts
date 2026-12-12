import type Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import type { EventoPropuestoV2, SesionV2 } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import {
  MENSAJES_RELEVO, verificarSobre, type RespuestaRelevo, type ResultadoRelevo, type SobreRelevo,
} from '../../../../packages/dominio/src/relevo/sobre.js';
import { FirmaRelevoSchema, verificarFirma } from '../../../../packages/dominio/src/relevo/crypto.js';
import { comprobarInscripcion, correspondeAlActor, dispositivoInscrito, inscribirDispositivo } from './relevo-dispositivos.js';
import type { EntornoApi } from '../entorno.js';
import { ErrorRegistro } from './error-registro-v2.js';
import { avisarCambioConfirmado } from './flujo.js';
import { leerIntervencion, registrar, resolverSesion } from './registro-v2.js';

const MAX_CUERPO = 64 * 1024;
const TASA = { maximo: 10, ventanaMs: 60_000 };

type CargarEscritura = (actorId: string) => { segundos: number } | null;
class TasaRelevo extends Error {
  constructor(readonly segundos: number) { super('Se alcanzó el límite de solicitudes.'); }
}

type IdPeticion = ReturnType<typeof randomUUID>;
const CuerpoRelevo = z.strictObject({ sobre: z.unknown(), dispositivoReceptor: z.uuidv4(), firmaReceptor: z.unknown() });

// Misma lectura acotada que POST /v2/eventos: corta el cuerpo al pasar el límite aunque no declare Content-Length.
async function cuerpoJson(req: Request, maximo = MAX_CUERPO): Promise<unknown> {
  if (Number(req.headers.get('Content-Length')) > maximo) {
    throw new ErrorRegistro(413, 'LIMITE_EXCEDIDO', 'El cuerpo excede el tamaño admitido.');
  }
  if (req.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
    throw new ErrorRegistro(415, 'FORMATO_NO_ADMITIDO', 'El cuerpo requiere Content-Type application/json.');
  }
  const lector = req.body?.getReader();
  if (!lector) throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'El cuerpo debe ser JSON válido.');
  const bytes = new Uint8Array(maximo);
  let longitud = 0;
  try {
    for (;;) {
      const parte = await lector.read();
      if (parte.done) break;
      if (longitud + parte.value.length > maximo) {
        void lector.cancel().catch(() => undefined);
        throw new ErrorRegistro(413, 'LIMITE_EXCEDIDO', 'El cuerpo excede el tamaño admitido.');
      }
      bytes.set(parte.value, longitud);
      longitud += parte.value.length;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, longitud)));
  } catch (error) {
    if (error instanceof ErrorRegistro) throw error;
    throw new ErrorRegistro(400, 'SOLICITUD_INVALIDA', 'El cuerpo debe ser JSON válido.');
  } finally {
    lector.releaseLock();
  }
}

const solicitudes = new WeakMap<Database.Database, Map<string, number[]>>();

/** Ventana deslizante por receptor: devuelve los segundos de espera, o 0 si admite la solicitud. */
function esperaPorTasa(db: Database.Database, actorId: string, ahora = performance.now()): number {
  let porActor = solicitudes.get(db);
  if (!porActor) solicitudes.set(db, porActor = new Map());
  const recientes = (porActor.get(actorId) ?? []).filter((momento) => ahora - momento < TASA.ventanaMs);
  if (recientes.length >= TASA.maximo) {
    porActor.set(actorId, recientes);
    return Math.max(1, Math.ceil((recientes[0]! + TASA.ventanaMs - ahora) / 1000));
  }
  recientes.push(ahora);
  porActor.set(actorId, recientes);
  return 0;
}

function comprobarOrigen(req: Request) {
  const origen = req.headers.get('Origin');
  const protocolo = origen?.startsWith('https://') ? 'https:' : 'http:';
  const host = req.headers.get('Host') ?? new URL(req.url).host;
  if (origen !== null && origen !== `${protocolo}//${host}`) {
    throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'El origen de la operación no corresponde a la aplicación.');
  }
}

/** UUID con forma v4 derivado del sobre y el trabajo: la nota de un sobre leído dos veces es la misma. */
function idNota(sobre: SobreRelevo, intervencionId: string) {
  const hex = createHash('sha256').update(`relevo-qr:${sobre.hashes.sobre}:${intervencionId}`).digest('hex');
  const variante = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variante}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

interface ContextoRelevo {
  db: Database.Database;
  receptor: SesionV2;
  sobre: SobreRelevo;
  dispositivoReceptor: string;
  peticionId: IdPeticion;
  cargarEscritura: CargarEscritura;
}

function cobrarEscritura(contexto: ContextoRelevo, actorId: string) {
  const rechazo = contexto.cargarEscritura(actorId);
  if (rechazo) throw new TasaRelevo(rechazo.segundos);
}

/** Escribe en la actividad «Llegó por relevo QR…» como comentario del receptor; devuelve el id o undefined si ya estaba. */
function anotarRelevo({ db, receptor, sobre, dispositivoReceptor, peticionId }: ContextoRelevo, intervencionId: string, aplicados: number) {
  const id = idNota(sobre, intervencionId);
  if (db.prepare('SELECT 1 FROM eventos_v2 WHERE id = ?').get(id)) return undefined;
  const registros = aplicados === 1 ? '1 registro' : `${aplicados} registros`;
  const texto = `Llegó por relevo QR: ${registros} de ${sobre.actorId} (dispositivo ${sobre.dispositivoId.slice(0, 8)}), `
    + `recibido por ${receptor.actor.id}.`;
  const nota: EventoPropuestoV2 = {
    id, dispositivoId: dispositivoReceptor, intervencionId, tipo: 'comentario-agregado', datos: { texto },
    versionBase: leerIntervencion(db, receptor, intervencionId).version, capturadoEnDispositivo: new Date().toISOString(),
  };
  return registrar(db, receptor, nota, peticionId).evento.id;
}

function aplicarRelevo(contexto: ContextoRelevo, original: SesionV2, propuestas: EventoPropuestoV2[]): RespuestaRelevo {
  const { db, receptor, sobre, peticionId } = contexto;
  const resultados: ResultadoRelevo[] = [];
  const aplicadosPorTrabajo = new Map<string, number>();
  for (const propuesta of propuestas) {
    const { id, intervencionId, tipo } = propuesta;
    cobrarEscritura(contexto, original.actor.id);
    try {
      const { duplicado } = registrar(db, original, propuesta, peticionId);
      resultados.push({ id, intervencionId, tipo, estado: duplicado ? 'duplicado' : 'aplicado' });
      if (!duplicado) aplicadosPorTrabajo.set(intervencionId, (aplicadosPorTrabajo.get(intervencionId) ?? 0) + 1);
    } catch (error) {
      // Cada evento pasa la guarda del registro común (empresa, rol, versión): uno rechazado no frena a los demás.
      if (!(error instanceof ErrorRegistro) || ![403, 404, 409, 422].includes(error.status)) throw error;
      resultados.push({ id, intervencionId, tipo, estado: 'rechazado', codigo: error.codigo, mensaje: error.message });
    }
  }
  const notas: RespuestaRelevo['notas'] = [];
  const sinNota: string[] = [];
  for (const [intervencionId, aplicados] of aplicadosPorTrabajo) {
    cobrarEscritura(contexto, receptor.actor.id);
    try {
      const eventoId = anotarRelevo(contexto, intervencionId, aplicados);
      if (eventoId) notas.push({ intervencionId, eventoId });
    } catch (error) {
      // La nota acompaña al relevo; si no se puede escribir, los registros aplicados siguen valiendo y se avisa.
      if (!(error instanceof ErrorRegistro) || ![403, 404, 409, 422].includes(error.status)) throw error;
      sinNota.push(intervencionId);
    }
  }
  return { recibidoPor: receptor.actor.id, sobre: sobre.hashes.sobre, resultados, notas, sinNota };
}

function recibirLote(contexto: ContextoRelevo, original: SesionV2, propuestas: EventoPropuestoV2[]) {
  const { db, sobre } = contexto;
  return db.transaction(() => {
    const previo = db.prepare('SELECT respuesta_json AS respuesta FROM recibos_relevo WHERE huella = ?')
      .get(sobre.hashes.sobre) as { respuesta: string } | undefined;
    if (previo) {
      const recibo = JSON.parse(previo.respuesta) as RespuestaRelevo;
      return { ...recibo, resultados: recibo.resultados.map((registro): ResultadoRelevo =>
        registro.estado === 'aplicado' ? { ...registro, estado: 'duplicado' } : registro), notas: [] };
    }
    const recibo = aplicarRelevo(contexto, original, propuestas);
    db.prepare('INSERT INTO recibos_relevo (huella, respuesta_json) VALUES (?, ?)')
      .run(sobre.hashes.sobre, JSON.stringify(recibo));
    return recibo;
  }).immediate();
}

function denegarAtribucion(db: Database.Database, receptor: SesionV2, peticionId: IdPeticion, codigo: string): never {
  // La auditoría identifica al receptor de la sesión. La autoría del sobre sigue sin verificar.
  db.prepare(`INSERT INTO auditoria_v2 (fecha_utc, actor_id, rol, peticion_id, accion, resultado, codigo)
    VALUES (?, ?, ?, ?, 'relevo-qr', 'denegado', ?)`)
    .run(new Date().toISOString(), receptor.actor.id, receptor.actor.rol, peticionId, codigo);
  const error = new ErrorRegistro(403, codigo, 'No se pudo verificar el autor o el dispositivo receptor del sobre.');
  error.peticionId = peticionId;
  throw error;
}

export const relevo = new Hono<EntornoApi>()
  .onError((error, c) => {
    const peticionId = (error instanceof ErrorRegistro ? error.peticionId : undefined) ?? randomUUID();
    if (error instanceof TasaRelevo) {
      c.header('Retry-After', String(error.segundos));
      return c.json({ error: { codigo: 'TASA_EXCEDIDA', mensaje: error.message }, peticionId }, 429);
    }
    const codigo = (error as Error & { code?: string }).code;
    if (codigo?.startsWith('SQLITE_BUSY') || codigo?.startsWith('SQLITE_LOCKED')) {
      c.header('Retry-After', '2');
      return c.json({ error: { codigo: 'REINTENTAR', mensaje: 'El registro está ocupado. Reintenta en unos segundos.' }, peticionId }, 503);
    }
    if (error instanceof ErrorRegistro) {
      return c.json({ error: { codigo: error.codigo, mensaje: error.message, detalles: error.detalles }, peticionId }, error.status);
    }
    console.error('Error del relevo QR', { peticionId, codigo, clase: error.name });
    return c.json({ error: { codigo: 'ERROR_INTERNO', mensaje: 'No se pudo completar la operación.' }, peticionId }, 500);
  })
  .get('/v2/relevo/dispositivos', (c) => {
    c.header('Cache-Control', 'no-store');
    const db = c.get('db');
    const { actor } = resolverSesion(db, c.req.raw.headers);
    const espera = esperaPorTasa(db, `inscripcion:${actor.id}`);
    if (espera > 0) throw new TasaRelevo(espera);
    const id = z.uuidv4().safeParse(c.req.query('dispositivoId'));
    if (!id.success) throw new ErrorRegistro(422, 'DATOS_INVALIDOS', 'Indica el dispositivo que actualiza el directorio.');
    const inscrito = dispositivoInscrito(db, actor.id, id.data);
    if (!inscrito) throw new ErrorRegistro(404, 'DISPOSITIVO_NO_INSCRITO', 'Este dispositivo requiere inscripción.');
    if (!correspondeAlActor(inscrito, actor)) {
      throw new ErrorRegistro(409, 'DISPOSITIVO_YA_INSCRITO', 'La inscripción corresponde a otro alcance.');
    }
    const receptores = db.prepare(`SELECT d.actor_id AS actorId, d.dispositivo_id AS dispositivoId, d.cifrado_publico AS cifradoPublico
      FROM dispositivos_relevo d JOIN actores_v2 a ON a.id = d.actor_id
      WHERE a.rol = 'supervisor' AND d.rol = a.rol AND d.empresa_clave IS a.empresa_clave
      ORDER BY d.actor_id, d.dispositivo_id`).all();
    return c.json({ receptores });
  })
  .post('/v2/relevo/dispositivos', async (c) => {
    const db = c.get('db');
    const req = c.req.raw;
    const sesion = resolverSesion(db, req.headers);
    comprobarOrigen(req);
    const espera = esperaPorTasa(db, `inscripcion:${sesion.actor.id}`);
    if (espera > 0) throw new TasaRelevo(espera);
    const inscripcion = await comprobarInscripcion(sesion, await cuerpoJson(req, 2048));
    const vigente = resolverSesion(db, req.headers);
    return c.json({ receptores: inscribirDispositivo(db, vigente, inscripcion) });
  })
  .post('/v2/relevo', async (c) => {
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    const db = c.get('db');
    const req = c.req.raw;
    const receptor = resolverSesion(db, req.headers);
    comprobarOrigen(req);
    if (receptor.actor.rol !== 'supervisor') {
      throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'El relevo lo recibe la laptop del supervisor de la estación.');
    }
    const espera = esperaPorTasa(db, receptor.actor.id);
    if (espera > 0) throw new TasaRelevo(espera);
    const cuerpo = CuerpoRelevo.safeParse(await cuerpoJson(req));
    if (!cuerpo.success) throw new ErrorRegistro(422, 'FORMATO', 'Envía el sobre leído y el dispositivo receptor.');
    const peticionId = randomUUID();
    const { sobre: bruto, dispositivoReceptor, firmaReceptor } = cuerpo.data;
    if (bruto && typeof bruto === 'object' && 'v' in bruto
      && !FirmaRelevoSchema.safeParse('firma' in bruto ? bruto.firma : undefined).success) {
      denegarAtribucion(db, receptor, peticionId, 'FIRMA_AUTOR_INVALIDA');
    }
    // Un JSON de anidamiento extremo se rechaza como un sobre con formato inválido.
    const verificado = await verificarSobre(bruto, { servidorId: receptor.servidorId })
      .catch(() => ({ ok: false as const, codigo: 'FORMATO' as const, mensaje: MENSAJES_RELEVO.FORMATO }));
    if (!verificado.ok) throw new ErrorRegistro(422, verificado.codigo, verificado.mensaje);
    const { sobre, propuestas } = verificado;
    const autorInscrito = dispositivoInscrito(db, sobre.actorId, sobre.dispositivoId);
    const receptorInscrito = dispositivoInscrito(db, receptor.actor.id, dispositivoReceptor);
    const pruebaReceptor = FirmaRelevoSchema.safeParse(firmaReceptor);
    if (!autorInscrito) denegarAtribucion(db, receptor, peticionId, 'AUTOR_NO_INSCRITO');
    if (!receptorInscrito || !pruebaReceptor.success
      || sobre.receptor.actorId !== receptor.actor.id || sobre.receptor.dispositivoId !== dispositivoReceptor) {
      denegarAtribucion(db, receptor, peticionId, 'RECEPTOR_NO_VERIFICADO');
    }
    const [firmaAutorValida, firmaReceptorValida] = await Promise.all([
      verificarFirma('emision', sobre.hashes.sobre, sobre.firma, autorInscrito.firmaPublica),
      verificarFirma('confirmacion', sobre.hashes.sobre, pruebaReceptor.data, receptorInscrito.firmaPublica),
    ]);
    if (!firmaAutorValida) denegarAtribucion(db, receptor, peticionId, 'FIRMA_AUTOR_INVALIDA');
    if (!firmaReceptorValida) denegarAtribucion(db, receptor, peticionId, 'RECEPTOR_NO_VERIFICADO');
    const receptorVigente = resolverSesion(db, req.headers);
    const original = resolverSesion(db, new Headers({
      'X-Actor-Id': sobre.actorId, 'X-Servidor-Id': sobre.servidorId, 'X-Revision-Permisos': sobre.revisionPermisos,
    }));
    if (!correspondeAlActor(autorInscrito, original.actor)) denegarAtribucion(db, receptorVigente, peticionId, 'AUTOR_FUERA_DE_ALCANCE');
    if (!correspondeAlActor(receptorInscrito, receptorVigente.actor)) {
      denegarAtribucion(db, receptorVigente, peticionId, 'RECEPTOR_NO_VERIFICADO');
    }
    if (original.actor.rol === 'supervisor' && original.actor.id !== receptorVigente.actor.id) {
      throw new ErrorRegistro(403, 'ACCION_NO_PERMITIDA', 'Un supervisor solo recibe por QR sus propios registros o los de campo.');
    }
    // Las capturas y las notas comparten el presupuesto de POST /v2/eventos.
    const cargarEscritura = c.get('limitesEscritura').eventos;
    const resultado = recibirLote(
      { db, receptor: receptorVigente, sobre, dispositivoReceptor, peticionId, cargarEscritura }, original, propuestas,
    );
    if (resultado.resultados.some(({ estado }) => estado === 'aplicado')) avisarCambioConfirmado(db);
    return c.json(resultado, 200);
  });
