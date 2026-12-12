import { performance } from 'node:perf_hooks';
import { crearIndiceBusqueda, type DocumentoBusqueda } from '../../../packages/dominio/src/busqueda/index.js';
import { vectorizarLocal } from '../src/rutas/busqueda/modelo.js';

const textos = [
  'El motor eléctrico no gira al encenderlo.',
  'La válvula gotea al abrir el circuito.',
  'El disyuntor se dispara con la máquina apagada.',
  'Hay ruido y vibración en el rodamiento.',
  'El sensor óptico no detecta la pieza.',
  'La impresora del almacén imprime borroso.',
  'El agua se acumula alrededor de la pileta.',
  'Revisar los tornillos que sujetan la tapa.',
];
const lugares = ['taller norte', 'taller sur', 'caseta de pruebas', 'almacén de ensayos'];
const documentos: DocumentoBusqueda[] = lugares.flatMap((lugar, a) => textos.map((titulo, b) => ({
  id: `ficticio-${a}-${b}`, tipo: 'falla', titulo, descripcion: lugar,
})));
const consulta = 'The electric motor will not start';
const indice = crearIndiceBusqueda(process.argv.includes('--lexico') ? undefined : vectorizarLocal);
const antes = process.memoryUsage().rss;
const inicio = performance.now();
await indice.indexar(documentos);
const indexarMs = performance.now() - inicio;
const memoriaIndexada = process.memoryUsage().rss;
const consultas = [];
let respuesta: Awaited<ReturnType<typeof indice.buscar>> | undefined;
for (let i = 0; i < 20; i++) {
  const inicioConsulta = performance.now();
  respuesta = await indice.buscar(consulta, { limite: 4 });
  consultas.push(performance.now() - inicioConsulta);
}
consultas.sort((a, b) => a - b);
console.log(JSON.stringify({
  documentos: documentos.length, modo: respuesta?.modo,
  primerResultado: respuesta?.resultados[0]?.titulo,
  indexarMs: Math.round(indexarMs), p50Ms: Number(consultas[9]!.toFixed(2)), p95Ms: Number(consultas[18]!.toFixed(2)),
  rssInicialMiB: Math.round(antes / 2 ** 20), rssIndexadaMiB: Math.round(memoriaIndexada / 2 ** 20),
  rssFinalMiB: Math.round(process.memoryUsage().rss / 2 ** 20),
}));
if (!process.argv.includes('--lexico') &&
    (respuesta?.modo !== 'semantico' || respuesta.resultados[0]?.titulo !== textos[0])) {
  process.exitCode = 1;
}
