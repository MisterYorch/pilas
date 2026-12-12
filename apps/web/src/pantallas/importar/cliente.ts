import { InformeSchema, PaginaPdfOmitidaSchema, ReciboSchema, type PaginaPdfOmitida } from '@compufest/dominio/importacion/protocolo';

const base = '/api/v2/importaciones';

export class ErrorPaginasPdf extends Error {
  constructor(mensaje: string, readonly paginas: PaginaPdfOmitida[], readonly total: number) {
    super(mensaje);
  }
}

async function json(respuesta: Response): Promise<unknown> {
  if (respuesta.ok) return respuesta.json();
  const resultado = await respuesta.json().catch(() => undefined);
  const mensaje: unknown = resultado?.error?.mensaje;
  if (respuesta.status === 422 && typeof mensaje === 'string') {
    const detalles = resultado?.error?.detalles;
    const paginas = PaginaPdfOmitidaSchema.array().nonempty().safeParse(detalles?.paginasPdfOmitidas);
    if (paginas.success) {
      const total: unknown = detalles.totalPaginasPdfOmitidas;
      throw new ErrorPaginasPdf(mensaje, paginas.data, typeof total === 'number' ? total : paginas.data.length);
    }
  }
  if (respuesta.status < 500 && typeof mensaje === 'string') throw new Error(mensaje);
  if (respuesta.status === 413) throw new Error('El reporte supera la capacidad de lectura. Divide el archivo en lotes menores.');
  throw new Error('El servidor no pudo responder. Vuelve a intentarlo.');
}

async function cabeceras(actorId: string): Promise<Headers> {
  const headers = new Headers({ 'X-Actor-Id': actorId });
  const sesion = await json(await fetch('/api/v2/sesion', { headers, cache: 'no-store' }));
  if (typeof sesion !== 'object' || !sesion || !('servidorId' in sesion) || !('revisionPermisos' in sesion)
    || typeof sesion.servidorId !== 'string' || typeof sesion.revisionPermisos !== 'string') {
    throw new Error('La sesión no está disponible. Actualiza la página y vuelve a intentarlo.');
  }
  headers.set('X-Servidor-Id', sesion.servidorId);
  headers.set('X-Revision-Permisos', sesion.revisionPermisos);
  return headers;
}

export async function preparar(actor: string, archivo: File, id: string) {
  const headers = await cabeceras(actor);
  const body = new FormData();
  body.set('archivo', archivo);
  body.set('id', id);
  body.set('versionPlantilla', '1.1');
  const inicial = InformeSchema.parse(await json(await fetch(base, { method: 'POST', headers, body })));
  const filas = [...inicial.filas];
  let pagina = inicial;
  while (pagina.hayMas) {
    const siguiente = InformeSchema.parse(await json(await fetch(
      `${base}/${inicial.id}?despues=${pagina.siguiente}&limite=200`, { headers, cache: 'no-store' },
    )));
    if (siguiente.siguiente <= pagina.siguiente || siguiente.revision !== inicial.revision) {
      throw new Error('El informe cambió durante la lectura. Vuelve a revisar el archivo.');
    }
    filas.push(...siguiente.filas);
    pagina = siguiente;
  }
  return { ...pagina, filas };
}

export async function aplicar(actor: string, id: string, revision: string) {
  const headers = await cabeceras(actor);
  headers.set('Content-Type', 'application/json');
  return ReciboSchema.parse(await json(await fetch(`${base}/${id}/aplicar`, {
    method: 'POST', headers, body: JSON.stringify({ revision }),
  })));
}
