import type Database from 'better-sqlite3';
import { z } from 'zod';
import { IntervencionSchema, ItemChecklistSchema, type Actividad } from '@compufest/dominio';
import { agruparPuntosPorActividad, claveActividad, claveCatalogo as clave, ItemChecklistCatalogoSchema, vincularPunto } from '@compufest/dominio/importacion';
import { DocumentoBusquedaSchema, type DocumentoBusqueda } from '../../../../../packages/dominio/src/busqueda/index.js';
import { catalogoReglasV1 } from '../../../../../packages/dominio/src/conflictos/catalogo.js';
import { conRequisitosDeSeguridad } from '../../../../../packages/dominio/src/inspeccion/index.js';
import { leerActividadesCatalogo } from '../catalogo-actividades.js';
import { resolverSesion } from '../registro-v2.js';

type FilaJSON = { contenido: string };
const maxDocumentosCatalogo = 8_000;
const maxDocumentosRegistro = 12_000;
const maxDocumentosAntecedentes = 8_000;
const maxCatalogosConsultasExactas = 8;
// Presupuesto por ventana, medido en bytes de JSON histórico antes de parsear.
const maxBytesCatalogosHistoricos = 64 * 1024 * 1024;

const CatalogoSchema = z.object({
  actividades: z.array(z.unknown()).default([]),
  checklist: z.array(z.unknown()).default([]),
});
const PlanBusqueda = z.object({
  empresa: z.string(), descripcion: z.string(), numeroIot: z.string().optional(),
  numeroOrden: z.string().optional(), codigoActividad: z.string().optional(), sistema: z.string().optional(),
});
const HallazgoBusquedaSchema = z.object({
  hallazgoId: z.uuidv4(), descripcion: z.string().trim().min(1), abierto: z.boolean(),
  severidad: z.enum(['menor', 'mayor', 'crítica']),
  clase: z.enum(['observacion', 'no_conformidad']),
});

function documentoPlan(plan: z.infer<typeof PlanBusqueda>, id: string): DocumentoBusqueda {
  return {
    id: `intervencion:${id}`, tipo: 'intervencion', titulo: plan.descripcion.trim() || 'Intervención',
    descripcion: [plan.sistema, plan.empresa].filter(Boolean).join(' · '),
    referencia: [plan.numeroIot, plan.numeroOrden, plan.codigoActividad].filter(Boolean).join(' · '),
    intervencionId: id,
  };
}

function* puntosCatalogo(checklist: readonly unknown[]) {
  for (const entrada of checklist) {
    const resultado = ItemChecklistCatalogoSchema.safeParse(entrada);
    if (resultado.success) yield resultado.data;
  }
}

function prepararCatalogo({ version, contenido }: FilaJSON & { version: number }) {
  const resultado = CatalogoSchema.safeParse(JSON.parse(contenido));
  if (!resultado.success) return;
  const { actividades, checklist } = resultado.data;
  const indice = leerActividadesCatalogo(actividades);
  const sellados = new Map<string, Set<string>>();
  let puntos: ReturnType<typeof agruparPuntosPorActividad> | undefined;
  function puntosSelladosPermitidos(key: string, actividad: Pick<Actividad, 'codigo' | 'requisitosSeguridad'>) {
    let permitidos = sellados.get(key);
    if (!permitidos) {
      puntos ??= agruparPuntosPorActividad(puntosCatalogo(checklist), indice);
      const lista = conRequisitosDeSeguridad(actividad, puntos.get(key) ?? []);
      permitidos = new Set(lista.map((punto) => JSON.stringify(ItemChecklistSchema.parse(punto))));
      sellados.set(key, permitidos);
    }
    return permitidos;
  }
  return { version, indice, checklist, puntosSelladosPermitidos };
}

function leerCatalogo(db: Database.Database) {
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'catalogos_v2'").get()) return;
  const fila = db.prepare<[], FilaJSON & { version: number }>('SELECT version, contenido FROM catalogos_v2 ORDER BY version DESC LIMIT 1').get();
  return fila && prepararCatalogo(fila);
}

function* documentosCatalogo(catalogo: NonNullable<ReturnType<typeof leerCatalogo>>, empresa: string | null): Generator<DocumentoBusqueda> {
  for (const [key, actividad] of catalogo.indice.porClave) {
    if (!actividad || (empresa !== null && clave(actividad.empresa) !== empresa)) continue;
    const { codigo, empresa: dueña, descripcion, sistema } = actividad;
    yield {
      id: `actividad:${key}`, tipo: 'actividad',
      titulo: descripcion?.trim() || codigo, descripcion: [sistema, dueña].filter(Boolean).join(' · '), referencia: codigo,
    };
  }
  for (const punto of puntosCatalogo(catalogo.checklist)) {
    const vinculo = vincularPunto(punto, catalogo.indice);
    if (!vinculo || (empresa !== null && clave(vinculo.actividad.empresa) !== empresa)) continue;
    const { codigoActividad, orden, item } = vinculo.punto;
    yield { id: `checklist:${JSON.stringify([clave(vinculo.actividad.empresa), clave(codigoActividad), orden])}`, tipo: 'checklist',
      titulo: item.trim() || `Punto ${orden}`, referencia: `${codigoActividad} · Punto ${orden}` };
  }
}

function documentosReglas(): DocumentoBusqueda[] {
  const { version, reglas } = catalogoReglasV1;
  return reglas.map(({ id, tipo, explicacion, fuente }) => ({
    id: `regla:${id}`, tipo: 'regla', titulo: tipo.replaceAll('_', ' '),
    descripcion: `Plantilla del catálogo · ${explicacion}`,
    referencia: `${id} · Catálogo de reglas v${version} · Validar con el Metro · ${fuente.referencia}`,
  }));
}

function* documentosHallazgos(intervencionId: string, hallazgos: readonly unknown[]): Generator<DocumentoBusqueda> {
  for (const dato of hallazgos) {
    const hallazgo = HallazgoBusquedaSchema.safeParse(dato);
    if (!hallazgo.success) continue;
    const { hallazgoId, clase, severidad, descripcion, abierto } = hallazgo.data;
    yield {
      id: `hallazgo:${intervencionId}:${hallazgoId}`, tipo: 'hallazgo', titulo: descripcion, intervencionId, hallazgoId,
      descripcion: `${abierto ? 'Abierto' : 'Cerrado'} · Severidad ${severidad}`,
      referencia: `${hallazgoId} · ${clase === 'no_conformidad' ? 'No conformidad' : 'Observación'} de inspección`,
    };
  }
}

const columnasPlan = `p.intervencion_id AS id, i.empresa_clave AS empresa, p.catalogo_version AS versionCatalogo,
  p.estado_json -> '$.planResuelto.entrada' AS entrada`;
type FilaPlan = { id: string; empresa: string; versionCatalogo: number; entrada: string | null };

function lectorPlanesExactos(db: Database.Database) {
  const leerVersion = db.prepare<[number], FilaJSON & { version: number }>('SELECT version, contenido FROM catalogos_v2 WHERE version = ?');
  const historicos = new Map<number, ReturnType<typeof prepararCatalogo>>();
  return lectorPlanes((version) => {
    let historico = historicos.get(version);
    // Las consultas exactas conservan un caché pequeño por ID o lote de alias.
    if (!historicos.delete(version)) {
      const fila = leerVersion.get(version);
      historico = fila && prepararCatalogo(fila);
    }
    historicos.set(version, historico);
    if (historicos.size > maxCatalogosConsultasExactas) historicos.delete(historicos.keys().next().value!);
    return historico;
  });
}

function lectorPlanes(catalogoDe: (version: number) => ReturnType<typeof prepararCatalogo>) {
  return (fila: FilaPlan) => {
    const resultado = PlanBusqueda.safeParse(fila.entrada === null ? undefined : JSON.parse(fila.entrada));
    if (!resultado.success || clave(resultado.data.empresa) !== fila.empresa) return;
    const entrada = resultado.data;
    const codigo = entrada.codigoActividad === undefined ? undefined : clave(entrada.codigoActividad);
    const version = codigo ? catalogoDe(fila.versionCatalogo) : undefined;
    const key = codigo && claveActividad(fila.empresa, codigo);
    const actividad = key ? version?.indice.porClave.get(key) : undefined;
    const documento = documentoPlan(actividad ? entrada : { ...entrada, codigoActividad: undefined }, fila.id);
    return { documento, entrada, codigo, actividad, version, key };
  };
}

function prepararHistoricos(db: Database.Database, versiones: readonly { catalogo_version: number }[]) {
  const catalogos = new Map<number, NonNullable<ReturnType<typeof prepararCatalogo>>>();
  const leer = db.prepare<[number, number], { contenido: string | null }>(`
    SELECT CASE WHEN octet_length(contenido) <= ? THEN contenido END AS contenido
    FROM catalogos_v2 WHERE version = ?
  `);
  let restantes = maxBytesCatalogosHistoricos;
  for (const { catalogo_version: version } of versiones) {
    const fila = leer.get(restantes, version);
    if (!fila) continue;
    // Se priorizan las versiones más recientes. Los planes sin catálogo conservan sus hallazgos.
    if (fila.contenido === null) return { catalogos, parcial: true };
    restantes -= Buffer.byteLength(fila.contenido);
    const catalogo = prepararCatalogo({ version, contenido: fila.contenido });
    if (catalogo) catalogos.set(version, catalogo);
  }
  return { catalogos, parcial: false };
}

function listaJSON(dato: string | null): unknown[] {
  const lista: unknown = dato === null ? undefined : JSON.parse(dato);
  return Array.isArray(lista) ? lista : [];
}

function* leerProyecciones(
  db: Database.Database, empresa: string | null, catalogo: ReturnType<typeof leerCatalogo>,
): Generator<DocumentoBusqueda, boolean> {
  const ambito = empresa === null ? '' : 'WHERE i.empresa_clave = @empresa';
  const ventana = `
    SELECT p.intervencion_id AS id, p.catalogo_version
    FROM proyecciones_v2 p JOIN identidades_v2 i ON i.id = p.intervencion_id
    ${ambito} ORDER BY p.ultimo_seq DESC LIMIT @limite
  `;
  const versiones = db.prepare<{ empresa: string | null; limite: number; vigente: number | null }, { catalogo_version: number }>(`
    SELECT DISTINCT catalogo_version FROM (${ventana})
    WHERE catalogo_version IS NOT @vigente ORDER BY catalogo_version DESC
  `).all({ empresa, limite: maxDocumentosRegistro, vigente: catalogo?.version ?? null });
  const { catalogos, parcial } = prepararHistoricos(db, versiones);
  const resolver = lectorPlanes((version) => version === catalogo?.version ? catalogo : catalogos.get(version));
  const claves = db.prepare<{ empresa: string | null; limite: number }, { id: string }>(ventana)
    .iterate({ empresa, limite: maxDocumentosRegistro + 1 });
  const leer = db.prepare<[string], FilaPlan & { checklist: string | null; hallazgos: string | null }>(`
    SELECT ${columnasPlan},
      p.estado_json -> '$.checklist' AS checklist,
      p.estado_json -> '$.hallazgos' AS hallazgos
    FROM proyecciones_v2 p JOIN identidades_v2 i ON i.id = p.intervencion_id
    WHERE p.intervencion_id = ?
  `);
  let leidas = 0;
  for (const { id } of claves) {
    // El presupuesto de filas también se aplica si hay proyecciones inválidas.
    if (leidas++ === maxDocumentosRegistro) return true;
    const fila = leer.get(id)!;
    const plan = resolver(fila);
    if (!plan) continue;
    const { documento, entrada, codigo, actividad, version, key } = plan;
    yield documento;
    yield* documentosHallazgos(id, listaJSON(fila.hallazgos));
    if (!actividad || !version || !codigo || !key) continue;
    // Una proyección anterior pudo sellar puntos ajenos al resolver solo por código.
    const permitidos = version.indice.porCodigo.get(codigo) === null
      ? version.puntosSelladosPermitidos(key, actividad) : undefined;
    for (const punto of listaJSON(fila.checklist)) {
      const item = ItemChecklistSchema.safeParse(punto);
      if (!item.success || clave(item.data.codigoActividad) !== codigo) continue;
      if (permitidos && !permitidos.has(JSON.stringify(item.data))) continue;
      const { orden, item: titulo, codigoActividad } = item.data;
      yield {
        id: `checklist-intervencion:${JSON.stringify([id, orden])}`, tipo: 'checklist',
        titulo: titulo.trim() || `Punto ${orden}`,
        referencia: [entrada.numeroIot ?? entrada.numeroOrden, codigoActividad, `Punto ${orden}`].filter(Boolean).join(' · '),
        intervencionId: id,
      };
    }
  }
  return parcial;
}

function* leerLegado(
  db: Database.Database, empresa: string | null, catalogo: ReturnType<typeof leerCatalogo>,
): Generator<DocumentoBusqueda> {
  const filas = db.prepare<[], FilaJSON>("SELECT payload AS contenido FROM eventos WHERE tipo = 'intervencion-programada' ORDER BY rowid DESC").iterate();
  for (const { contenido } of filas) {
    const plan = IntervencionSchema.safeParse(JSON.parse(contenido));
    if (!plan.success || (empresa !== null && clave(plan.data.empresa) !== empresa)) continue;
    const { codigoActividad, ...entrada } = plan.data;
    const actividad = codigoActividad && catalogo?.indice.porClave.get(claveActividad(entrada.empresa, codigoActividad));
    yield documentoPlan(actividad ? plan.data : entrada, (entrada.numeroIot ?? entrada.numeroOrden)!);
  }
}

function* leerAntecedentes(db: Database.Database, empresa: string | null): Generator<DocumentoBusqueda> {
  const consulta = `
    SELECT tipo || ':' || id AS id, tipo, titulo, descripcion, referencia
    FROM antecedentes_busqueda
  `;
  const orden = 'ORDER BY rowid DESC';
  const filas = empresa === null ? db.prepare(`${consulta} ${orden}`).iterate() :
    db.prepare(`${consulta} WHERE empresa_clave = ? ${orden}`).iterate(empresa);
  for (const fila of filas) {
    const { descripcion, referencia, ...resto } = fila as Record<string, unknown>;
    yield DocumentoBusquedaSchema.parse({ ...resto, descripcion: descripcion ?? undefined, referencia: referencia ?? undefined });
  }
}

export function leerCorpusBusqueda(db: Database.Database, cabeceras: Headers) {
  return db.transaction(() => {
    const { actor } = resolverSesion(db, cabeceras, false);
    const empresa = actor.empresa ?? null;
    const documentos = documentosReglas();

    function agregar(fuente: Generator<DocumentoBusqueda, boolean | void>, maximo: number) {
      const hasta = documentos.length + maximo;
      try {
        for (;;) {
          const paso = fuente.next();
          if (paso.done) return paso.value === true;
          if (documentos.length === hasta) return true;
          documentos.push(paso.value);
        }
      } finally {
        fuente.return(undefined);
      }
    }

    const catalogo = leerCatalogo(db);
    const hayPlanesV2 = !!db.prepare('SELECT 1 FROM proyecciones_v2 LIMIT 1').get();
    const catalogoParcial = catalogo ? agregar(documentosCatalogo(catalogo, empresa), maxDocumentosCatalogo) : false;
    const registro = hayPlanesV2 ? leerProyecciones(db, empresa, catalogo) : leerLegado(db, empresa, catalogo);
    const registroParcial = agregar(registro, maxDocumentosRegistro);
    const antecedentesParciales = agregar(leerAntecedentes(db, empresa), maxDocumentosAntecedentes);
    documentos.sort((a, b) => a.id.localeCompare(b.id));
    return { empresa, documentos, hayPlanesV2, registroParcial, antecedentesParciales,
      parcial: catalogoParcial || registroParcial || antecedentesParciales };
  })();
}

export function leerPlanPorId(db: Database.Database, empresa: string | null, id: string) {
  const fila = db.prepare<{ empresa: string | null; id: string }, FilaPlan>(`
    SELECT ${columnasPlan} FROM proyecciones_v2 p JOIN identidades_v2 i ON i.id = p.intervencion_id
    WHERE p.intervencion_id = @id AND (@empresa IS NULL OR i.empresa_clave = @empresa)
  `).get({ empresa, id });
  return fila ? lectorPlanesExactos(db)(fila)?.documento : undefined;
}

export function leerPlanesPorAlias(db: Database.Database, empresa: string | null, texto: string, limite: number) {
  const valor = clave(texto);
  // La guía puede enviar varios identificadores de orden o IOT en una misma consulta.
  const valores = [valor, ...valor.split(/\s+/u).filter((token) => token !== valor && token.includes('-') && /\p{N}/u.test(token))];
  const ambito = empresa === null ? '' : 'AND a.empresa_clave = @empresa';
  const filas = db.prepare<{ empresa: string | null; valores: string; limite: number }, FilaPlan & { valor: string }>(`
    SELECT ${columnasPlan}, a.valor
    FROM alias_v2 a JOIN identidades_v2 i ON i.id = a.intervencion_id AND i.empresa_clave = a.empresa_clave
    JOIN proyecciones_v2 p ON p.intervencion_id = a.intervencion_id
    WHERE a.valor IN (SELECT value FROM json_each(@valores)) ${ambito}
    ORDER BY a.valor, a.empresa_clave, a.tipo LIMIT @limite
  `).iterate({ empresa, valores: JSON.stringify(valores), limite: limite * 2 });
  const resolver = lectorPlanesExactos(db);
  const documentos = new Map<string, DocumentoBusqueda>();
  for (const fila of filas) {
    const plan = resolver(fila);
    if (!plan) continue;
    const { numeroIot, numeroOrden } = plan.entrada;
    if ([numeroIot, numeroOrden].some((alias) => alias !== undefined && clave(alias) === fila.valor)) {
      documentos.set(fila.id, plan.documento);
    }
    if (documentos.size === limite) break;
  }
  return [...documentos.values()];
}
