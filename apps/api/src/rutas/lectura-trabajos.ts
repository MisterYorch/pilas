import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  EstadoIntervencionV2Schema, type ActorV2, type ProyeccionV2, type SesionV2,
} from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import type { ColaTrabajos, Trabajo } from '../../../../packages/dominio/src/sincronizacion/trabajos.js';
import { inicioNocheUtc } from '../../../../packages/dominio/src/conflictos/tiempo.js';
import { ordenesChecklistPendientes } from './guardas-v2.js';

const MAX_ENTRADAS = 8;
const MAX_BYTES_POR_ENTRADA = 2 * 1024 * 1024;
const MAX_TRABAJOS_POR_ENTRADA = 5000;
const MAX_EVENTOS_INCREMENTALES = 256;

type Fila = { id: string; inicioUtc: string | null; proyeccion: string };
type Rango = { noche: string; desde: string; hasta: string; empresa: string | null };
type Lectura = { cuerpo: string; etag: string };
type ResumenTrabajo = { inicioUtc: string | null; estado: ProyeccionV2['estado']; trabajo: Trabajo };
type Entrada = { corte: string; filas: Map<string, ResumenTrabajo>; resultado: Lectura };

function preparar(db: Database.Database) {
  const prepararRango = (porEmpresa: boolean) => {
    const unir = porEmpresa ? 'JOIN identidades_v2 i ON i.id=p.intervencion_id' : '';
    const empresa = porEmpresa ? 'AND i.empresa_clave=@empresa' : '';
    const columnas = `
      SELECT p.estado_json AS proyeccion, p.inicio_utc AS inicioUtc, p.intervencion_id AS id
      FROM proyecciones_v2 p ${unir}
    `;
    const conHora = 'p.inicio_utc >= @desde AND p.inicio_utc < @hasta';
    const sinHora = "p.inicio_utc IS NULL AND json_extract(p.estado_json, '$.planResuelto.entrada.inicio.fecha') = @noche";
    return {
      listar: db.prepare<Rango, Fila>(`
        ${columnas} WHERE ${conHora} ${empresa}
        UNION ALL
        ${columnas} WHERE ${sinHora} ${empresa}
      `),
      porId: db.prepare<Rango & { id: string }, Fila>(`
        ${columnas} WHERE p.intervencion_id=@id AND ((${conHora}) OR (${sinHora})) ${empresa}
      `),
    };
  };
  return {
    general: prepararRango(false), porEmpresa: prepararRango(true),
    ultimoSeq: db.prepare<[], { seq: string }>('SELECT CAST(COALESCE(MAX(seq), 0) AS TEXT) AS seq FROM eventos_v2'),
    cambios: db.prepare<[bigint, bigint, number], { id: string }>(`
      SELECT intervencion_id AS id FROM eventos_v2 WHERE seq > ? AND seq <= ? ORDER BY seq LIMIT ?
    `),
    entradas: new Map<string, Entrada>(),
  };
}

const caches = new WeakMap<Database.Database, ReturnType<typeof preparar>>();

function pendientes(proyeccion: ProyeccionV2, actor: ActorV2): number | null {
  if (actor.rol === 'operador' || !['planificada', 'en_curso'].includes(proyeccion.estado)) return null;
  if (actor.rol === 'mantenedor') return ordenesChecklistPendientes(proyeccion, actor.id).length;

  const mantenedores = new Set(proyeccion.respuestas.filter(({ rol }) => rol === 'mantenedor').map(({ actorId }) => actorId));
  let faltan = proyeccion.checklist.length;
  for (const id of mantenedores) faltan = Math.min(faltan, ordenesChecklistPendientes(proyeccion, id).length);
  return faltan;
}

function resumir(proyeccion: ProyeccionV2, actor: ActorV2): Trabajo {
  const { entrada, zona } = proyeccion.planResuelto;
  const abiertos = proyeccion.hallazgos.filter(({ abierto }) => abierto);
  return {
    id: proyeccion.id, version: proyeccion.version,
    referencia: entrada.numeroIot ?? entrada.numeroOrden ?? entrada.numeroAviso ?? proyeccion.id,
    descripcion: entrada.descripcion, empresa: entrada.empresa, sistema: entrada.sistema ?? null,
    zona: zona.nombre, via: entrada.via ?? null, fecha: entrada.inicio.fecha,
    hora: entrada.inicio.hora ?? null, confianza: entrada.confianza ?? null,
    checklistPendiente: pendientes(proyeccion, actor),
    hallazgosAbiertos: abiertos.length,
    criticosAbiertos: abiertos.filter(({ severidad }) => severidad === 'crítica').length,
  };
}

function resumirFila(fila: Fila, actor: ActorV2): ResumenTrabajo {
  const actual = JSON.parse(fila.proyeccion) as ProyeccionV2;
  return { inicioUtc: fila.inicioUtc, estado: actual.estado, trabajo: resumir(actual, actor) };
}

function compararTexto(a: string, b: string) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function construirCola(rol: ActorV2['rol'], noche: string, filas: Iterable<ResumenTrabajo>): ColaTrabajos {
  const estados = EstadoIntervencionV2Schema.options;
  const orden = rol === 'operador' ? ['entregada' as const, ...estados.filter((estado) => estado !== 'entregada')] : estados;
  const grupos = new Map<ProyeccionV2['estado'], Trabajo[]>(orden.map((estado) => [estado, []]));
  // El marcador se ordena después de todos los instantes ISO.
  const ordenadas = Array.from(filas).sort((a, b) =>
    compararTexto(a.inicioUtc ?? '\uffff', b.inicioUtc ?? '\uffff') || compararTexto(a.trabajo.id, b.trabajo.id));
  for (const { estado, trabajo } of ordenadas) grupos.get(estado)!.push(trabajo);
  if (rol === 'operador') {
    grupos.get('entregada')!.sort((a, b) => Number(b.criticosAbiertos > 0) - Number(a.criticosAbiertos > 0));
  }
  return {
    noche, rol,
    grupos: Array.from(grupos, ([estado, trabajos]) => ({ estado, total: trabajos.length, trabajos })),
  };
}

type Consultas = ReturnType<typeof preparar>['general'];

function actualizarFilas(
  inicial: Map<string, ResumenTrabajo>, cambios: { id: string }[],
  porId: Consultas['porId'], rango: Rango, actor: ActorV2,
): Map<string, ResumenTrabajo> {
  let filas = inicial;
  for (const id of new Set(cambios.map((cambio) => cambio.id))) {
    const fila = porId.get({ ...rango, id });
    if (!fila && !inicial.has(id)) continue;
    // Conserva la versión previa hasta completar toda la lectura.
    if (filas === inicial) filas = new Map(inicial);
    if (fila) filas.set(id, resumirFila(fila, actor));
    else filas.delete(id);
  }
  return filas;
}

function serializar(actor: ActorV2, noche: string, filas: Map<string, ResumenTrabajo>): Lectura {
  const cuerpo = JSON.stringify(construirCola(actor.rol, noche, filas.values()));
  return { cuerpo, etag: `"${createHash('sha256').update(cuerpo).digest('base64url')}"` };
}

// El llamador ya resolvió la sesión y abrió la transacción de lectura de SQLite.
export function leerColaTrabajos(db: Database.Database, sesion: SesionV2, noche: string): Lectura {
  const estado = caches.get(db) ?? preparar(db);
  caches.set(db, estado);
  // El corte detecta POST, importaciones y confirmaciones desde otra conexión SQLite.
  const { seq } = estado.ultimoSeq.get()!;
  const { actor, servidorId, revisionPermisos } = sesion;
  const clave = JSON.stringify([servidorId, revisionPermisos, actor.id, actor.rol, actor.empresa, noche]);
  const anterior = estado.entradas.get(clave);
  if (anterior?.corte === seq) return anterior.resultado;

  // La noche empieza a las 12:00 de Guayaquil y cruza la medianoche (regla única del dominio).
  const desde = inicioNocheUtc(noche);
  const hasta = new Date(Date.parse(desde) + 86_400_000).toISOString();
  const rango = { noche, desde, hasta, empresa: actor.empresa ?? null };
  const { listar, porId } = actor.empresa === undefined ? estado.general : estado.porEmpresa;
  const cambios = anterior && BigInt(anterior.corte) < BigInt(seq)
    ? estado.cambios.all(BigInt(anterior.corte), BigInt(seq), MAX_EVENTOS_INCREMENTALES + 1)
    : undefined;
  let filas: Map<string, ResumenTrabajo>;
  if (anterior && cambios && cambios.length <= MAX_EVENTOS_INCREMENTALES) {
    filas = actualizarFilas(anterior.filas, cambios, porId, rango, actor);
  } else {
    filas = new Map();
    for (const fila of listar.iterate(rango)) filas.set(fila.id, resumirFila(fila, actor));
  }

  const resultado = anterior?.filas === filas ? anterior.resultado : serializar(actor, noche, filas);
  estado.entradas.delete(clave);
  if (filas.size <= MAX_TRABAJOS_POR_ENTRADA && Buffer.byteLength(resultado.cuerpo) <= MAX_BYTES_POR_ENTRADA) {
    if (estado.entradas.size >= MAX_ENTRADAS) estado.entradas.delete(estado.entradas.keys().next().value!);
    estado.entradas.set(clave, { corte: seq, filas, resultado });
  }
  return resultado;
}
