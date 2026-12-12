import { stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import type { FeatureExtractionPipeline } from '@huggingface/transformers';
import type { Vectorizar } from '../../../../../packages/dominio/src/busqueda/index.js';
import { archivosModelo, modeloId, raizModelos } from './modelo-config.js';

async function cargarModelo() {
  const raiz = raizModelos();
  for (const { nombre, bytes } of archivosModelo) {
    const archivo = await stat(join(raiz, modeloId, nombre));
    if (!archivo.isFile() || archivo.size !== bytes) throw new Error('Faltan archivos del modelo local.');
  }
  const { env, pipeline } = await import('@huggingface/transformers');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useFSCache = false;
  env.localModelPath = raiz + sep;
  return pipeline('feature-extraction', modeloId, {
    local_files_only: true,
    device: 'cpu',
    dtype: 'q8',
    session_options: { intraOpNumThreads: 2, interOpNumThreads: 1, enableCpuMemArena: false, enableMemPattern: false },
  });
}

let extractor: Promise<FeatureExtractionPipeline> | undefined;
let turno: Promise<void> = Promise.resolve();
const maxTareasModelo = 4;
let tareasModelo = 0;

export class ColaModeloLlena extends Error {
  constructor() { super('La cola del modelo local está llena.'); }
}

export const vectorizarLocal: Vectorizar = (textos, uso) => {
  if (tareasModelo >= maxTareasModelo) return Promise.reject(new ColaModeloLlena());
  tareasModelo++;
  const resultado = turno.then(async () => {
    const extraer = await (extractor ??= cargarModelo());
    const vectores: Float32Array[] = [];
    const lote = 8;
    for (let inicio = 0; inicio < textos.length; inicio += lote) {
      const prefijados = textos.slice(inicio, inicio + lote).map((texto) => `${uso}: ${texto}`);
      const salida = await extraer(prefijados, { pooling: 'mean', normalize: true });
      const dimension = salida.dims[1];
      if (salida.dims[0] !== prefijados.length || !dimension || !(salida.data instanceof Float32Array)) {
        throw new Error('El modelo devolvió vectores inválidos.');
      }
      for (let i = 0; i < prefijados.length; i++) {
        vectores.push(salida.data.slice(i * dimension, (i + 1) * dimension));
      }
    }
    return vectores;
  }).finally(() => { tareasModelo--; });
  turno = resultado.then(() => undefined, () => undefined);
  return resultado;
};
