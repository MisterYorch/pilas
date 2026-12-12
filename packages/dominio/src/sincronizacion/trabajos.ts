import { z } from 'zod';
import { EstadoIntervencionV2Schema, RolV2Schema } from './contrato.js';

export const ConsultaTrabajosSchema = z.strictObject({
  noche: z.iso.date(),
  rol: RolV2Schema,
});

const cantidad = z.number().int().nonnegative();
export const TrabajoSchema = z.strictObject({
  id: z.uuidv4(),
  version: z.number().int().positive(),
  referencia: z.string(),
  descripcion: z.string(),
  empresa: z.string(),
  sistema: z.string().nullable(),
  zona: z.string(),
  via: z.enum(['1', '2', 'ambas']).nullable(),
  fecha: z.iso.date(),
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  confianza: z.enum(['alta', 'media', 'baja']).nullable(),
  checklistPendiente: cantidad.nullable(),
  hallazgosAbiertos: cantidad,
  criticosAbiertos: cantidad,
});

export const ColaTrabajosSchema = ConsultaTrabajosSchema.extend({
  grupos: z.array(z.strictObject({
    estado: EstadoIntervencionV2Schema,
    total: cantidad,
    trabajos: z.array(TrabajoSchema),
  })),
});

export type ColaTrabajos = z.infer<typeof ColaTrabajosSchema>;
export type Trabajo = z.infer<typeof TrabajoSchema>;
