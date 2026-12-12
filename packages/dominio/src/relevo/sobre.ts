import { z } from 'zod';
import {
  aBase64Url, deBase64Url, DestinoRelevoSchema, FirmaRelevoSchema, firmar, SobreCifradoSchema, type SobreCifrado,
} from './crypto.js';
import {
  EventoParaRegistroV2Schema, HashV2Schema, type EventoPropuestoV2,
} from '../sincronizacion/contrato.js';

/**
 * Relevo QR (TMP-128): sobre versionado que pasa registros pendientes sin ninguna red, de la pantalla del teléfono
 * a la cámara de la laptop de la estación. El teléfono firma el sobre y lo cifra para el receptor inscrito.
 */
export const VERSION_SOBRE = 2;
const BYTES_SOBRE = 48 * 1024;
export const LIMITES_RELEVO = {
  /** Eventos por sobre: el objetivo de campo es 5–20 en unos segundos de bucle. */
  eventos: 40,
  bytesSobre: 32 * 1024,
  bytesCifrados: BYTES_SOBRE,
  /** Caracteres base64url por cuadro: QR versión ~11 con corrección M, legible por una webcam a 5 cuadros/s. */
  caracteresCuadro: 200,
  /** Tope de la carga reunida (y del bloque de «Copiar como texto»). */
  caracteresTexto: Math.ceil(BYTES_SOBRE / 3) * 4,
  cuadros: 400,
} as const;
export const PREFIJO_CUADRO = 'PILAS2';

/**
 * Solo viajan por QR las capturas de campo sin foto. Planificación, cierres, recepción, verificación y aprobación
 * esperan al Wi-Fi.
 */
const TIPOS = [
  'intervencion-iniciada', 'respuesta-checklist', 'hallazgo-registrado', 'comentario-agregado',
] as const satisfies readonly EventoPropuestoV2['tipo'][];
export const TIPOS_RELEVO: ReadonlySet<string> = new Set<string>(TIPOS);

/** Respuesta de `POST /v2/relevo`: un resultado por evento, en el orden del sobre. */
export interface ResultadoRelevo {
  id: string;
  intervencionId: string;
  tipo: string;
  estado: 'aplicado' | 'duplicado' | 'rechazado';
  codigo?: string;
  mensaje?: string;
}
export interface RespuestaRelevo {
  recibidoPor: string;
  /** SHA-256 de la cabecera del sobre. */
  sobre: string;
  resultados: ResultadoRelevo[];
  /** Nota «Llegó por relevo QR…» escrita en la actividad de cada trabajo con registros aplicados. */
  notas: Array<{ intervencionId: string; eventoId: string }>;
  /** Trabajos con registros aplicados cuya nota no se pudo escribir: los registros valen igual. */
  sinNota: string[];
}

/** El navegador no ofrece Web Crypto fuera de HTTPS o localhost. */
export class ErrorContextoInseguro extends Error {
  constructor() {
    super('El relevo necesita HTTPS o localhost para calcular los hashes.');
  }
}

export const SobreRelevoSchema = z.strictObject({
  v: z.literal(VERSION_SOBRE),
  servidorId: z.uuidv4(),
  revisionPermisos: z.string().min(1).max(200),
  dispositivoId: z.uuidv4(),
  actorId: z.string().min(1).max(128),
  receptor: DestinoRelevoSchema,
  firma: FirmaRelevoSchema,
  creado: z.iso.datetime({ offset: true }),
  /** Eventos en la forma de `POST /v2/eventos`; se validan con el esquema del registro común. */
  eventos: z.array(z.json()).min(1).max(LIMITES_RELEVO.eventos),
  hashes: z.strictObject({
    eventos: z.array(HashV2Schema).max(LIMITES_RELEVO.eventos),
    sobre: HashV2Schema,
  }),
});

export type SobreRelevo = z.infer<typeof SobreRelevoSchema>;
export type CabeceraSobre = Omit<SobreRelevo, 'hashes' | 'firma'>;
export type CodigoRelevo =
  | 'FORMATO' | 'HASH_ROTO' | 'FUERA_DE_ALCANCE' | 'FOTO_NO_ADMITIDA' | 'TIPO_NO_ADMITIDO' | 'DATOS_INVALIDOS';
export type VerificacionSobre =
  | { ok: true; sobre: SobreRelevo; propuestas: EventoPropuestoV2[] }
  | { ok: false; codigo: CodigoRelevo; mensaje: string };

export const MENSAJES_RELEVO: Record<CodigoRelevo, string> = {
  FORMATO: 'El sobre no tiene el formato del relevo de Pilas.',
  HASH_ROTO: 'El sobre llegó alterado: los hashes no coinciden. Vuelve a leerlo desde el teléfono.',
  FUERA_DE_ALCANCE: 'El sobre es de otro servidor o mezcla dispositivos. Solo se reciben sobres de esta estación.',
  FOTO_NO_ADMITIDA: 'El sobre trae fotos. Las fotos viajan por Wi-Fi, no por QR.',
  TIPO_NO_ADMITIDO: 'El sobre trae un registro que solo viaja por Wi-Fi: por QR pasan inicio, respuestas, hallazgos sin foto y comentarios.',
  DATOS_INVALIDOS: 'Un registro del sobre no cumple el formato del registro común.',
};

/** JSON con claves ordenadas: la misma serialización en el teléfono, la laptop y el servidor. */
export function jsonCanonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(jsonCanonico).join(',')}]`;
  if (valor && typeof valor === 'object') {
    return `{${Object.entries(valor).filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${jsonCanonico(v)}`).join(',')}}`;
  }
  return JSON.stringify(valor);
}

const utf8 = new TextEncoder();

/** SHA-256 en hexadecimal con Web Crypto: existe en Node 22 y en el navegador con HTTPS o localhost. */
export async function sha256Hex(texto: string): Promise<string> {
  const sutil = globalThis.crypto?.subtle;
  if (!sutil) throw new ErrorContextoInseguro();
  const resumen = new Uint8Array(await sutil.digest('SHA-256', utf8.encode(texto)));
  return Array.from(resumen, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hashes(cabecera: CabeceraSobre) {
  const { eventos, ...resto } = cabecera;
  const deEventos = await Promise.all(eventos.map((evento) => sha256Hex(jsonCanonico(evento))));
  return { eventos: deEventos, sobre: await sha256Hex(jsonCanonico({ ...resto, eventos: deEventos })) };
}

export async function sellarSobre(cabecera: CabeceraSobre, privada: CryptoKey): Promise<SobreRelevo> {
  const resumen = await hashes(cabecera);
  return { ...cabecera, hashes: resumen, firma: await firmar('emision', resumen.sobre, privada) };
}

/** El hash hexadecimal y la firma P-256 codificada tienen longitud fija. */
export function bytesSobreFirmado(cabecera: CabeceraSobre) {
  const hash = '0'.repeat(64);
  return utf8.encode(JSON.stringify({
    ...cabecera, hashes: { sobre: hash, eventos: cabecera.eventos.map(() => hash) }, firma: 'A'.repeat(86),
  })).length;
}

const fallo = (codigo: CodigoRelevo): VerificacionSobre => ({ ok: false, codigo, mensaje: MENSAJES_RELEVO[codigo] });

/**
 * Comprueba formato, hashes, alcance (servidor y dispositivo) y cada evento con el esquema de `POST /v2/eventos`.
 * La laptop lo usa para la vista previa y el servidor lo repite antes de aplicar.
 */
export async function verificarSobre(valor: unknown, alcance: { servidorId: string }): Promise<VerificacionSobre> {
  const leido = SobreRelevoSchema.safeParse(valor);
  if (!leido.success || utf8.encode(JSON.stringify(valor)).length > LIMITES_RELEVO.bytesSobre) return fallo('FORMATO');
  const { hashes: declarados, ...contenido } = leido.data;
  const cabecera: CabeceraSobre = {
    v: contenido.v, servidorId: contenido.servidorId, revisionPermisos: contenido.revisionPermisos,
    dispositivoId: contenido.dispositivoId, actorId: contenido.actorId, receptor: contenido.receptor,
    creado: contenido.creado, eventos: contenido.eventos,
  };
  if (declarados.eventos.length !== cabecera.eventos.length) return fallo('HASH_ROTO');
  const calculados = await hashes(cabecera);
  if (calculados.sobre !== declarados.sobre || calculados.eventos.some((hash, i) => hash !== declarados.eventos[i])) {
    return fallo('HASH_ROTO');
  }
  if (cabecera.servidorId !== alcance.servidorId) return fallo('FUERA_DE_ALCANCE');
  const propuestas: EventoPropuestoV2[] = [];
  for (const evento of cabecera.eventos) {
    const propuesta = EventoParaRegistroV2Schema.safeParse(evento);
    if (!propuesta.success) return fallo('DATOS_INVALIDOS');
    propuestas.push(propuesta.data);
  }
  if (propuestas.some(({ dispositivoId }) => dispositivoId !== cabecera.dispositivoId)) return fallo('FUERA_DE_ALCANCE');
  if (propuestas.some(({ tipo }) => !TIPOS_RELEVO.has(tipo))) return fallo('TIPO_NO_ADMITIDO');
  if (propuestas.some(({ datos }) => 'evidencias' in datos && (datos.evidencias?.length ?? 0) > 0)) {
    return fallo('FOTO_NO_ADMITIDA');
  }
  if (new Set(propuestas.map(({ id }) => id)).size !== propuestas.length) return fallo('DATOS_INVALIDOS');
  return { ok: true, sobre: leido.data, propuestas };
}

/* ---------- Cuadros: PILAS2:<grupo>:<i>/<n>:<crc32>:<base64url> ---------- */

const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** CRC-32 (IEEE) del texto en UTF-8, en 8 cifras hexadecimales. */
export function crc32Hex(texto: string): string {
  let crc = 0xffffffff;
  for (const byte of utf8.encode(texto)) crc = TABLA_CRC[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

const grupoDe = ({ nonce }: SobreCifrado) => Array.from(deBase64Url(nonce).slice(0, 6),
  (byte) => byte.toString(16).padStart(2, '0')).join('');

function cuadro(grupo: string, i: number, n: number, datos: string) {
  return `${PREFIJO_CUADRO}:${grupo}:${i}/${n}:${crc32Hex(`${grupo}:${i}/${n}:${datos}`)}:${datos}`;
}

/** Trocea el sobre en cuadros numerados para el bucle de QR. */
export function trocear(sobre: SobreCifrado, caracteres: number = LIMITES_RELEVO.caracteresCuadro): string[] {
  const datos = aBase64Url(utf8.encode(JSON.stringify(sobre)));
  const total = Math.max(1, Math.ceil(datos.length / caracteres));
  if (total > LIMITES_RELEVO.cuadros || datos.length > LIMITES_RELEVO.caracteresTexto) {
    throw new Error('El sobre excede el tamaño del relevo por QR.');
  }
  return Array.from({ length: total }, (_, i) => cuadro(grupoDe(sobre), i + 1, total, datos.slice(i * caracteres, (i + 1) * caracteres)));
}

/** «Copiar como texto»: el sobre entero en un solo cuadro, que la laptop lee por el mismo camino. */
export function textoUnico(sobre: SobreCifrado): string {
  return trocear(sobre, LIMITES_RELEVO.caracteresTexto)[0]!;
}

export type LecturaCuadro = { tipo: 'nuevo' | 'repetido' | 'nuevo-sobre' | 'danado' | 'ajeno' };
export interface ProgresoReunion {
  recibidos: number;
  total: number;
  faltan: number[];
  completo: boolean;
}

const PATRON = new RegExp(`^${PREFIJO_CUADRO}:([0-9a-f]{12}):([0-9]{1,4})/([0-9]{1,4}):([0-9a-f]{8}):([A-Za-z0-9_-]*)$`);

/** Reúne cuadros en cualquier orden, ignora repetidos y descarta los dañados sin perder lo ya leído. */
export function crearReunion() {
  let grupo: string | undefined;
  let total = 0;
  let partes = new Map<number, string>();
  let reunido: { valor: SobreCifrado | undefined } | undefined;

  function agregar(cadena: string): LecturaCuadro {
    const coincide = PATRON.exec(cadena.trim());
    if (!coincide) return { tipo: cadena.trim().startsWith(`${PREFIJO_CUADRO}:`) ? 'danado' : 'ajeno' };
    const [, grupoCuadro, textoI, textoN, crc, datos] = coincide as unknown as [string, string, string, string, string, string];
    const i = Number(textoI);
    const n = Number(textoN);
    if (n < 1 || n > LIMITES_RELEVO.cuadros || i < 1 || i > n || datos.length > LIMITES_RELEVO.caracteresTexto
      || crc32Hex(`${grupoCuadro}:${i}/${n}:${datos}`) !== crc) {
      return { tipo: 'danado' };
    }
    let tipo: LecturaCuadro['tipo'] = 'nuevo';
    if (grupoCuadro !== grupo || n !== total) {
      // El emisor solo muestra un sobre a la vez: si cambia, se empieza a reunir el nuevo.
      tipo = grupo === undefined ? 'nuevo' : 'nuevo-sobre';
      grupo = grupoCuadro;
      total = n;
      partes = new Map();
      reunido = undefined;
    } else if (partes.has(i)) {
      return { tipo: 'repetido' };
    }
    const acumulado = [...partes.values()].reduce((suma, parte) => suma + parte.length, datos.length);
    if (acumulado > LIMITES_RELEVO.caracteresTexto) return { tipo: 'danado' };
    partes.set(i, datos);
    return { tipo };
  }

  function progreso(): ProgresoReunion {
    const faltan = Array.from({ length: total }, (_, i) => i + 1).filter((i) => !partes.has(i));
    return { recibidos: partes.size, total, faltan, completo: total > 0 && faltan.length === 0 };
  }

  /** El sobre reunido como JSON sin verificar, o undefined si faltan cuadros o la carga es ilegible. */
  function sobre(): SobreCifrado | undefined {
    if (!progreso().completo) return undefined;
    if (!reunido) {
      try {
        const bytes = deBase64Url(Array.from({ length: total }, (_, i) => partes.get(i + 1)!).join(''));
        if (bytes.length > LIMITES_RELEVO.bytesCifrados) return undefined;
        const leido = SobreCifradoSchema.safeParse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
        reunido = { valor: leido.success && grupoDe(leido.data) === grupo ? leido.data : undefined };
      } catch {
        reunido = { valor: undefined };
      }
    }
    return reunido.valor;
  }

  function reiniciar() {
    grupo = undefined;
    total = 0;
    partes = new Map();
    reunido = undefined;
  }

  return { agregar, progreso, sobre, reiniciar };
}

export type ReunionCuadros = ReturnType<typeof crearReunion>;

/** Lee el texto pegado: un bloque de «Copiar como texto» o varios cuadros separados por espacios o saltos de línea. */
export function leerTextoRelevo(texto: string): unknown {
  const reunion = crearReunion();
  for (const parte of texto.split(/\s+/).filter(Boolean).slice(0, LIMITES_RELEVO.cuadros * 2)) reunion.agregar(parte);
  return reunion.sobre();
}
