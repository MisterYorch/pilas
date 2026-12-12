import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  canonico, claveAlias, columnasAlias, validarLibro, versionValidador,
  type CatalogoImportacion, type ConfigImportacion, type HojaExcel,
  type PlanImportado, type PlanVigente, type TipoAlias, type ValidacionImportacion,
} from '@compufest/dominio/importacion';
import type { DiagnosticosPdf, FilaInforme, Informe, Recibo, TablaPdf } from '@compufest/dominio/importacion/protocolo';
import { clave } from '../../../../../packages/dominio/src/importacion/filas.js';
import { filasDe } from '../../../../../packages/dominio/src/importacion/hojas.js';
import { zonasComoLista } from './zonas-estacion.js';

type PlanVigenteGuardado = Omit<PlanVigente, 'planResuelto'> & {
  planResuelto: Omit<PlanVigente['planResuelto'], 'entrada'> & {
    entrada: Omit<PlanVigente['planResuelto']['entrada'], 'zonasEstacion'> & { zonasEstacion?: string | string[] };
  };
};

export interface Supervisor {
  id: string;
  revisionPermisos: string;
}

type VersionPlantilla = Informe['versionPlantilla'];

interface ImportacionGuardada {
  id: string;
  actor_id: string;
  archivo_sha256: string;
  plantilla_version: VersionPlantilla;
  validador_version: string;
  revision: string;
  pdf_json: string | null;
  resumen_json: string;
  preparado_en: string;
  recibo_json: string | null;
}

interface CatalogoGuardado {
  version: number;
  contenido: string;
}

interface Lote extends DiagnosticosPdf {
  hojas: HojaExcel[];
}

type AliasBuscado = readonly [empresa: string, tipo: TipoAlias, valor: string];
const columnasInforme = 'id, actor_id, archivo_sha256, plantilla_version, validador_version, revision, pdf_json, resumen_json, preparado_en, recibo_json';
const FILAS_POR_LOTE_DE_ESCRITURA = 100;

export function huella(datos: string | ArrayBuffer): string {
  return createHash('sha256').update(typeof datos === 'string' ? datos : Buffer.from(datos)).digest('hex');
}

function catalogoActual(db: Database.Database): CatalogoGuardado {
  const guardada = db.prepare('SELECT version, contenido FROM catalogos_v2 ORDER BY version DESC LIMIT 1').get() as CatalogoGuardado | undefined;
  return guardada ?? { version: 0, contenido: '{"zonas":[],"actividades":[],"checklist":[]}' };
}

function leerAliasesDelLote(db: Database.Database, { hojas }: Lote) {
  const claves = new Map<string, AliasBuscado>();
  const hoja = hojas.find(({ nombre }) => nombre === 'intervenciones');
  for (const { fila, datos } of hoja ? filasDe(hoja) : []) {
    if (fila.decision !== 'valida' || typeof datos.empresa !== 'string') continue;
    const empresa = clave(datos.empresa);
    for (const tipo of Object.keys(columnasAlias) as TipoAlias[]) {
      const dato = datos[columnasAlias[tipo]];
      if (typeof dato !== 'string') continue;
      const alias = [empresa, tipo, clave(dato)] as const;
      claves.set(claveAlias(...alias), alias);
    }
  }

  const filas = db.prepare<[string, string], { empresa_clave: string; tipo: string; valor: string; intervencion_id: string }>(`
    SELECT a.empresa_clave, a.tipo, a.valor, a.intervencion_id
    FROM json_each(?) c JOIN alias_v2 a ON a.empresa_clave = c.value ->> '$[0]'
      AND a.tipo = c.value ->> '$[1]' AND a.valor = c.value ->> '$[2]'
    UNION ALL
    SELECT a.empresa_clave, 'aviso', a.valor, a.intervencion_id
    FROM json_each(?) c JOIN alias_aviso_v2 a ON a.empresa_clave = c.value ->> '$[0]'
      AND c.value ->> '$[1]' = 'aviso' AND a.valor = c.value ->> '$[2]'
  `);
  const buscadas = JSON.stringify([...claves.values()]);
  const aliases = new Map<string, string>();
  for (const { empresa_clave, tipo, valor, intervencion_id } of filas.iterate(buscadas, buscadas)) {
    aliases.set(claveAlias(empresa_clave, tipo, valor), intervencion_id);
  }
  return aliases;
}

function leerPlanesDelLote(db: Database.Database, ids: Set<string>) {
  const filas = db.prepare<[string], {
    intervencion_id: string; version: number; estado: string; estado_json: string; tiene_campo: number;
  }>(`
    SELECT p.intervencion_id, p.version, p.estado, p.estado_json,
      CASE WHEN p.estado = 'planificada' THEN EXISTS (
        SELECT 1 FROM eventos_v2 e WHERE e.intervencion_id = p.intervencion_id
        AND e.tipo NOT IN ('intervencion-planificada', 'intervencion-replanificada', 'comentario-agregado')
      ) ELSE 0 END AS tiene_campo
    FROM json_each(?) i JOIN proyecciones_v2 p ON p.intervencion_id = i.value
  `).iterate(JSON.stringify([...ids]));
  const planes = new Map<string, PlanVigente>();
  for (const fila of filas) {
    const estado = JSON.parse(fila.estado_json) as PlanVigenteGuardado;
    const { zonasEstacion, ...entrada } = estado.planResuelto.entrada;
    planes.set(fila.intervencion_id, {
      planResuelto: {
        ...estado.planResuelto,
        entrada: { ...entrada, zonasEstacion: Array.isArray(zonasEstacion) ? zonasEstacion.join(', ') : zonasEstacion },
      },
      checklist: estado.checklist, version: estado.version ?? fila.version,
      estado: fila.tiene_campo ? 'campo_iniciado' : fila.estado,
    });
  }
  return planes;
}

function evaluar(db: Database.Database, lote: Lote, config: ConfigImportacion) {
  const catalogo = catalogoActual(db);
  const aliases = leerAliasesDelLote(db, lote);
  const planes = leerPlanesDelLote(db, new Set(aliases.values()));
  return validarLibro(lote.hojas, { catalogo: JSON.parse(catalogo.contenido) as CatalogoImportacion, aliases, planes }, config);
}

function revision(informe: ValidacionImportacion, actor: Supervisor, config: ConfigImportacion) {
  return huella(canonico({
    filas: informe.filas, observadas: informe.observadas, revisionPermisos: actor.revisionPermisos,
    config, validador: versionValidador,
  }));
}

export function consultar(db: Database.Database, actor: Supervisor, id: string): ImportacionGuardada | undefined {
  return db.prepare(`SELECT ${columnasInforme} FROM importaciones_v2 WHERE id = ? AND actor_id = ?`).get(id, actor.id) as ImportacionGuardada | undefined;
}

function leerLote(db: Database.Database, id: string): Lote {
  const { contexto_json } = db.prepare('SELECT contexto_json FROM importaciones_v2 WHERE id = ?').get(id) as { contexto_json: string };
  return JSON.parse(contexto_json) as Lote;
}

type DetalleFila = Pick<FilaInforme, 'pdf' | 'ubicacionOriginal'>;
type ResumenPdf = DiagnosticosPdf & Pick<Informe, 'tablasPdf'>;

function detallesDe({ hojas, ...diagnosticos }: Lote) {
  const tablasPdf: TablaPdf[] = [];
  const datosPdf = new Map<string, { columnas: TablaPdf['columnas']; filas: Map<number, HojaExcel['filas'][number]> }>();
  for (const { nombre, filas, columnasPdf } of hojas) {
    if (!columnasPdf) continue;
    tablasPdf.push({ hoja: nombre, columnas: columnasPdf });
    datosPdf.set(nombre, { columnas: columnasPdf, filas: new Map(filas.map((fila) => [fila.fila, fila])) });
  }
  const resumen: ResumenPdf = { ...diagnosticos, tablasPdf: tablasPdf.length ? tablasPdf : undefined };
  function detalleFila(fila: Pick<FilaInforme, 'hoja' | 'fila' | 'decision' | 'ubicacionOriginal'>): DetalleFila {
    const tabla = datosPdf.get(fila.hoja);
    const extraida = tabla?.filas.get(fila.fila);
    const pdf = tabla && extraida?.ubicacionPdf ? {
      ...extraida.ubicacionPdf,
      celdas: fila.decision === 'cabecera' ? [] : extraida.celdas.flatMap(([indice, valor]) => {
        const columna = tabla.columnas[indice - 1]?.columna;
        return columna && typeof valor === 'string' ? [[columna, valor] as [string, string]] : [];
      }),
    } : undefined;
    return { pdf, ubicacionOriginal: fila.ubicacionOriginal };
  }
  return { resumen, detalleFila };
}

export function informeDe(db: Database.Database, guardada: ImportacionGuardada, despues = 0, limite = 100): Informe {
  const filas = (db.prepare(`
    SELECT posicion, hoja, fila, decision, avisos_json, detalle_json FROM filas_importacion_v2
    WHERE importacion_id = ? AND posicion > ? ORDER BY posicion LIMIT ?
  `).all(guardada.id, despues, limite + 1) as Array<Omit<FilaInforme, 'avisos'> & { avisos_json: string; detalle_json: string | null }>);
  const hayMas = filas.length > limite;
  if (hayMas) filas.pop();
  const historico = guardada.pdf_json === null ? detallesDe(leerLote(db, guardada.id)) : undefined;
  const pdf = guardada.pdf_json !== null ? JSON.parse(guardada.pdf_json) as ResumenPdf : historico?.resumen;
  const recibo = guardada.recibo_json ? JSON.parse(guardada.recibo_json) as Recibo : null;
  return {
    id: guardada.id, versionPlantilla: guardada.plantilla_version, versionValidador: guardada.validador_version,
    archivoSha256: guardada.archivo_sha256, revision: guardada.revision, estado: recibo ? 'aplicada' : 'preparada',
    preparadoEn: guardada.preparado_en, resumen: JSON.parse(guardada.resumen_json) as Informe['resumen'],
    ...pdf,
    filas: filas.map(({ avisos_json, detalle_json, ...fila }): FilaInforme => ({
      ...fila, avisos: JSON.parse(avisos_json) as FilaInforme['avisos'],
      ...(detalle_json ? JSON.parse(detalle_json) as DetalleFila : historico?.detalleFila(fila)),
    })),
    siguiente: filas.at(-1)?.posicion ?? despues, hayMas, recibo,
  };
}

export function existente(db: Database.Database, actor: Supervisor, id: string, hash: string, version: VersionPlantilla) {
  const guardada = db.prepare(`SELECT ${columnasInforme} FROM importaciones_v2 WHERE id = ?`).get(id) as ImportacionGuardada | undefined;
  if (!guardada) return undefined;
  if (guardada.actor_id !== actor.id || guardada.archivo_sha256 !== hash || guardada.plantilla_version !== version) return 'colision' as const;
  return informeDe(db, guardada);
}

export function prepararImportacion(
  db: Database.Database, actor: Supervisor, id: string, hash: string, version: VersionPlantilla, lote: Lote, config: ConfigImportacion,
) {
  return db.transaction(() => {
    const repetida = existente(db, actor, id, hash, version);
    if (repetida) return { nueva: false, informe: repetida } as const;
    const validacion = evaluar(db, lote, config);
    const preparada = new Date().toISOString();
    const revisionPreparada = revision(validacion, actor, config);
    const resumen = JSON.stringify(validacion.resumen);
    const contexto = JSON.stringify(lote);
    const detalles = detallesDe(lote);
    const pdf = JSON.stringify(detalles.resumen);
    db.prepare(`
      INSERT INTO importaciones_v2 (id, actor_id, archivo_sha256, plantilla_version, validador_version, revision, contexto_json, resumen_json, preparado_en, pdf_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, actor.id, hash, version, versionValidador, revisionPreparada, contexto, resumen, preparada, pdf);
    const insertar = db.prepare(`
      INSERT INTO filas_importacion_v2 (importacion_id, posicion, hoja, fila, decision, normalizada_json, avisos_json, detalle_json)
      SELECT ?, value ->> '$[0]', value ->> '$[1]', value ->> '$[2]', value ->> '$[3]',
        value ->> '$[4]', value ->> '$[5]', value ->> '$[6]' FROM json_each(?)
    `);
    for (let inicio = 0; inicio < validacion.filas.length; inicio += FILAS_POR_LOTE_DE_ESCRITURA) {
      const filas = validacion.filas.slice(inicio, inicio + FILAS_POR_LOTE_DE_ESCRITURA).map((fila) => [
        fila.posicion, fila.hoja, fila.fila, fila.decision,
        fila.normalizada === undefined ? null : JSON.stringify(fila.normalizada), JSON.stringify(fila.avisos),
        fila.ubicacionOriginal || detalles.resumen.tablasPdf ? JSON.stringify(detalles.detalleFila(fila)) : null,
      ]);
      insertar.run(id, JSON.stringify(filas));
    }
    return { nueva: true, informe: informeDe(db, {
      id, actor_id: actor.id, archivo_sha256: hash, plantilla_version: version, validador_version: versionValidador,
      revision: revisionPreparada, pdf_json: pdf, resumen_json: resumen, preparado_en: preparada, recibo_json: null,
    }) } as const;
  }).immediate();
}

function guardarPlanes(
  db: Database.Database, filas: ValidacionImportacion['filas'], versionCatalogo: number, actor: Supervisor, importacionId: string, fecha: string,
) {
  const identidad = db.prepare('INSERT OR IGNORE INTO identidades_v2 (id, empresa_clave) VALUES (?, ?)');
  const vincular = db.prepare(`
    INSERT INTO alias_v2 (empresa_clave, tipo, valor, intervencion_id) VALUES (?, ?, ?, ?)
    ON CONFLICT (empresa_clave, tipo, valor) DO NOTHING
  `);
  const vincularAviso = db.prepare(`
    INSERT INTO alias_aviso_v2 (empresa_clave, valor, intervencion_id) VALUES (?, ?, ?)
    ON CONFLICT (empresa_clave, valor) DO NOTHING
  `);
  const evento = db.prepare(`
    INSERT INTO eventos_v2 (id, intervencion_id, version, esquema, tipo, actor_id, rol,
      revision_permisos, sincronizado_en, huella_solicitud, datos_json, avisos_json, importacion_id)
    VALUES (?, ?, ?, 2, ?, ?, 'supervisor', ?, ?, ?, ?, '[]', ?)
  `);
  const anterior = db.prepare(`
    SELECT version, COALESCE(json_extract(estado_json, '$.comentarios'), 0) AS comentarios
    FROM proyecciones_v2 WHERE intervencion_id = ?
  `);
  const proyeccion = db.prepare(`
    INSERT INTO proyecciones_v2 (intervencion_id, version, ultimo_seq, catalogo_version, inicio_utc,
      fin_utc, zona, sistema_clave, estado, estado_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planificada', ?)
    ON CONFLICT(intervencion_id) DO UPDATE SET version=excluded.version, ultimo_seq=excluded.ultimo_seq,
      catalogo_version=excluded.catalogo_version, inicio_utc=excluded.inicio_utc, fin_utc=excluded.fin_utc,
      zona=excluded.zona, sistema_clave=excluded.sistema_clave, estado_json=excluded.estado_json
  `);
  for (const fila of filas) {
    if (fila.hoja !== 'intervenciones' || fila.decision !== 'valida') continue;
    const { aliases, idVigente, versionBase, checklist, entrada, ...tiempo } = fila.normalizada as PlanImportado;
    const planResuelto = { ...tiempo, entrada: { ...entrada, zonasEstacion: zonasComoLista(entrada.zonasEstacion) } };
    const id = idVigente ?? randomUUID();
    const vigente = idVigente ? anterior.get(idVigente) as { version: number; comentarios: number } : undefined;
    const version = versionBase + 1;
    const versionRegistro = (vigente?.version ?? 0) + 1;
    if (!idVigente) identidad.run(id, aliases[0]!.empresa);
    for (const alias of aliases) {
      if (alias.tipo === 'aviso') vincularAviso.run(alias.empresa, alias.valor, id);
      else vincular.run(alias.empresa, alias.tipo, alias.valor, id);
    }
    const datos = canonico({ plan: planResuelto.entrada, planResuelto, checklist, versionCatalogo });
    const seq = evento.run(randomUUID(), id, versionRegistro, idVigente ? 'intervencion-replanificada' : 'intervencion-planificada',
      actor.id, actor.revisionPermisos, fecha, huella(datos), datos, importacionId).lastInsertRowid;
    proyeccion.run(id, versionRegistro, seq, versionCatalogo, planResuelto.inicioUtc, planResuelto.finUtc, planResuelto.zona.codigo,
      planResuelto.entrada.sistema?.normalize('NFC').toLowerCase() ?? null, JSON.stringify({
        id, version, ultimoSeq: String(seq), planResuelto, versionCatalogo, checklist, estado: 'planificada',
        ...(version !== versionRegistro ? { versionRegistro } : {}),
        comentarios: vigente?.comentarios ?? 0,
        respuestas: [], hallazgos: [], custodia: [], evaluacionUltima: null,
      }));
  }
}

export function aplicarImportacion(db: Database.Database, actor: Supervisor, id: string, revisionPedida: string, config: ConfigImportacion) {
  return db.transaction(() => {
    const guardada = consultar(db, actor, id);
    if (!guardada) return { estado: 'ausente' } as const;
    const desactualizada = { estado: 'desactualizada', revision: guardada.revision } as const;
    if (guardada.revision !== revisionPedida) return desactualizada;
    if (guardada.recibo_json) return { estado: 'aplicada', recibo: JSON.parse(guardada.recibo_json) as Recibo } as const;
    const actual = evaluar(db, leerLote(db, id), config);
    if (revision(actual, actor, config) !== guardada.revision) return desactualizada;

    const fecha = new Date().toISOString();
    const catalogo = catalogoActual(db);
    const catalogoNuevo = canonico(actual.catalogo);
    let versionCatalogo = catalogo.version;
    if (canonico(JSON.parse(catalogo.contenido)) !== catalogoNuevo) {
      db.prepare('INSERT INTO catalogos_v2 (version, importacion_id, contenido) VALUES (?, ?, ?)').run(++versionCatalogo, id, catalogoNuevo);
    }
    guardarPlanes(db, actual.filas, versionCatalogo, actor, id, fecha);
    const { corte } = db.prepare('SELECT CAST(COALESCE(MAX(seq), 0) AS TEXT) AS corte FROM eventos_v2').get() as { corte: string };
    const recibo: Recibo = {
      id, revision: guardada.revision, aplicadoEn: fecha,
      filasAplicadas: actual.resumen.validas, filasSinCambio: actual.resumen.sinCambio, filasInvalidas: actual.resumen.invalidas,
      corteSeq: corte, versionCatalogo,
    };
    db.prepare('UPDATE importaciones_v2 SET aplicado_en = ?, recibo_json = ? WHERE id = ?').run(fecha, JSON.stringify(recibo), id);
    return { estado: 'aplicada', recibo } as const;
  }).immediate();
}
