import { createRequire } from 'node:module';
import type { Workbook } from 'exceljs';
import JSZip from 'jszip';
import { fromBuffer, type Entry, type ZipFile } from 'yauzl';
import { SaxesParser } from 'saxes';
import { StringDecoder } from 'node:string_decoder';
import type { PaginaPdfOmitida, TablaPdf } from './protocolo.js';

// Este lector solo usa el modelo de documento en memoria de ExcelJS.
const LibroExcel = createRequire(import.meta.url)('exceljs/lib/doc/workbook.js') as typeof Workbook;

export const limiteArchivo = 5 * 1024 * 1024;
export const limiteExpandido = 32 * 1024 * 1024;
export const limiteColumnas = 128;
export const limiteFilas = 5_000;
export const limiteCelda = 4_096;
export const limitesLectura = {
  celdas: 128_000,
  filasPorHoja: 5_000,
  bytesCadenasCompartidas: 8 * 1024 * 1024,
  bytesTextoCeldas: 4 * 1024 * 1024,
};
type LimitesLectura = typeof limitesLectura;
const formatoNumero = new Intl.NumberFormat('es-EC', { useGrouping: 'always' });
export const nombresHojas = ['zonas', 'actividades', 'checklist', 'intervenciones'] as const;
export type Hoja = typeof nombresHojas[number];
export const columnas = {
  zonas: ['codigo', 'nombre', 'tipo', 'orden_lineal', 'estacion_padre', 'adyacentes'],
  actividades: ['codigo', 'empresa', 'sistema', 'descripcion', 'periodicidad_texto', 'periodicidad_dias', 'perfiles', 'duracion_min', 'turno', 'riesgo', 'requisitos_seguridad', 'criterio_aceptacion', 'fuente_documento', 'fuente_pagina'],
  checklist: ['codigo_actividad', 'orden', 'item', 'tipo_respuesta', 'unidad', 'rango_aceptable', 'critico', 'empresa'],
  intervenciones: ['numero_orden', 'numero_iot', 'empresa', 'sistema', 'responsable', 'cuadrilla', 'tipo', 'codigo_actividad', 'fecha_inicio', 'hora_inicio', 'fecha_fin', 'hora_fin', 'zona', 'via', 'zonas_estacion', 'categoria_riesgo', 'requiere_corte_traccion', 'requiere_energia', 'descripcion', 'fuente_documento', 'fuente_pagina', 'confianza', 'numero_aviso', 'pk_inicio', 'pk_fin', 'circuito_via', 'codigo_cierre', 'referencia_checklist'],
} satisfies Record<Hoja, string[]>;
export type ValorCelda = string | number | boolean | { fechaExcel: string } | { noAdmitida: true };
export interface FilaExcel {
  fila: number;
  celdas: Array<[number, ValorCelda]>;
  ubicacionPdf?: { pagina: number; fila: number };
}
export interface HojaExcel {
  nombre: Hoja;
  filas: FilaExcel[];
  columnasPdf?: TablaPdf['columnas'];
}

export class LibroInvalido extends Error {
  readonly codigo: 'LIBRO_INVALIDO' | 'PDF_INVALIDO' | 'PDF_SIN_TABLAS' | 'LIMITE_EXCEDIDO';

  constructor(
    codigo: LibroInvalido['codigo'], mensaje: string,
    readonly paginasPdfOmitidas?: PaginaPdfOmitida[], readonly totalPaginasPdfOmitidas?: number,
  ) {
    super(mensaje);
    this.codigo = codigo;
  }
}

function limite(mensaje: string): never {
  throw new LibroInvalido('LIMITE_EXCEDIDO', mensaje);
}

function invalido(): never {
  throw new LibroInvalido('LIBRO_INVALIDO', 'El archivo no contiene un libro Excel válido. Vuelve a guardarlo como .xlsx.');
}

function abrirZip(datos: Buffer): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    fromBuffer(datos, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (error, archivo) => {
      if (error) reject(error);
      else resolve(archivo);
    });
  });
}

function abrirEntrada(zip: ZipFile, entrada: Entry): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entrada, (error, stream) => {
      if (error) reject(error);
      else resolve(stream);
    });
  });
}

const relsHoja = /^xl\/worksheets\/_rels\/[^/]+\.xml\.rels$/i;
const xmlHoja = /^xl\/worksheets\/[^/]+\.xml$/i;
const xmlnsRels = 'http://schemas.openxmlformats.org/package/2006/relationships';

function valorXml(valor: string): string {
  return valor.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

async function inspeccionarZip(datos: Buffer, limites: LimitesLectura): Promise<Buffer> {
  const zip = await abrirZip(datos);
  const nombres = new Set<string>();
  const relacionesSinNotas = new Map<string, string>();
  let bytes = 0;
  let hojas = 0;
  let filas = 0;
  let celdas = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', (entrada: Entry) => {
        void inspeccionarEntrada(entrada).then(() => zip.readEntry()).catch(reject);
      });
      zip.readEntry();
    });
    if (!nombres.has('[Content_Types].xml') || !nombres.has('xl/workbook.xml')) invalido();
  } finally {
    zip.close();
  }

  if (!relacionesSinNotas.size) return datos;
  // ExcelJS no reconcilia notas con las rutas absolutas que emiten otros editores.
  // Las notas son metadatos. Conserva relaciones de hipervínculos para poder rechazarlos por celda.
  const libroSinNotas = await JSZip.loadAsync(datos);
  for (const [archivo, relaciones] of relacionesSinNotas) libroSinNotas.file(archivo, relaciones);
  return libroSinNotas.generateAsync({ type: 'nodebuffer' });

  function comprobarFila(fila: string) {
    if (!/^\d+$/.test(fila) || Number(fila) < 1) invalido();
    const numero = Number(fila);
    if (numero > limites.filasPorHoja) {
      limite(`El libro supera el límite de ${formatoNumero.format(limites.filasPorHoja)} filas por hoja. Divide la hoja en lotes menores.`);
    }
    return numero;
  }

  function coordenadas(referencia: string) {
    const partes = /^\$?([A-Z]+)\$?(\d+)$/.exec(referencia);
    if (!partes) invalido();
    const [, letras = '', fila = ''] = partes;
    const columna = Array.from(letras).reduce((total, letra) => total * 26 + letra.charCodeAt(0) - 64, 0);
    if (columna > limiteColumnas) limite('El libro supera el límite de 128 columnas.');
    return { fila: comprobarFila(fila), columna };
  }

  function contarCeldas(cantidad: number) {
    celdas += cantidad;
    if (celdas > limites.celdas) {
      limite(`El libro supera el límite de ${formatoNumero.format(limites.celdas)} celdas. Divide el archivo en lotes menores.`);
    }
  }

  async function inspeccionarEntrada(entrada: Entry): Promise<void> {
    const nombre = entrada.fileName;
    if (nombres.has(nombre) || nombre.includes('//') || nombre.split('/').some((parte) => parte === '.' || parte === '..')) invalido();
    nombres.add(nombre);
    if (nombres.size > 512 || bytes + entrada.uncompressedSize > limiteExpandido) {
      limite('El libro supera el límite de 32 MiB descomprimidos o contiene demasiadas partes.');
    }
    if (nombre.endsWith('/')) return;
    const esHoja = xmlHoja.test(nombre);
    // ExcelJS reconoce hojas por una coincidencia parcial de la ruta.
    if (!esHoja && /xl\/worksheets\/sheet\d+\.xml/.test(nombre)) invalido();
    if (esHoja && ++hojas > 4) limite('Usa hasta cuatro hojas de Excel.');
    const esCompartida = nombre === 'xl/sharedStrings.xml';
    const mensajeCadenas = () => `El XML de cadenas compartidas supera ${formatoNumero.format(limites.bytesCadenasCompartidas)} bytes descomprimidos. Divide el archivo en lotes menores.`;
    if (esCompartida && entrada.uncompressedSize > limites.bytesCadenasCompartidas) limite(mensajeCadenas());
    const parser = /\.(xml|rels)$/i.test(nombre) ? new SaxesParser({ xmlns: true }) : undefined;
    const decoder = new StringDecoder('utf8');
    let bytesEntrada = 0;
    let filasHoja = 0;
    let filaConDatos = false;
    let enCeldaOCadena = false;
    let longitud = 0;
    const filtrarNotas = relsHoja.test(nombre);
    const relaciones: string[] = [];
    let hayNotas = false;
    parser?.on('doctype', invalido);
    parser?.on('opentag', (tag) => {
      if (filtrarNotas && tag.uri === xmlnsRels && tag.local === 'Relationship') {
        const tipo = tag.attributes.Type?.value ?? '';
        if (/\/(comments|vmlDrawing)$/.test(tipo)) hayNotas = true;
        else {
          const atributos = ['Id', 'Type', 'Target', 'TargetMode'].flatMap((nombre) => {
            const valor = tag.attributes[nombre]?.value;
            return valor === undefined ? [] : [`${nombre}="${valorXml(valor)}"`];
          });
          relaciones.push(`<Relationship ${atributos.join(' ')}/>`);
        }
      }
      if (esHoja && tag.local === 'row') {
        filaConDatos = false;
        comprobarFila(String(++filasHoja));
        const numero = tag.attributes.r?.value;
        if (numero !== undefined) comprobarFila(numero);
      }
      if (esHoja && tag.local === 'c') {
        contarCeldas(1);
        const referencia = tag.attributes.r?.value;
        if (referencia !== undefined) coordenadas(referencia);
      }
      if (esHoja && tag.local === 'mergeCell') {
        const [primera, ultima = primera, extra] = tag.attributes.ref?.value.split(':') ?? [];
        if (!primera || !ultima || extra !== undefined) invalido();
        const inicio = coordenadas(primera);
        const fin = coordenadas(ultima);
        const alto = Math.abs(fin.fila - inicio.fila) + 1;
        const ancho = Math.abs(fin.columna - inicio.columna) + 1;
        contarCeldas(alto * ancho);
      }
      if (esHoja && ['v', 'f', 'is'].includes(tag.local)) filaConDatos = true;
      if ((esHoja && tag.local === 'c') || (esCompartida && tag.local === 'si')) {
        enCeldaOCadena = true;
        longitud = 0;
      }
    });
    function contarCaracteres(texto: string) {
      if (!enCeldaOCadena) return;
      longitud += texto.length;
      if (longitud > limiteCelda) limite('El libro contiene una celda de más de 4.096 caracteres.');
    }
    parser?.on('text', contarCaracteres);
    parser?.on('cdata', contarCaracteres);
    parser?.on('closetag', (tag) => {
      if ((esHoja && tag.local === 'c') || (esCompartida && tag.local === 'si')) enCeldaOCadena = false;
      if (esHoja && tag.local === 'row' && filaConDatos && ++filas > limiteFilas) {
        limite('El libro supera el límite de 5.000 filas no vacías entre todas las hojas.');
      }
    });

    const stream = await abrirEntrada(zip, entrada);
    for await (const fragmento of stream) {
      bytes += fragmento.length;
      bytesEntrada += fragmento.length;
      if (bytes > limiteExpandido) limite('El libro supera el límite de 32 MiB descomprimidos.');
      if (esCompartida && bytesEntrada > limites.bytesCadenasCompartidas) limite(mensajeCadenas());
      parser?.write(decoder.write(fragmento));
    }
    if (parser) parser.write(decoder.end()).close();
    if (hayNotas) relacionesSinNotas.set(nombre, `<Relationships xmlns="${xmlnsRels}">${relaciones.join('')}</Relationships>`);
  }
}

export async function leerLibro(datos: Buffer, ajustes?: Partial<LimitesLectura>): Promise<HojaExcel[]> {
  if (datos.length > limiteArchivo) limite('El archivo supera el límite de 5 MiB.');
  const limites = { ...limitesLectura, ...ajustes };
  const libro = new LibroExcel();
  try {
    const validado = await inspeccionarZip(datos, limites);
    // ExcelJS declara su Buffer con un tipo que no coincide con el Buffer de Node.
    await libro.xlsx.load(validado as unknown as Parameters<typeof libro.xlsx.load>[0]);
  } catch (error) {
    if (error instanceof LibroInvalido) throw error;
    invalido();
  }

  if (libro.worksheets.length > 4) limite('Usa hasta cuatro hojas de Excel.');
  const resultado: HojaExcel[] = [];
  let totalFilas = 0;
  let bytesTexto = 0;
  for (const hoja of libro.worksheets) {
    const nombre = nombresHojas.find((valor) => valor === hoja.name.trim().toLowerCase());
    if (nombre && resultado.some((valor) => valor.nombre === nombre)) {
      throw new LibroInvalido('LIBRO_INVALIDO', 'Hay dos hojas con el mismo nombre de plantilla. Conserva una sola.');
    }
    const filas: FilaExcel[] = [];
    hoja.eachRow((fila, numero) => {
      const celdas: FilaExcel['celdas'] = [];
      fila.eachCell((celda, columna) => {
        if (columna > limiteColumnas) limite('El libro supera el límite de 128 columnas.');
        const valor = celda.value;
        if (valor == null) return;
        if (celda.isMerged) celdas.push([columna, { noAdmitida: true }]);
        else if (valor instanceof Date) celdas.push([columna, { fechaExcel: Number.isFinite(valor.valueOf()) ? valor.toISOString() : '' }]);
        else if (typeof valor === 'object' && 'richText' in valor) {
          celdas.push([columna, valor.richText.map(({ text }) => text).join('')]);
        } else if (typeof valor === 'object') celdas.push([columna, { noAdmitida: true }]);
        else celdas.push([columna, valor]);
        const ultima = celdas.at(-1)?.[1];
        if (typeof ultima === 'string') {
          if (ultima.length > limiteCelda) limite('El libro contiene una celda de más de 4.096 caracteres.');
          // Una cadena compartida consume espacio nuevamente por cada celda que la referencia en el IPC.
          bytesTexto += Buffer.byteLength(ultima);
          if (bytesTexto > limites.bytesTextoCeldas) {
            limite(`El texto de las celdas supera ${formatoNumero.format(limites.bytesTextoCeldas)} bytes. Divide el archivo en lotes menores.`);
          }
        }
      });
      if (!celdas.some(([, valor]) => typeof valor !== 'string' || valor.trim())) return;
      if (++totalFilas > limiteFilas) limite('El libro supera el límite de 5.000 filas no vacías entre todas las hojas.');
      filas.push({ fila: numero, celdas });
    });
    if (nombre) {
      const conocidas = new Set(filas.find(({ fila }) => fila === 1)?.celdas.flatMap(([posicion, valor]) =>
        typeof valor === 'string' && columnas[nombre].includes(valor.normalize('NFC').trim().toLowerCase()) ? [posicion] : [],
      ));
      resultado.push({ nombre, filas: filas.map((fila) => fila.fila === 1 ? fila : {
        ...fila, celdas: fila.celdas.filter(([posicion]) => conocidas.has(posicion)),
      }) });
    }
  }
  if (!resultado.length) {
    throw new LibroInvalido('LIBRO_INVALIDO', 'Falta una hoja reconocida. Usa zonas, actividades, checklist o intervenciones.');
  }
  return resultado;
}
