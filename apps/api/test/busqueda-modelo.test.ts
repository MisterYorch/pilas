import { expect, it, vi } from 'vitest';
import { vectorizarLocal } from '../src/rutas/busqueda/modelo.js';
import { archivosModelo } from '../src/rutas/busqueda/modelo-config.js';

const { extraer } = vi.hoisted(() => ({ extraer: vi.fn() }));
vi.mock('@huggingface/transformers', () => ({ env: {}, pipeline: async () => extraer }));
vi.mock('node:fs/promises', async (importar) => ({
  ...await importar<typeof import('node:fs/promises')>(),
  stat: async (ruta: string) => ({
    isFile: () => true,
    size: archivosModelo.find(({ nombre }) => ruta.endsWith(`/${nombre}`))?.bytes,
  }),
}));

it('rechaza trabajo cuando hay cuatro tareas admitidas y libera el cupo si una falla', async () => {
  let liberar!: () => void;
  const pausa = new Promise<void>((resolver) => { liberar = resolver; });
  extraer.mockImplementationOnce(async () => {
    await pausa;
    throw new Error('Fallo sintético del modelo');
  }).mockResolvedValue({ dims: [1, 1], data: Float32Array.of(1) });

  const admitidas = Promise.allSettled(Array.from({ length: 4 }, () => vectorizarLocal(['Motor de ensayo'], 'query')));
  let alarma: ReturnType<typeof setTimeout> | undefined;
  try {
    const excedente = vectorizarLocal(['Ensayo adicional'], 'query').catch((error: Error) => error.message);
    const espera = new Promise((resolver) => { alarma = setTimeout(() => resolver('sigue en espera'), 100); });
    expect(await Promise.race([excedente, espera])).toBe('La cola del modelo local está llena.');
  } finally {
    clearTimeout(alarma);
    liberar();
    await admitidas;
  }

  expect((await admitidas).map(({ status }) => status)).toEqual(['rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
  await expect(vectorizarLocal(['Motor de ensayo'], 'query')).resolves.toEqual([Float32Array.of(1)]);
  expect(extraer).toHaveBeenCalledTimes(5);
});
