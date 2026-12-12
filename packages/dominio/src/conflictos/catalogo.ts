import { z } from 'zod';
import catalogoV1 from '../../../../docs/producto/reglas-v1.json' with { type: 'json' };
import { SeveridadReglaSchema } from '../contratos/index.js';

const ReglaCatalogoSchema = z.object({
  id: z.string().min(1),
  tipo: z.string().min(1),
  parametros: z.record(z.string(), z.unknown()),
  severidad: SeveridadReglaSchema,
  explicacion: z.string().min(1),
  fuente: z.object({ referencia: z.string(), url: z.url() }),
  validar_con_el_metro: z.literal(true),
});

const CatalogoReglasSchema = z.object({
  version: z.number().int().positive(),
  reglas: z.array(ReglaCatalogoSchema),
});

export type ReglaCatalogo = z.infer<typeof ReglaCatalogoSchema>;
export type CatalogoReglas = z.infer<typeof CatalogoReglasSchema>;

export function cargarCatalogoReglas(datos: unknown): CatalogoReglas {
  return CatalogoReglasSchema.parse(datos);
}

export const catalogoReglasV1 = cargarCatalogoReglas(catalogoV1);
