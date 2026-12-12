import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { EVIDENCIA_BYTES_MAXIMOS } from '../../../../packages/dominio/src/inspeccion/index.js';
import type { EntornoApi } from '../entorno.js';
import { limitarEscritura } from '../limites-escritura.js';
import { responderNoImplementado } from './no-implementado.js';
import { proyeccionDemo } from './inspeccion-demo.js';
import {
  auditar,
  CuotaEvidencias,
  evidenciaVinculada,
  leerEvidencia,
  revisarJpeg,
  sha256,
} from './inspeccion-evidencias.js';
import { ErrorRegistro, leerIntervencion, resolverSesion } from './sincronizacion.js';

type Actor = ReturnType<typeof resolverSesion>['actor'];
type EntornoInspeccion = { Variables: EntornoApi['Variables'] & { actorEvidencia: Actor } };

type Estado = 400 | 401 | 403 | 404 | 413 | 415 | 422 | 503 | 507;

function fallar(c: Context<EntornoInspeccion>, estado: Estado, codigo: string, mensaje: string, peticionId: string = crypto.randomUUID()) {
  c.header('Cache-Control', 'no-store');
  return c.json({ error: { codigo, mensaje }, peticionId }, estado);
}

// Sesión, alcance por empresa y CONTEXTO_CAMBIO los resuelve el registro común. `demo` es una vista sintética de
// ensayo: se lee solo con actor y nunca escribe custodia (TMP-52 P2-6).
function enAlcance(c: Context<EntornoInspeccion>, id: string, escritura = false): Actor | Response {
  const db = c.get('db');
  const ensayo = id === 'demo' && !escritura;
  try {
    const sesion = resolverSesion(db, c.req.raw.headers, !ensayo);
    if (!ensayo) leerIntervencion(db, sesion, id);
    return sesion.actor;
  } catch (error) {
    if (!(error instanceof ErrorRegistro)) throw error;
    c.header('Cache-Control', 'no-store');
    return c.json({ error: { codigo: error.codigo, mensaje: error.message, detalles: error.detalles }, peticionId: crypto.randomUUID() }, error.status);
  }
}

const HASH = /^[a-f0-9]{64}$/;

export const inspeccion = new Hono<EntornoInspeccion>()
  .get('/inspeccion/:id', (c) => responderNoImplementado(c, 'inspeccion'))
  .get('/v2/intervenciones/:id', (c) => {
    const id = c.req.param('id');
    const actor = enAlcance(c, id);
    if (actor instanceof Response) return actor;
    const db = c.get('db');
    const proyeccion = id === 'demo' ? proyeccionDemo() : leerIntervencion(db, resolverSesion(db, c.req.raw.headers), id);
    c.header('Cache-Control', 'no-store');
    return c.json(proyeccion, 200);
  })
  .put('/v2/intervenciones/:id/evidencias/:sha256', async (c, next) => {
    const actor = enAlcance(c, c.req.param('id'), true);
    if (actor instanceof Response) return actor;
    const limitada = limitarEscritura(c, 'evidencias', actor.id);
    if (limitada) return limitada;
    c.set('actorEvidencia', actor);
    await next();
  }, bodyLimit({
    maxSize: EVIDENCIA_BYTES_MAXIMOS,
    onError: (c) => fallar(c, 413, 'LIMITE_EXCEDIDO', 'La foto supera 2 MiB.'),
  }), async (c) => {
    const { id, sha256: hash } = c.req.param();
    const actor = c.get('actorEvidencia');
    if (!HASH.test(hash)) return fallar(c, 400, 'SOLICITUD_INVALIDA', 'El hash debe tener 64 caracteres hexadecimales en minúscula.');
    const db = c.get('db');
    const peticionId = crypto.randomUUID();
    if (actor.rol === 'operador') {
      auditar(db, { actor, peticionId, accion: 'subir-evidencia', objetivo: `${id}/${hash}`, resultado: 'denegado', codigo: 'ACCION_NO_PERMITIDA' });
      return fallar(c, 403, 'ACCION_NO_PERMITIDA', 'El operador consulta las evidencias, no las sube.', peticionId);
    }
    if (c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'image/jpeg') {
      return fallar(c, 415, 'FORMATO_NO_ADMITIDO', 'La evidencia debe ser una foto JPEG.');
    }
    const declarado = Number(c.req.header('Content-Length'));
    if (Number.isFinite(declarado) && declarado > EVIDENCIA_BYTES_MAXIMOS) return fallar(c, 413, 'LIMITE_EXCEDIDO', 'La foto supera 2 MiB.');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.byteLength > EVIDENCIA_BYTES_MAXIMOS) return fallar(c, 413, 'LIMITE_EXCEDIDO', 'La foto supera 2 MiB.');
    const falla = revisarJpeg(bytes);
    if (falla === 'DIMENSIONES') return fallar(c, 413, 'LIMITE_EXCEDIDO', 'La foto supera 1 600 px por lado.');
    if (falla) return fallar(c, 415, 'FORMATO_NO_ADMITIDO', 'El archivo no tiene la estructura de un JPEG.');
    if (sha256(bytes) !== hash) return fallar(c, 422, 'HASH_NO_COINCIDE', 'Los bytes recibidos no coinciden con el hash de la ruta.');
    const guardar = c.get('guardarEvidencia');
    if (!guardar) {
      c.header('Retry-After', '300');
      return fallar(c, 503, 'REINTENTAR', 'El servidor no tiene configurado el almacén de evidencias. La foto sigue en la cola del teléfono.');
    }
    let nueva: boolean;
    try {
      nueva = guardar(id, actor, hash, bytes);
    } catch (error) {
      if (!(error instanceof CuotaEvidencias)) throw error;
      c.header('Retry-After', '300');
      return fallar(c, 507, 'CUOTA_EVIDENCIAS', 'El almacén alcanzó su cuota o la reserva de espacio libre. La foto sigue en la cola del teléfono.', peticionId);
    }
    auditar(db, { actor, peticionId, accion: 'subir-evidencia', objetivo: `${id}/${hash}`, resultado: 'aceptado' });
    c.header('Cache-Control', 'no-store');
    return c.json({ sha256: hash, bytes: bytes.byteLength }, nueva ? 201 : 200);
  })
  .get('/v2/intervenciones/:id/evidencias/:sha256', (c) => {
    const { id, sha256: hash } = c.req.param();
    const actor = enAlcance(c, id);
    if (actor instanceof Response) return actor;
    const db = c.get('db');
    const peticionId = crypto.randomUUID();
    if (!HASH.test(hash) || !evidenciaVinculada(db, id, hash)) {
      auditar(db, { actor, peticionId, accion: 'leer-evidencia', objetivo: null, resultado: 'denegado', codigo: 'NO_ENCONTRADO' });
      return fallar(c, 404, 'NO_ENCONTRADO', 'No hay una evidencia visible con ese hash en esta intervención.', peticionId);
    }
    const bytes = leerEvidencia(db, hash);
    if (bytes === 'DANADA') {
      auditar(db, { actor, peticionId, accion: 'leer-evidencia', objetivo: `${id}/${hash}`, resultado: 'fallido', codigo: 'EVIDENCIA_DANADA' });
      return fallar(c, 503, 'EVIDENCIA_DANADA', 'La copia guardada de la evidencia no supera la comprobación.', peticionId);
    }
    auditar(db, { actor, peticionId, accion: 'leer-evidencia', objetivo: `${id}/${hash}`, resultado: 'aceptado' });
    return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(bytes.byteLength),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
  });
