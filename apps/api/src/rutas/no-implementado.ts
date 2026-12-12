import type { Context } from 'hono';
import { z } from 'zod';

const CorteSchema = z.enum(['importar', 'noche', 'riesgo', 'inspeccion', 'entrega', 'cumplimiento']);

export const RespuestaNoImplementadaSchema = z.object({
  codigo: z.literal('NO_IMPLEMENTADO'),
  corte: CorteSchema,
  mensaje: z.string().min(1),
}).strict();

type Corte = z.infer<typeof RespuestaNoImplementadaSchema>['corte'];

export function responderNoImplementado(c: Context, corte: Corte) {
  const respuesta = RespuestaNoImplementadaSchema.parse({
    codigo: 'NO_IMPLEMENTADO',
    corte,
    mensaje: 'Este corte aún no está disponible.',
  });
  return c.json(respuesta, 501);
}

export const RespuestaV2NoImplementadaSchema = z.object({
  error: z.object({
    codigo: z.literal('NO_IMPLEMENTADO'),
    mensaje: z.string().min(1),
    detalles: z.object({ corte: CorteSchema.or(z.literal('sincronizacion')) }),
  }),
  peticionId: z.uuidv4(),
});

type CorteV2 = z.infer<typeof RespuestaV2NoImplementadaSchema>['error']['detalles']['corte'];

export function responderV2NoImplementado(c: Context, corte: CorteV2) {
  const respuesta = RespuestaV2NoImplementadaSchema.parse({
    error: {
      codigo: 'NO_IMPLEMENTADO',
      mensaje: 'Esta ruta de API v2 aún no está disponible.',
      detalles: { corte },
    },
    peticionId: crypto.randomUUID(),
  });
  c.header('Cache-Control', 'no-store');
  return c.json(respuesta, 501);
}
