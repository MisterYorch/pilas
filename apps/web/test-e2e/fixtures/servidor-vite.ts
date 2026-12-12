import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, type PluginOption, type ViteDevServer } from 'vite';

const raiz = fileURLToPath(new URL('../../', import.meta.url));

export async function iniciarServidorVite(plugins: PluginOption[] = []) {
  const dependencias = join(raiz, 'node_modules');
  await mkdir(dependencias, { recursive: true });
  // Una configuración distinta puede invalidar la caché de otro servidor activo.
  const cacheDir = await mkdtemp(join(dependencias, '.vite-e2e-'));
  let servidor: ViteDevServer | undefined;
  const cerrar = async () => {
    try {
      await servidor?.close();
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  };

  try {
    servidor = await createServer({
      root: raiz,
      cacheDir,
      plugins,
      server: { host: '127.0.0.1', port: 0 },
    });
    await servidor.listen();
    const urlLocal = servidor.resolvedUrls?.local[0];
    if (!urlLocal) throw new Error('Vite no publicó una URL local.');
    return { origen: new URL(urlLocal).origin, cerrar };
  } catch (error) {
    await cerrar();
    throw error;
  }
}
