import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { crearIndiceBusqueda, TipoBusquedaSchema, type Vectorizar } from '../../../../packages/dominio/src/busqueda/index.js';
import type { EntornoApi } from '../entorno.js';
import { ErrorRegistro } from './error-registro-v2.js';
import { leerCorpusBusqueda, leerPlanesPorAlias, leerPlanPorId } from './busqueda/documentos.js';
import { ColaModeloLlena, vectorizarLocal } from './busqueda/modelo.js';

const Consulta = z.strictObject({
  q: z.string().trim().min(1).max(300),
  tipo: TipoBusquedaSchema.optional(),
  limite: z.string().regex(/^\d{1,2}$/).transform(Number).pipe(z.number().int().min(1).max(50)).optional(),
});
type Indice = ReturnType<typeof crearIndiceBusqueda>;
type Ambito = Omit<ReturnType<typeof leerCorpusBusqueda>, 'documentos'>;
type EntradaIndice = Ambito & { huella: string; indice: Promise<Indice> };
const maxDocumentosSemanticos = 5_000;
const maxAmbitosEnCache = 8;

export function crearRutasBusqueda(vectorizar?: Vectorizar) {
  const cache = new WeakMap<Database.Database, {
    cambio: string;
    porActor: Map<string, string | null>;
    porEmpresa: Map<string | null, EntradaIndice>;
  }>();

  function indicePara(c: Context<EntornoApi>) {
    const db = c.get('db');
    const actor = c.req.header('X-Actor-Id') ?? '';
    if (!actor) throw new ErrorRegistro(401, 'ACTOR_NO_RECONOCIDO', 'Selecciona un actor válido para buscar.');

    // data_version cubre otras conexiones; total_changes() cubre esta conexión.
    const cambio = `${db.pragma('data_version', { simple: true })}:${db.prepare('SELECT total_changes()').pluck().get()}`;
    let indices = cache.get(db);
    if (!indices) {
      indices = { cambio, porActor: new Map(), porEmpresa: new Map() };
      cache.set(db, indices);
    } else if (indices.cambio !== cambio) {
      indices.cambio = cambio;
      indices.porActor.clear();
    }
    const porEmpresa = indices.porEmpresa;
    const empresaValidada = indices.porActor.get(actor);
    const validado = empresaValidada === undefined ? undefined : porEmpresa.get(empresaValidada);
    if (validado) {
      porEmpresa.delete(validado.empresa);
      porEmpresa.set(validado.empresa, validado);
      return validado;
    }

    const { documentos, ...ambito } = leerCorpusBusqueda(db, c.req.raw.headers);
    const { empresa } = ambito;
    const hash = createHash('sha256');
    hash.update(JSON.stringify(ambito));
    for (let inicio = 0; inicio < documentos.length; inicio += 512) {
      hash.update(JSON.stringify(documentos.slice(inicio, inicio + 512)));
    }
    const huella = hash.digest('hex');
    const vigente = porEmpresa.get(empresa);
    indices.porActor.set(actor, empresa);
    porEmpresa.delete(empresa);
    if (vigente?.huella === huella) {
      porEmpresa.set(empresa, vigente);
      return vigente;
    }

    let colaLlena = false;
    const modelo = vectorizar && !ambito.parcial && documentos.length <= maxDocumentosSemanticos
      ? ((textos, uso) => vectorizar(textos, uso).catch((error: unknown) => {
          if (uso === 'passage' && error instanceof ColaModeloLlena) colaLlena = true;
          throw error;
        })) satisfies Vectorizar
      : undefined;
    const indice = crearIndiceBusqueda(modelo);
    const preparado = indice.indexar(documentos).then(() => {
      if (colaLlena && porEmpresa.get(empresa)?.indice === preparado) porEmpresa.delete(empresa);
      return indice;
    });
    const entrada = { ...ambito, huella, indice: preparado };
    porEmpresa.set(empresa, entrada);
    if (porEmpresa.size > maxAmbitosEnCache) porEmpresa.delete(porEmpresa.keys().next().value!);
    return entrada;
  }

  return new Hono<EntornoApi>()
    .use('/busqueda', async (c, next) => { c.header('Cache-Control', 'no-store'); await next(); })
    .use('/busqueda/*', async (c, next) => { c.header('Cache-Control', 'no-store'); await next(); })
    .onError((error, c) => error instanceof ErrorRegistro
      ? c.json({ error: error.message }, error.status)
      : c.json({ error: 'No se pudo leer el índice de búsqueda.' }, 500))
    .get('/busqueda', async (c) => {
      const query = new URL(c.req.url).searchParams;
      const consulta = Consulta.safeParse(Object.fromEntries(query));
      if (!consulta.success || query.size !== new Set(query.keys()).size) {
        return c.json({ error: 'Revisa el texto y los filtros de búsqueda.' }, 400);
      }
      const { q, ...filtros } = consulta.data;
      const entrada = indicePara(c);
      if (entrada.registroParcial && entrada.hayPlanesV2 && (!filtros.tipo || filtros.tipo === 'intervencion')) {
        const exactos = leerPlanesPorAlias(c.get('db'), entrada.empresa, q, filtros.limite ?? 12);
        if (exactos.length) {
          const indiceExacto = crearIndiceBusqueda();
          await indiceExacto.indexar(exactos);
          return c.json({ ...await indiceExacto.buscar(q, filtros), parcial: true });
        }
      }
      const resultado = await (await entrada.indice).buscar(q, filtros);
      return c.json(entrada.parcial ? { ...resultado, parcial: true } : resultado);
    })
    .get('/busqueda/parecidos/:id', async (c) => {
      const id = c.req.param('id');
      if (!id.trim() || id.length > 200) return c.json({ error: 'Identificador de intervención inválido.' }, 400);
      const entrada = indicePara(c);
      const fueraDeVentana = entrada.registroParcial && entrada.hayPlanesV2
        ? leerPlanPorId(c.get('db'), entrada.empresa, id) : undefined;
      const respuesta = await (await entrada.indice).parecidos(`intervencion:${id}`, fueraDeVentana);
      if (!respuesta) return c.json({ error: 'No se encontró la intervención.' }, 404);
      return c.json(entrada.antecedentesParciales ? { ...respuesta, parcial: true } : respuesta);
    });
}

export const busqueda = crearRutasBusqueda(vectorizarLocal);
