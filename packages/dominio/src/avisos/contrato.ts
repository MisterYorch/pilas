import { z } from 'zod';

export const AvisoSchema = z.strictObject({
  id: z.string().min(1),
  tipo: z.enum([
    'conflicto-nuevo', 'entrega-bloqueada', 'trabajo-iniciado', 'trabajo-entregado',
    'trabajo-recibido', 'trabajo-verificado', 'inspeccion-con-hallazgo', 'aprobacion',
  ]),
  severidad: z.enum(['info', 'advertencia', 'critica']),
  intervencion: z.strictObject({ id: z.string().min(1), referencia: z.string().min(1) }),
  texto: z.string().min(1),
  momento: z.iso.datetime({ precision: 3 }),
  estadoMascota: z.enum(['trabajando', 'alerta', 'exito', 'sin-senal', 'en-camino']),
});

export const RespuestaAvisosSchema = z.strictObject({ avisos: z.array(AvisoSchema) });
export type Aviso = z.infer<typeof AvisoSchema>;
