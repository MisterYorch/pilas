import { registerHooks } from 'node:module';

const modulosRed = new Set(['dgram', 'dns', 'dns/promises', 'http', 'http2', 'https', 'net', 'tls', 'undici']);
// Se borra antes de redefinir: desde Node 22.23, leer o redefinir estos globales carga undici,
// que compila WebAssembly y falla con --no-expose-wasm. PDF.js solo toca Response.prototype al cargar.
for (const nombre of ['fetch', 'WebSocket', 'Response']) {
  delete globalThis[nombre];
  Object.defineProperty(globalThis, nombre, { value: nombre === 'Response' ? class Response {} : undefined });
}
const moduloLibro = '@compufest/dominio/importacion/lector';
const urlLibro = import.meta.resolve(moduloLibro);

process.once('message', async ({ datos, codigo, formato }) => {
  let workerPdf;
  registerHooks({
    resolve(especificador, contexto, siguiente) {
      // El complemento opcional de PDF.js solo se usa para renderizar.
      if (especificador === '@napi-rs/canvas') throw new Error('El lector solo extrae texto.');
      if (modulosRed.has(especificador.replace(/^node:/, ''))) throw new Error('El lector no usa la red.');
      return siguiente(especificador, contexto);
    },
    load(url, contexto, siguiente) {
      return url === urlLibro
        ? { format: 'module', source: codigo, shortCircuit: true }
        : workerPdf?.cargar(url) ?? siguiente(url, contexto);
    },
  });

  const libro = await import(moduloLibro);
  const { LibroInvalido } = libro;
  let resultado;
  try {
    if (formato === 'pdf') {
      const { prepararWorkerPdf } = await import('./lector-pdf.mjs');
      workerPdf = prepararWorkerPdf(libro);
      const { leerPdf } = await import('./pdf.mjs');
      try {
        resultado = await leerPdf(datos, workerPdf.comprobarLimite);
      } finally {
        workerPdf.comprobarLimite();
      }
    } else {
      resultado = { hojas: await libro.leerLibro(datos) };
    }
  } catch (error) {
    if (!(error instanceof LibroInvalido)) throw error;
    resultado = {
      codigo: error.codigo, mensaje: error.message,
      paginasPdfOmitidas: error.paginasPdfOmitidas, totalPaginasPdfOmitidas: error.totalPaginasPdfOmitidas,
    };
  }
  process.send(resultado, (error) => {
    if (error) process.exitCode = 1;
    if (process.connected) process.disconnect();
  });
});
