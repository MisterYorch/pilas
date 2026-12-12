import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { LibroInvalido, limiteArchivo, limiteFilas } from '@compufest/dominio/importacion/lector';
import { extraerTablasPdf, PaginaPdfIlegible, pdfSinTablas } from './tablas-pdf.mjs';

function pdfInvalido() {
  return new LibroInvalido('PDF_INVALIDO', 'Pilas no pudo abrir este PDF. Comprueba que sea un PDF sin contraseña o pide el Excel del estándar.');
}

export async function leerPdf(datos, comprobarLimite) {
  if (datos.length > limiteArchivo) throw new LibroInvalido('LIMITE_EXCEDIDO', 'El archivo supera el límite de 5 MiB.');
  if (!/^%PDF-[12]\.\d(?:\r|\n)/.test(datos.toString('ascii', 0, 9))) throw pdfInvalido();

  // Solo se entrega una copia de bytes. PDF.js jamás recibe un URL ni abre el visor.
  const tarea = getDocument({
    data: Uint8Array.from(datos), disableFontFace: true, useSystemFonts: false,
    useWorkerFetch: false, useWasm: false, enableXfa: false, stopAtErrors: true,
    isOffscreenCanvasSupported: false, isImageDecoderSupported: false, verbosity: 0,
  });
  try {
    const pdf = await tarea.promise.catch(() => { throw pdfInvalido(); });
    if (pdf.numPages > limiteFilas) throw new LibroInvalido('LIMITE_EXCEDIDO', 'El PDF tiene demasiadas páginas. Divide el archivo en lotes menores.');
    if (pdf.numPages < 1) throw pdfSinTablas([]);
    const tablas = extraerTablasPdf();
    for (let numero = 1; numero <= pdf.numPages; numero++) {
      let pagina;
      let lector;
      const tramos = [];
      let motivo;
      let finDelFlujo = false;
      try {
        pagina = await pdf.getPage(numero);
        if (pagina.rotate !== 0) throw new PaginaPdfIlegible('La página está girada. Exporta las tablas con el texto horizontal.');
        lector = pagina.streamTextContent({ disableNormalization: true }).getReader();
        for (;;) {
          const { value, done } = await lector.read();
          if (done) {
            finDelFlujo = true;
            break;
          }
          for (const item of value.items) {
            const texto = item.str?.trim();
            if (!texto) continue;
            const [a, b, c, d, x, y] = item.transform;
            if (![a, b, c, d, x, y, item.width, item.height].every(Number.isFinite)
              || Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a <= 0 || d <= 0
              || item.dir !== 'ltr' || item.width <= 0 || item.height <= 0) {
              throw new PaginaPdfIlegible('Hay texto girado o con una dirección de lectura que Pilas no puede ordenar en columnas.');
            }
            tablas.contarTramo(texto);
            tramos.push({ texto, x, y, fin: x + item.width, alto: item.height });
          }
        }
      } catch (error) {
        if (error instanceof LibroInvalido) throw error;
        motivo = error instanceof PaginaPdfIlegible ? error.message : 'Pilas no pudo leer el texto de esta página.';
      } finally {
        // El worker puede seguir encolando texto tras rechazar la página. Deja que cierre su flujo.
        if (lector && !finDelFlujo) {
          try {
            while (!(await lector.read()).done) {
              // Descarta los fragmentos restantes sin guardarlos.
            }
          } catch {
            // El flujo ya falló. El diagnóstico de la página y la cota del worker se conservan.
          }
        }
        lector?.releaseLock();
        pagina?.cleanup();
      }
      comprobarLimite();
      if (motivo) tablas.omitirPagina(numero, motivo);
      else tablas.agregarPagina(numero, tramos);
    }
    return tablas.resultado();
  } finally {
    await tarea.destroy();
  }
}
