import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, realpath, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { archivosModelo, modeloId, raizModelos, revisionModelo } from '../src/rutas/busqueda/modelo-config.js';

type Archivo = typeof archivosModelo[number];

async function existe(ruta: string) {
  return lstat(ruta).then(() => true, (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
}

async function rutaFisica(ruta: string): Promise<string> {
  if (await existe(ruta)) return realpath(ruta);
  return join(await rutaFisica(dirname(ruta)), basename(ruta));
}

async function comprobarFueraDeGit(ruta: string) {
  for (let actual = ruta; ; actual = dirname(actual)) {
    if (await existe(join(actual, '.git'))) throw new Error('MODELO_DIR debe estar fuera de un repositorio Git.');
    if (actual === dirname(actual)) return;
  }
}

function integridad(archivo: Archivo) {
  const hash = createHash('git' in archivo ? 'sha1' : 'sha256');
  if ('git' in archivo) hash.update(`blob ${archivo.bytes}\0`);
  return { hash, esperado: 'git' in archivo ? archivo.git : archivo.sha256 };
}

async function verificar(ruta: string, archivo: Archivo) {
  if (!(await existe(ruta))) return false;
  const datos = await stat(ruta);
  if (!datos.isFile() || datos.size !== archivo.bytes) return false;
  const { hash, esperado } = integridad(archivo);
  for await (const parte of createReadStream(ruta)) hash.update(parte);
  return hash.digest('hex') === esperado;
}

async function descargar() {
  const destino = await rutaFisica(join(raizModelos(), modeloId));
  await comprobarFueraDeGit(destino);
  await mkdir(destino, { recursive: true, mode: 0o700 });
  for (const archivo of archivosModelo) {
    const final = join(destino, archivo.nombre);
    await comprobarFueraDeGit(dirname(await rutaFisica(final)));
    if (await verificar(final, archivo)) continue;
    const carpeta = dirname(final);
    await mkdir(carpeta, { recursive: true, mode: 0o700 });
    const temporal = await mkdtemp(join(carpeta, '.descarga-'));
    try {
      const url = `https://huggingface.co/${modeloId}/resolve/${revisionModelo}/${archivo.nombre}`;
      const respuesta = await fetch(url, { signal: AbortSignal.timeout(240_000) });
      if (!respuesta.ok || !respuesta.body) throw new Error(`Descarga fallida de ${archivo.nombre} (HTTP ${respuesta.status}).`);
      const { hash, esperado } = integridad(archivo);
      let bytes = 0;
      const medir = new Transform({
        transform(parte: Buffer, _codificacion, terminar) {
          bytes += parte.length;
          if (bytes > archivo.bytes) return terminar(new Error('La descarga excede el tamaño esperado.'));
          hash.update(parte);
          terminar(null, parte);
        },
      });
      const copia = join(temporal, 'archivo');
      await pipeline(Readable.from(respuesta.body), medir, createWriteStream(copia, { mode: 0o600 }));
      if (bytes !== archivo.bytes || hash.digest('hex') !== esperado) throw new Error(`Archivo inválido: ${archivo.nombre}.`);
      await rename(copia, final);
      console.log(`Descargado y verificado: ${archivo.nombre}.`);
    } finally {
      await rm(temporal, { recursive: true, force: true });
    }
  }
  console.log(`Modelo local listo en ${destino}`);
}

try {
  await descargar();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
