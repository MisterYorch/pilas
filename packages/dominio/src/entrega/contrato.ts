import { z } from 'zod';
import { IntervencionSchema } from '../contratos/index.js';
import { EstadoIntervencionV2Schema } from '../sincronizacion/contrato.js';
import type { EventoCadena, BloqueoEntrega, ProyeccionEntrega } from './index.js';

export const RolEntregaSchema = z.enum(['mantenedor', 'operador', 'supervisor']);
const id = z.string().min(1).max(160);
const instante = z.iso.datetime();
const texto = z.string().trim().min(1).max(2000);
const evidencias = z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(3);
const paso = z.object({ observacion: texto.optional() });
const item = z.object({
  orden: z.number().int().positive(), critico: z.boolean(),
  tipoRespuesta: z.enum(['si_no', 'medida', 'texto']).optional(),
  rangoAceptable: z.string().optional(),
});
const alta = z.object({ checklist: z.array(item).default([]) });
const conEvidencia = paso.extend({ evidencias });
const encabezado = {
  id,
  actor: z.object({ id, rol: RolEntregaSchema }),
  capturadoEnDispositivo: instante.nullable(),
  sincronizadoEnServidor: instante,
};
const evento = <T extends EventoCadena['tipo'], D extends z.ZodType>(tipo: T, datos: D) =>
  z.object({ ...encabezado, tipo: z.literal(tipo), datos });

const Entregada = evento('entrega-registrada', conEvidencia);
const Recibida = evento('recepcion-registrada', paso);
const Verificada = evento('verificacion-registrada', paso);
const Aprobada = evento('aprobacion-registrada', paso);
const Captura = evento('respuesta-checklist', z.object({
  orden: z.number().int().positive(),
  valor: z.union([z.boolean(), z.number(), texto]),
  criterio: z.enum(['cumple', 'no_cumple', 'indeterminado']).optional(),
}));
const Hallazgo = evento('hallazgo-registrado', z.object({
  hallazgoId: id,
  severidad: z.enum(['menor', 'mayor', 'crítica']),
  descripcion: texto,
  ordenChecklist: z.number().int().positive().optional(),
  evidencias: evidencias.optional(),
}));
const Correccion = evento('hallazgo-corregido', z.object({ hallazgoId: id, descripcion: texto, evidencias }));
const Cierre = evento('hallazgo-cerrado', paso.extend({ hallazgoId: id, correccionEventoId: id }));
const Cancelacion = evento('intervencion-cancelada', z.object({ motivo: texto }));
const PasoCadena = z.discriminatedUnion('tipo', [Entregada, Recibida, Verificada, Aprobada]);

export const EventoCadenaSchema = z.discriminatedUnion('tipo', [
  evento('intervencion-planificada', alta), evento('intervencion-replanificada', alta),
  evento('intervencion-iniciada', z.strictObject({})), Cancelacion, Captura, Hallazgo, Correccion, Cierre, Entregada, Recibida, Verificada, Aprobada,
]) satisfies z.ZodType<EventoCadena>;

const Proyeccion = z.object({
  estado: EstadoIntervencionV2Schema,
  version: z.number().int().positive(),
  checklist: z.array(item),
  hallazgos: z.array(z.object({ registro: Hallazgo, correccion: Correccion.nullable(), cierre: Cierre.nullable() })),
  custodia: z.array(PasoCadena),
  ejecutores: z.array(id),
  respuestas: z.array(Captura),
  cancelacion: Cancelacion.nullable(),
}) satisfies z.ZodType<ProyeccionEntrega>;

const Bloqueo = z.object({
  codigo: z.enum(['ROL', 'ETAPA_INVALIDA', 'R05', 'R06', 'R07', 'CHECKLIST_INCOMPLETA', 'HALLAZGO_TRAMO', 'CONFLICTO_TRAMO', 'DATOS_PENDIENTES']),
  mensaje: texto,
  referencia: id.optional(),
  intervencionId: id.optional(),
}) satisfies z.ZodType<BloqueoEntrega>;

export const VistaEntregaSchema = z.strictObject({
  id,
  modo: z.enum(['sintetico', 'legado', 'registro']),
  plan: IntervencionSchema,
  apertura: instante.nullable(),
  consultadoEn: instante,
  proyeccion: Proyeccion,
  liberada: z.boolean(),
  bloqueosAprobacion: z.array(Bloqueo),
  bloqueosProximaEtapa: z.array(Bloqueo),
  evidenciasDisponibles: z.array(z.string()),
});
export type VistaEntrega = z.infer<typeof VistaEntregaSchema>;
