import { readFileSync } from 'node:fs';

const worker = import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs');

// PDF.js no expone un límite para los flujos descomprimidos. Se acota su
// reserva antes de cada crecimiento y se fuerza el lector Flate de JavaScript.
export function prepararWorkerPdf({ limiteExpandido, LibroInvalido }) {
  let reservado = 0;
  let error;
  Object.defineProperty(globalThis, 'DecompressionStream', { value: undefined });
  Object.defineProperty(globalThis, 'presupuestoFlujosPdf', {
    value: Object.freeze({
      consumir(incremento) {
        reservado += incremento;
        if (reservado > limiteExpandido || !Number.isFinite(reservado)) {
          error ??= new LibroInvalido('LIMITE_EXCEDIDO', 'El PDF supera el límite de 32 MiB descomprimidos. Divide el archivo en lotes menores.');
          throw error;
        }
      },
      filtroNoAdmitido() {
        error ??= new LibroInvalido('PDF_SIN_TABLAS', 'El PDF usa una compresión que Pilas no puede leer. Exporta otro PDF o carga el Excel del estándar.');
        throw error;
      },
    }),
  });
  return {
    cargar(url) {
      if (url === worker) {
        let fuente = readFileSync(new URL(url), 'utf8');
        fuente = reemplazarUnaVez(fuente, '    const buffer2 = new Uint8Array(size);',
          '    globalThis.presupuestoFlujosPdf.consumir(size - buffer.byteLength);\n    const buffer2 = new Uint8Array(size);');
        // Brotli tiene un decodificador separado que no usa el presupuesto.
        fuente = reemplazarUnaVez(fuente, 'return new BrotliStream(stream, maybeLength);',
          'return globalThis.presupuestoFlujosPdf.filtroNoAdmitido();');
        return { format: 'module', source: fuente, shortCircuit: true };
      }
    },
    comprobarLimite() {
      // PDF.js puede envolver excepciones o recuperar errores en análisis de fuentes.
      if (error) throw error;
    },
  };
}

function reemplazarUnaVez(texto, marca, sustitucion) {
  const indice = texto.indexOf(marca);
  if (indice < 0 || texto.indexOf(marca, indice + marca.length) >= 0) {
    throw new Error('Cambió el código de PDF.js. Comprueba las cotas del lector antes de actualizarlo.');
  }
  return texto.slice(0, indice) + sustitucion + texto.slice(indice + marca.length);
}
