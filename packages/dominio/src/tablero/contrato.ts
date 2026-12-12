import { z } from 'zod';
import { EstadoIntervencionV2Schema, HashV2Schema, RolV2Schema } from '../sincronizacion/contrato.js';

const iso = z.iso.datetime({ precision: 3 });
const cantidad = z.number().int().nonnegative();
export const LIMITE_TRABAJOS_TABLERO = 5000;
export const ConflictoTableroSchema = z.strictObject({
  codigo: z.string(), regla: z.string(), severidad: z.enum(['bloquea', 'alerta', 'por-confirmar']), con: z.uuid(),
});

export const TrabajoTableroSchema = z.strictObject({
  id: z.uuid(), version: cantidad.positive(), referencia: z.string(),
  titulo: z.string().max(120), descripcion: z.string().nullable(), estado: EstadoIntervencionV2Schema,
  prioridad: z.enum(['critica', 'alta', 'media', 'baja']).nullable(),
  puntajeRiesgo: z.number().min(0).max(100).nullable(),
  empresa: z.string(), cuadrilla: z.string().nullable(), sistema: z.string().nullable(),
  zona: z.string(), zonaOrden: z.number().nullable(), via: z.enum(['1', '2', 'ambas']).nullable(),
  fecha: z.iso.date(), inicio: iso.nullable(), fin: iso.nullable(), horaConsta: z.boolean(),
  estimadoMin: cantidad.nullable(), venceA: iso.nullable(), etiquetas: z.array(z.string()),
  conflictos: z.array(ConflictoTableroSchema), checklistPendiente: cantidad.nullable(),
  hallazgosAbiertos: cantidad, criticosAbiertos: cantidad, comentarios: cantidad,
  cerradoEn: iso.optional(),
  actualizadoEn: iso, fuente: z.strictObject({ plan: z.string(), pagina: cantidad.positive().nullable() }).nullable(),
  necesitaMiAccion: z.boolean(),
});

export const ActividadItemSchema = z.strictObject({
  id: z.uuid(), tipo: z.string(), momento: iso,
  actor: z.strictObject({ rol: RolV2Schema, nombre: z.string(), empresa: z.string().nullable() }),
  resumen: z.string().max(120), texto: z.string().nullable(),
  adjuntos: z.array(z.strictObject({ tipo: z.literal('foto'), id: HashV2Schema, bytes: z.int().positive().optional() })),
});

export const RespuestaTableroSchema = z.strictObject({
  desde: z.iso.date(), hasta: z.iso.date(), rol: RolV2Schema, generadoEn: iso,
  trabajos: z.array(TrabajoTableroSchema).max(LIMITE_TRABAJOS_TABLERO),
});

/**
 * TABLERO-INICIO (TMP-156): la última carga del reporte semanal, para la cabecera del Tablero del Supervisor.
 * `desde` y `hasta` son el rango de noches del tablero que cubre sus trabajos (`hasta` exclusivo, como en `GET /v2/tablero`).
 * `nuevos` son los trabajos que la carga creó; `actualizados`, los que replanificó.
 */
export const CargaTableroSchema = z.strictObject({
  id: z.uuid(), aplicadoEn: z.iso.datetime(), desde: z.iso.date(), hasta: z.iso.date(),
  empresas: z.array(z.string()), nuevos: z.array(z.uuid()), actualizados: z.array(z.uuid()),
});
export const RespuestaUltimaCargaSchema = z.strictObject({ hayTrabajos: z.boolean(), carga: CargaTableroSchema.nullable() });

export const RespuestaActividadSchema = z.strictObject({ id: z.uuid(), eventos: z.array(ActividadItemSchema) });

export type ConflictoTablero = z.infer<typeof ConflictoTableroSchema>;
export type TrabajoTablero = z.infer<typeof TrabajoTableroSchema>;
export type ActividadItem = z.infer<typeof ActividadItemSchema>;
export type RespuestaTablero = z.infer<typeof RespuestaTableroSchema>;
export type RespuestaActividad = z.infer<typeof RespuestaActividadSchema>;
export type CargaTablero = z.infer<typeof CargaTableroSchema>;
export type RespuestaUltimaCarga = z.infer<typeof RespuestaUltimaCargaSchema>;
