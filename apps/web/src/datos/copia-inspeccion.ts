import { z } from 'zod';

export const CopiaInspeccionSchema = z.object({ proyeccion: z.json(), copiadaEn: z.string() });

export function claveCopiaInspeccion(alcance: string, id: string) {
  return 'inspeccion:' + JSON.stringify([alcance, id]);
}
