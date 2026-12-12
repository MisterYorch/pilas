import { randomUUID } from 'node:crypto';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { horaCivil, LibroInvalido, limiteArchivo, type ConfigImportacion } from '@compufest/dominio/importacion';
import { RevisionImportacionSchema } from '@compufest/dominio/importacion/protocolo';
import type { EntornoApi } from '../entorno.js';
import { limitarEscritura } from '../limites-escritura.js';
import {
  aplicarImportacion, consultar, existente, huella, informeDe, prepararImportacion,
  type Supervisor,
} from './importacion/almacen.js';
import { leerFueraDelServidor } from './importacion/leer.js';
import { responderNoImplementado } from './no-implementado.js';

const ruta = '/v2/importaciones';
export const mimeExcel = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const mimePdf = 'application/pdf';
const uuid = z.uuidv4();
const solicitudAplicar = z.strictObject({ revision: RevisionImportacionSchema });
const decimal = (min: number, max: number) => z.string().regex(/^\d{1,16}$/).transform(Number).pipe(z.number().int().min(min).max(max));
const consulta = z.strictObject({ despues: decimal(0, Number.MAX_SAFE_INTEGER).optional(), limite: decimal(1, 200).optional() });
const ventana = z.strictObject({ inicio: z.string().regex(horaCivil), fin: z.string().regex(horaCivil) })
  .refine(({ inicio, fin }) => inicio !== fin);
const configSchema = z.strictObject({
  ventana: ventana.optional(),
  ventanasPorZona: z.record(z.string(), ventana).optional(),
  zonasElectrificadas: z.array(z.string()).optional(),
});

type EntornoImportacion = {
  Variables: EntornoApi['Variables'] & { supervisor: Supervisor; peticionId: string; fallo?: string; objetivoImportacion?: string };
};
type Contexto = Context<EntornoImportacion>;
type EstadoError = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 500 | 503;

function fallo(c: Contexto, status: EstadoError, codigo: string, mensaje: string, detalles?: Record<string, unknown>) {
  c.set('fallo', codigo);
  return c.json({ error: { codigo, mensaje, ...(detalles && { detalles }) }, peticionId: c.get('peticionId') }, status);
}

function contextoServidor(c: Contexto) {
  const meta = c.get('db').prepare("SELECT clave, valor FROM meta_v2 WHERE clave IN ('servidorId', 'revisionPermisos')").all() as Array<{ clave: string; valor: string }>;
  return new Map(meta.map(({ clave, valor }) => [clave, valor]));
}

function contextoVigente(c: Contexto, meta: Map<string, string>): boolean {
  return meta.get('servidorId') === c.req.header('X-Servidor-Id')
    && meta.get('revisionPermisos') === c.req.header('X-Revision-Permisos');
}

function ventanaCompartida(db: EntornoApi['Variables']['db']) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'noche_ventana'").get()) return undefined;
  return ventana.safeParse(db.prepare(
    'SELECT cierre AS inicio, apertura AS fin FROM noche_ventana WHERE id=1',
  ).get()).data;
}

function config(c: Contexto): ConfigImportacion {
  const env = process.env.IMPORTACION_CONFIG_JSON;
  const datos = env ? configSchema.parse(JSON.parse(env)) : {};
  return {
    ...datos,
    // Se pasan las horas civiles. resolverTiempo ubica la apertura en la fecha de cada plan.
    ventana: datos.ventana ?? ventanaCompartida(c.get('db')),
    ventanasPorZona: Object.fromEntries(Object.entries(datos.ventanasPorZona ?? {})
      .map(([codigo, ventana]) => [codigo.normalize('NFC').trim().toLowerCase(), ventana])),
  };
}

function falloInfraestructura(c: Contexto, error: unknown) {
  const codigo = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  if (typeof codigo === 'string' && /^SQLITE_(BUSY|LOCKED)/.test(codigo)) {
    c.header('Retry-After', '2');
    return fallo(c, 503, 'REINTENTAR', 'El almacenamiento está ocupado. Vuelve a intentar en unos segundos.');
  }
  console.error('Error en importaciones', c.get('peticionId'), error instanceof Error ? error.name : 'desconocido');
  return fallo(c, 500, 'ERROR_INTERNO', 'No se pudo completar la importación. Vuelve a intentar.');
}

const control: MiddlewareHandler<EntornoImportacion> = async (c, next) => {
  c.set('peticionId', randomUUID());
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  const db = c.get('db');
  let actor: { id: string; rol: string } | undefined;
  let respuesta: Response | undefined;
  try {
    const actorId = c.req.header('X-Actor-Id');
    if (!actorId) return fallo(c, 401, 'ACTOR_NO_RECONOCIDO', 'Selecciona un actor simulado y vuelve a intentar.');
    // El servidor de registro comparte el padrón y la revisión de esta instalación.
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'meta_v2'").get()) {
      return fallo(c, 503, 'REINTENTAR', 'El registro v2 aún no está disponible.');
    }
    actor = db.prepare('SELECT id, rol FROM actores_v2 WHERE id = ?').get(actorId) as typeof actor;
    if (!actor) {
      respuesta = fallo(c, 401, 'ACTOR_NO_RECONOCIDO', 'Selecciona un actor simulado y vuelve a intentar.');
    } else if (actor.rol !== 'supervisor') {
      respuesta = fallo(c, 403, 'ACCION_NO_PERMITIDA', 'Solo el supervisor puede cargar o aplicar un reporte.');
    } else if (c.req.method === 'POST' && !origenPermitido(c)) {
      respuesta = fallo(c, 403, 'ACCION_NO_PERMITIDA', 'La carga debe abrirse desde el mismo origen de Ventana Segura.');
    } else {
      const meta = contextoServidor(c);
      if (!contextoVigente(c, meta)) {
        respuesta = fallo(c, 409, 'CONTEXTO_CAMBIO', 'La sesión cambió. Actualiza la página y vuelve a intentar.');
      } else {
        if (c.req.method === 'POST') {
          const limitada = limitarEscritura(c, 'importaciones', actor.id, c.get('peticionId'));
          if (limitada) return limitada;
        }
        c.set('supervisor', { id: actor.id, revisionPermisos: meta.get('revisionPermisos')! });
        await next();
        respuesta = c.res;
      }
    }
  } catch (error) {
    respuesta = falloInfraestructura(c, error);
  }
  if (c.req.method === 'POST' || respuesta.status === 403) {
    // Los rechazos sin admisión tienen su propio presupuesto de auditoría.
    if (!c.get('supervisor') && c.get('limitesEscritura').auditoriaImportacion()) return respuesta;
    const objetivo = uuid.safeParse(c.get('objetivoImportacion') ?? c.req.param('id'));
    try {
      db.prepare(`
        INSERT INTO auditoria_v2 (fecha_utc, actor_id, rol, peticion_id, accion, objetivo, resultado, codigo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(new Date().toISOString(), actor?.id ?? null, actor?.rol ?? null, c.get('peticionId'),
        c.req.path.endsWith('/aplicar') ? 'importacion-aplicar' : 'importacion-preparar',
        objetivo.success ? objetivo.data : null, respuesta.ok ? 'aceptado' : respuesta.status < 500 ? 'denegado' : 'fallido',
        c.get('fallo') ?? null);
    } catch {
      console.error('No se pudo registrar la auditoría de importaciones', c.get('peticionId'));
    }
  }
  return respuesta;
};

function origenPermitido(c: Contexto): boolean {
  const origen = c.req.header('Origin');
  if (!origen) return true;
  try {
    const host = c.req.header('Host') ?? new URL(c.req.url).host;
    const url = new URL(origen);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.host === host;
  } catch {
    return false;
  }
}

function cuerpoAcotado(maxSize: number) {
  return bodyLimit({ maxSize, onError: (c) => fallo(c as Contexto, 413, 'LIMITE_EXCEDIDO', 'El contenido supera el tamaño permitido.') });
}

function idReutilizado(c: Contexto) {
  return fallo(c, 409, 'ID_REUTILIZADO', 'El identificador ya está asociado a otra carga. Vuelve a seleccionar el archivo.');
}

let lecturas = 0;
const limiteLecturas = 2;

export const importar = new Hono<EntornoImportacion>()
  .onError((error, c) => falloInfraestructura(c, error))
  .post('/importar', (c) => responderNoImplementado(c, 'importar'))
  .use(`${ruta}/*`, control)
  .post(ruta, cuerpoAcotado(limiteArchivo + 16 * 1024), async (c) => {
    if (!/^multipart\/form-data(?:\s*;|$)/i.test(c.req.header('Content-Type') ?? '')) {
      return fallo(c, 415, 'FORMATO_NO_ADMITIDO', 'Envía el archivo como multipart/form-data.');
    }
    let formulario: FormData;
    try {
      formulario = await c.req.formData();
    } catch {
      return fallo(c, 400, 'SOLICITUD_INVALIDA', 'No se pudo leer el formulario. Vuelve a adjuntar el archivo.');
    }
    const id = uuid.safeParse(formulario.get('id'));
    const archivo = formulario.get('archivo');
    const version = formulario.get('versionPlantilla');
    if (!id.success || typeof archivo !== 'object' || !archivo || (version !== '1' && version !== '1.1')
      || [...formulario.keys()].length !== 3) {
      return fallo(c, 400, 'SOLICITUD_INVALIDA', 'Envía un archivo, un identificador UUID y la versión de plantilla 1 o 1.1.');
    }
    const versionPlantilla = version === '1.1' ? 1.1 : 1;
    c.set('objetivoImportacion', id.data);
    const extension = /\.(xlsx|pdf)$/i.exec(archivo.name)?.[1]?.toLowerCase();
    const mime = extension === 'pdf' ? mimePdf : mimeExcel;
    if (!extension || ![mime, 'application/octet-stream'].includes(archivo.type)) {
      return fallo(c, 415, 'FORMATO_NO_ADMITIDO', 'Selecciona un Excel (.xlsx) o un PDF (.pdf).');
    }
    if (archivo.size > limiteArchivo) return fallo(c, 413, 'LIMITE_EXCEDIDO', 'El archivo supera el límite de 5 MiB.');
    const datos = await archivo.arrayBuffer();
    const firma = Buffer.from(datos, 0, Math.min(datos.byteLength, 9)).toString('latin1');
    if (extension === 'pdf' && !/^%PDF-[12]\.\d[\r\n]/.test(firma)) {
      return fallo(c, 422, 'PDF_INVALIDO', 'El archivo no contiene un PDF válido. Pide el Excel del estándar.');
    }
    if (extension === 'xlsx' && !firma.startsWith('PK\x03\x04')) {
      return fallo(c, 422, 'LIBRO_INVALIDO', 'El archivo no contiene un libro Excel válido. Vuelve a guardarlo como .xlsx.');
    }
    const hash = huella(datos);
    const db = c.get('db');
    const supervisor = c.get('supervisor');
    const repetida = existente(db, supervisor, id.data, hash, versionPlantilla);
    if (repetida === 'colision') return idReutilizado(c);
    if (repetida) return c.json(repetida, 200);
    if (lecturas >= limiteLecturas) {
      c.header('Retry-After', '2');
      return fallo(c, 429, 'REINTENTAR', 'Ya se están revisando dos archivos. Vuelve a intentar en unos segundos.');
    }
    lecturas++;
    try {
      const lectura = await leerFueraDelServidor(datos, extension === 'pdf' ? 'pdf' : 'xlsx');
      if (!contextoVigente(c, contextoServidor(c))) {
        return fallo(c, 409, 'CONTEXTO_CAMBIO', 'La sesión cambió durante la lectura. Actualiza la página y vuelve a intentar.');
      }
      const resultado = prepararImportacion(db, supervisor, id.data, hash, versionPlantilla, lectura, config(c));
      if (resultado.informe === 'colision') return idReutilizado(c);
      return c.json(resultado.informe, resultado.nueva ? 201 : 200);
    } catch (error) {
      if (!(error instanceof LibroInvalido)) throw error;
      return fallo(c, error.codigo === 'LIMITE_EXCEDIDO' ? 413 : 422, error.codigo, error.message,
        error.paginasPdfOmitidas?.length ? {
          paginasPdfOmitidas: error.paginasPdfOmitidas, totalPaginasPdfOmitidas: error.totalPaginasPdfOmitidas,
        } : undefined);
    } finally {
      lecturas--;
    }
  })
  .get(`${ruta}/:id`, (c) => {
    const id = uuid.safeParse(c.req.param('id'));
    const parametros = new URL(c.req.url).searchParams;
    const pagina = consulta.safeParse(Object.fromEntries(parametros));
    if (!id.success || !pagina.success || parametros.size !== new Set(parametros.keys()).size) {
      return fallo(c, 400, 'SOLICITUD_INVALIDA', 'Comprueba el identificador y los parámetros de paginación.');
    }
    const db = c.get('db');
    const guardada = consultar(db, c.get('supervisor'), id.data);
    if (!guardada) return fallo(c, 404, 'NO_ENCONTRADO', 'No se encontró la importación.');
    return c.json(informeDe(db, guardada, pagina.data.despues, pagina.data.limite));
  })
  .post(`${ruta}/:id/aplicar`, cuerpoAcotado(64 * 1024), async (c) => {
    const id = uuid.safeParse(c.req.param('id'));
    if (!id.success) return fallo(c, 400, 'SOLICITUD_INVALIDA', 'El identificador de importación no es válido.');
    if (!/^application\/json(?:\s*;|$)/i.test(c.req.header('Content-Type') ?? '')) {
      return fallo(c, 415, 'FORMATO_NO_ADMITIDO', 'Envía la revisión como JSON.');
    }
    let contenido: unknown;
    try {
      contenido = await c.req.json();
    } catch {
      return fallo(c, 400, 'SOLICITUD_INVALIDA', 'El cuerpo debe ser JSON válido.');
    }
    const solicitud = solicitudAplicar.safeParse(contenido);
    if (!solicitud.success) {
      return fallo(c, 422, 'DATOS_INVALIDOS', 'Envía la revisión del informe que acabas de revisar.', {
        campos: solicitud.error.issues.map(({ path, code, message }) => ({ ruta: path.map(String).join('.'), codigo: code, mensaje: message })),
      });
    }
    if (!contextoVigente(c, contextoServidor(c))) {
      return fallo(c, 409, 'CONTEXTO_CAMBIO', 'La sesión cambió. Actualiza la página y vuelve a intentar.');
    }
    const resultado = aplicarImportacion(c.get('db'), c.get('supervisor'), id.data, solicitud.data.revision, config(c));
    if (resultado.estado === 'ausente') return fallo(c, 404, 'NO_ENCONTRADO', 'No se encontró la importación.');
    if (resultado.estado === 'desactualizada') {
      return fallo(c, 409, 'INFORME_DESACTUALIZADO', 'El catálogo o una intervención cambió. Vuelve a cargar el archivo para revisar el lote.', {
        id: id.data, revision: resultado.revision,
      });
    }
    return c.json(resultado.recibo);
  });
