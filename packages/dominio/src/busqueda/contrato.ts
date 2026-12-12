import { z } from 'zod';

export const TipoBusquedaSchema = z.enum(['actividad', 'checklist', 'intervencion', 'falla', 'incidente', 'regla', 'hallazgo']);
export const DocumentoBusquedaSchema = z.object({
  id: z.string().min(1),
  tipo: TipoBusquedaSchema,
  titulo: z.string().min(1),
  descripcion: z.string().optional(),
  referencia: z.string().optional(),
  intervencionId: z.string().min(1).optional(),
  hallazgoId: z.uuidv4().optional(),
});
export const RespuestaBusquedaSchema = z.object({
  modo: z.enum(['semantico', 'lexico']),
  parcial: z.literal(true).optional(),
  resultados: z.array(DocumentoBusquedaSchema.extend({ puntaje: z.number() })),
});

export type DocumentoBusqueda = z.infer<typeof DocumentoBusquedaSchema>;
export type RespuestaBusqueda = z.infer<typeof RespuestaBusquedaSchema>;
