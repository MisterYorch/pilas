import {
  columnas, LibroInvalido, limiteCelda, limiteColumnas, limiteFilas, limitesLectura, nombresHojas,
} from '@compufest/dominio/importacion/lector';

const margen = 2;
const maximoDiagnosticos = 50;
const alias = new Map([
  ['ot', 'numero_orden'], ['orden_de_trabajo', 'numero_orden'], ['n_orden', 'numero_orden'],
  ['no_orden', 'numero_orden'], ['num_orden', 'numero_orden'],
  ['iot', 'numero_iot'], ['n_iot', 'numero_iot'], ['no_iot', 'numero_iot'],
  ['aviso', 'numero_aviso'], ['n_aviso', 'numero_aviso'], ['no_aviso', 'numero_aviso'],
  ['pk', 'pk_inicio'], ['p_k', 'pk_inicio'], ['circuito', 'circuito_via'], ['circuito_de_via', 'circuito_via'],
  ['fecha_de_inicio', 'fecha_inicio'], ['fecha_de_fin', 'fecha_fin'],
  ['hora_de_inicio', 'hora_inicio'], ['hora_de_fin', 'hora_fin'],
  ['codigo_de_zona', 'zona'], ['trabajo', 'descripcion'],
]);

export class PaginaPdfIlegible extends Error {}

export function pdfSinTablas(paginas, hayPaginaSinTexto = false, total = paginas.length) {
  const unica = total === 1 ? paginas[0] : undefined;
  const detalle = unica ? `Página ${unica.pagina}. ${unica.motivo}` : 'Pilas no encontró una tabla legible.';
  const ayudaEscaneo = hayPaginaSinTexto
    ? ' Si es un checklist escaneado, escribe el nombre del PDF en la columna referencia_checklist.'
    : '';
  return new LibroInvalido('PDF_SIN_TABLAS', `${detalle} Pide el Excel del estándar.${ayudaEscaneo}`,
    paginas, total > paginas.length ? total : undefined);
}

function clavePdf(texto) {
  return texto.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').trim()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function unir(textos) {
  return textos.map(({ texto }) => texto).join(' ').replace(/\s+/g, ' ').trim();
}

function muestraDeLinea(linea) {
  const texto = unir(linea).replace(/[\p{Cc}\p{Cf}]/gu, '');
  return texto.length > 100 ? `${texto.slice(0, 100)}…` : texto;
}

function lineaIlegible(linea, motivo) {
  return new PaginaPdfIlegible(`La línea «${muestraDeLinea(linea)}» ${motivo}.`);
}

function encabezados(linea) {
  const grupos = [];
  let anterior;
  for (const tramo of linea) {
    if (!anterior || tramo.x - anterior.fin > Math.max(5, tramo.alto * 0.65)) grupos.push([]);
    grupos.at(-1).push(tramo);
    anterior = tramo;
  }
  return grupos.map((grupo) => ({ x: grupo[0].x, encabezado: unir(grupo) }));
}

function hojaDe(claves) {
  const tiene = (...requeridas) => requeridas.every((clave) => claves.includes(clave));
  const candidatas = [
    tiene('orden_lineal') && (tiene('codigo') || tiene('tipo')) && 'zonas',
    tiene('codigo', 'sistema') && (tiene('empresa') || tiene('descripcion')) && 'actividades',
    tiene('orden', 'item') && 'checklist',
    (tiene('numero_iot') || tiene('numero_orden') || tiene('numero_aviso') || tiene('fecha_inicio', 'zona'))
      && ['empresa', 'tipo', 'zona', 'fecha_inicio', 'descripcion'].some((clave) => claves.includes(clave)) && 'intervenciones',
  ].filter(Boolean);
  if (candidatas.length > 1) throw new PaginaPdfIlegible('El encabezado mezcla columnas de distintas tablas de la plantilla.');
  return candidatas[0];
}

function clasificarLinea(linea) {
  const titulos = encabezados(linea);
  const claves = titulos.map(({ encabezado }) => {
    const clave = clavePdf(encabezado);
    return alias.get(clave) ?? clave;
  });
  return { titulos, claves, nombre: hojaDe(claves) };
}

function esPieDePagina(linea, anterior) {
  const altura = (tramos) => tramos.reduce((maximo, { alto }) => Math.max(maximo, alto), 0);
  const alto = Math.max(altura(linea), altura(anterior));
  return anterior[0].y - linea[0].y > 2 * alto;
}

function tipoDeLineaSuelta(lineas, indice) {
  const siguiente = lineas[indice + 1];
  if (siguiente) return clasificarLinea(siguiente).nombre ? 'un título entre tablas' : undefined;
  if (esPieDePagina(lineas[indice], lineas[indice - 1])) return 'un pie de página';
}

function diagnosticosPdf() {
  const detalles = [];
  let total = 0;
  return {
    detalles,
    get total() { return total; },
    agregar(pagina, motivos, cantidad = motivos.length) {
      for (const motivo of motivos.slice(0, maximoDiagnosticos - detalles.length)) detalles.push({ pagina, motivo });
      total += cantidad;
    },
    resumen(campo, campoTotal) {
      return {
        ...(total ? { [campo]: detalles } : {}),
        ...(total > detalles.length ? { [campoTotal]: total } : {}),
      };
    },
  };
}

function lineasDe(tramos) {
  tramos.sort((a, b) => b.y - a.y || a.x - b.x);
  const lineas = [];
  let y = Infinity;
  for (const tramo of tramos) {
    if (y - tramo.y > margen) {
      lineas.push([]);
      y = tramo.y;
    }
    lineas.at(-1).push(tramo);
  }
  return lineas.map((linea) => linea.sort((a, b) => a.x - b.x));
}

export function extraerTablasPdf() {
  const hojas = new Map();
  const omitidas = diagnosticosPdf();
  const ignoradas = diagnosticosPdf();
  let hayPaginaSinTexto = false;
  let totalFilas = 0;
  let totalCeldas = 0;
  let bytesTexto = 0;

  function limite(mensaje) {
    throw new LibroInvalido('LIMITE_EXCEDIDO', mensaje);
  }

  function contarFila() {
    if (++totalFilas > limiteFilas) limite('El PDF supera el límite de 5.000 filas. Divide el archivo en lotes menores.');
  }

  function iniciarTabla(nombre, titulos, claves, pagina) {
    if (titulos.length > limiteColumnas) limite('El PDF supera el límite de 128 columnas.');
    const traducciones = titulos.map(({ encabezado }, i) => {
      if (encabezado.length > limiteCelda) limite('El PDF contiene un encabezado de más de 4.096 caracteres.');
      return { encabezado, columna: columnas[nombre].includes(claves[i]) ? claves[i] : null };
    });
    const mapeadas = traducciones.flatMap(({ columna }) => columna ? [columna] : []);
    if (new Set(mapeadas).size !== mapeadas.length) throw new PaginaPdfIlegible('Dos encabezados corresponden a la misma columna de la plantilla.');
    let hoja = hojas.get(nombre);
    if (hoja && JSON.stringify(hoja.columnasPdf) !== JSON.stringify(traducciones)) {
      throw new PaginaPdfIlegible('Los encabezados cambiaron respecto a una página anterior de esta tabla.');
    }
    if (!hoja) {
      hoja = {
        nombre, columnasPdf: traducciones,
        filas: [{ fila: 1, ubicacionPdf: { pagina, fila: 1 }, celdas: traducciones.map(({ columna, encabezado }, i) => [i + 1, columna ?? encabezado]) }],
      };
      hojas.set(nombre, hoja);
    }
    contarFila();
    const ultima = hoja.filas.at(-1).ubicacionPdf;
    return { hoja, titulos, filaEnPagina: ultima.pagina === pagina ? ultima.fila : 1, tieneFilas: false };
  }

  function agregarFila(tabla, linea, pagina) {
    contarFila();
    const { hoja, titulos } = tabla;
    const partes = titulos.map(() => []);
    let indice = 0;
    for (const tramo of linea) {
      if (tramo.x < titulos[0].x - margen) throw lineaIlegible(linea, 'queda fuera de las columnas de la tabla');
      while (indice + 1 < titulos.length && titulos[indice + 1].x - margen <= tramo.x) indice++;
      const siguiente = titulos[indice + 1];
      if (siguiente && tramo.fin > siguiente.x + margen) throw lineaIlegible(linea, 'se extiende sobre la columna siguiente');
      partes[indice].push(tramo);
    }
    const celdas = [];
    for (const [i, grupo] of partes.entries()) {
      if (!grupo.length || !hoja.columnasPdf[i].columna) continue;
      const texto = unir(grupo);
      if (texto.length > limiteCelda) limite('El PDF contiene una celda de más de 4.096 caracteres.');
      celdas.push([i + 1, texto]);
    }
    if (celdas.length < 2) throw lineaIlegible(linea, 'no forma una fila de la tabla. Si es un pie de página, exporta el PDF sin ese pie');
    tabla.tieneFilas = true;
    tabla.filaEnPagina++;
    hoja.filas.push({ fila: hoja.filas.length + 1, celdas, ubicacionPdf: { pagina, fila: tabla.filaEnPagina } });
  }

  return {
    agregarPagina(pagina, tramos) {
      const filasAntes = new Map([...hojas].map(([nombre, hoja]) => [nombre, hoja.filas.length]));
      const diagnosticos = [];
      let totalIgnoradas = 0;
      try {
        if (!tramos.length) {
          hayPaginaSinTexto = true;
          throw new PaginaPdfIlegible('No hay texto que se pueda copiar en esta página.');
        }
        let tabla;
        const lineas = lineasDe(tramos);
        for (const [indice, linea] of lineas.entries()) {
          const { titulos, claves, nombre } = clasificarLinea(linea);
          if (nombre) {
            if (tabla && !tabla.tieneFilas) throw new PaginaPdfIlegible('Hay un encabezado de tabla sin filas debajo.');
            tabla = iniciarTabla(nombre, titulos, claves, pagina);
          } else if (tabla) {
            // Una continuación pegada a la fila se mantiene ambigua, salvo al cambiar de tabla.
            const tipo = tabla.tieneFilas && titulos.length === 1 ? tipoDeLineaSuelta(lineas, indice) : undefined;
            if (tipo) {
              if (++totalIgnoradas <= maximoDiagnosticos) {
                diagnosticos.push(`Se ignoró la línea «${muestraDeLinea(linea)}» porque parece ${tipo}.`);
              }
            } else {
              agregarFila(tabla, linea, pagina);
            }
          } else if (titulos.length > 1) throw lineaIlegible(linea, 'no tiene encabezados reconocibles');
        }
        if (!tabla?.tieneFilas) throw new PaginaPdfIlegible('No hay filas bajo un encabezado de la plantilla.');
        ignoradas.agregar(pagina, diagnosticos, totalIgnoradas);
      } catch (error) {
        if (!(error instanceof PaginaPdfIlegible)) throw error;
        // Una página se acepta entera. Sus filas y encabezados nunca pasan a otras páginas si se omite.
        for (const [nombre, hoja] of hojas) {
          if (filasAntes.has(nombre)) hoja.filas.length = filasAntes.get(nombre);
          else hojas.delete(nombre);
        }
        omitidas.agregar(pagina, [error.message]);
      }
    },
    omitirPagina(pagina, motivo) {
      omitidas.agregar(pagina, [motivo]);
    },
    contarTramo(texto) {
      bytesTexto += Buffer.byteLength(texto);
      if (++totalCeldas > limitesLectura.celdas || bytesTexto > limitesLectura.bytesTextoCeldas) {
        limite('El PDF tiene demasiado texto o demasiadas celdas. Divide el archivo en lotes menores.');
      }
    },
    resultado() {
      if (!hojas.size) throw pdfSinTablas(omitidas.detalles, hayPaginaSinTexto, omitidas.total);
      return {
        hojas: nombresHojas.flatMap((nombre) => hojas.has(nombre) ? [hojas.get(nombre)] : []),
        ...omitidas.resumen('paginasPdfOmitidas', 'totalPaginasPdfOmitidas'),
        ...ignoradas.resumen('lineasPdfIgnoradas', 'totalLineasPdfIgnoradas'),
      };
    },
  };
}
