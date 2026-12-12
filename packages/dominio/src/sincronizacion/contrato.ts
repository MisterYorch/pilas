import { z } from 'zod';
import { ActividadSchema, ItemChecklistSchema, ZonaSchema } from '../contratos/index.js';
import { camposReporteImportado } from '../importacion/protocolo.js';

export const RolV2Schema = z.enum(['supervisor', 'operador', 'mantenedor']);
export const ActorV2Schema = z.strictObject({ id: z.string(), rol: RolV2Schema, empresa: z.string().optional() });
export const SesionV2Schema = z.strictObject({
  servidorId: z.uuidv4(),
  revisionPermisos: z.string().min(1),
  modo: z.enum(['simulado', 'demo']),
  cuenta: z.strictObject({ usuario: z.string().min(1), vence: z.number().int().positive(), empresa: z.string().optional(), demo: z.boolean() }).optional(),
  actor: ActorV2Schema,
  actores: z.array(ActorV2Schema),
  nocheDemo: z.iso.date().optional(),
  empresaMantenedor: z.string().min(1).optional(),
});

export const CatalogoPlanificacionSchema = z.strictObject({
  zonas: z.array(ZonaSchema.pick({ codigo: true, nombre: true })),
  actividades: z.array(ActividadSchema.pick({ codigo: true, empresa: true, sistema: true, descripcion: true })
    .partial({ sistema: true, descripcion: true })),
});
export type CatalogoPlanificacion = z.infer<typeof CatalogoPlanificacionSchema>;

const MaxSeq = 9223372036854775807n;
export const CursorV2Schema = z.string().regex(/^(0|[1-9][0-9]{0,18})$/)
  .refine((valor) => /^\d{1,19}$/.test(valor) && BigInt(valor) <= MaxSeq);
const UtcSchema = z.iso.datetime({ precision: 3 });
const VersionSchema = z.number().int().nonnegative();
export const HashV2Schema = z.string().regex(/^[0-9a-f]{64}$/);
const ConfirmadoSchema = z.strictObject({
  id: z.uuidv4(),
  intervencionId: z.uuidv4(),
  seq: CursorV2Schema.refine((valor) => valor !== '0'),
  version: VersionSchema.positive(),
  esquema: z.literal(2),
  dispositivoId: z.uuidv4().nullable(),
  capturadoEnDispositivo: UtcSchema.nullable(),
  sincronizadoEnServidor: UtcSchema,
  tipo: z.string().min(1),
  datos: z.record(z.string(), z.json()),
  actor: ActorV2Schema.omit({ empresa: true }),
  revisionPermisos: z.string().min(1),
  avisos: z.array(z.string()),
  importacionId: z.uuidv4().nullable(),
});
export const EventoConfirmadoV2Schema = ConfirmadoSchema;
export const AckV2Schema = z.strictObject({ duplicado: z.boolean(), evento: ConfirmadoSchema });
export const PaginaV2Schema = z.strictObject({
  eventos: z.array(ConfirmadoSchema),
  hasta: CursorV2Schema,
  siguiente: CursorV2Schema,
  hayMas: z.boolean(),
});
export const ErrorV2Schema = z.strictObject({
  error: z.strictObject({ codigo: z.string(), mensaje: z.string(), detalles: z.json().optional() }),
  peticionId: z.string(),
});

export const EstadoIntervencionV2Schema = z.enum([
  'planificada', 'en_curso', 'entregada', 'recibida', 'verificada', 'aprobada', 'cancelada',
]);

const Texto = z.string().trim().min(1).max(2000);
const Clave = Texto.max(128);
const Fecha = z.iso.date();
const Hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const PlanEntradaBase = z.strictObject({
  empresa: Clave,
  tipo: z.enum(['mantenimiento', 'inspeccion', 'prueba']),
  descripcion: Texto,
  zona: Clave,
  inicio: z.strictObject({ fecha: Fecha, hora: Hora.optional() }),
  fin: z.strictObject({ fecha: Fecha.optional(), hora: Hora.optional() }).optional(),
  numeroOrden: Clave.optional(), numeroIot: Clave.optional(),
  sistema: Texto.optional(), responsable: Texto.optional(), cuadrilla: z.array(Texto).optional(),
  codigoActividad: Clave.optional(), via: z.enum(['1', '2', 'ambas']).optional(),
  zonasEstacion: z.array(Texto).optional(),
  categoriaRiesgo: z.enum(['alta', 'media', 'baja']).optional(),
  confianza: z.enum(['alta', 'media', 'baja']).optional(),
  requiereCorteTraccion: z.boolean().nullable().optional(),
  requiereEnergia: z.boolean().nullable().optional(),
  fuente: z.strictObject({ documento: Texto.optional(), pagina: z.number().int().positive().optional() }).optional(),
});
export const PlanEntradaV2Schema = PlanEntradaBase.refine(({ numeroOrden, numeroIot }) => numeroOrden !== undefined || numeroIot !== undefined, {
  message: 'Indica un número de orden o de IOT.',
});
export const PlanEntradaConfirmadaV2Schema = PlanEntradaBase.extend(camposReporteImportado)
  .refine(({ numeroOrden, numeroAviso, numeroIot }) => Boolean(numeroOrden || numeroAviso || numeroIot), {
    message: 'Indica un número de orden, de aviso o de IOT.',
  });

const Fotos = z.array(HashV2Schema).max(3).refine((hashes) => new Set(hashes).size === hashes.length);
const FotosRequeridas = Fotos.refine((hashes) => hashes.length >= 1);
const Severidad = z.enum(['menor', 'mayor', 'crítica']);
const Orden = z.number().int().positive();
const Observacion = z.strictObject({ observacion: Texto.optional() });
const Plan = z.strictObject({ plan: PlanEntradaV2Schema });
const RegistroHallazgo = z.strictObject({
  hallazgoId: z.uuidv4(), clase: z.enum(['observacion', 'no_conformidad']), severidad: Severidad,
  descripcion: Texto, ordenChecklist: Orden.optional(), evidencias: Fotos.optional(),
});
const base = {
  id: z.uuidv4(),
  dispositivoId: z.uuidv4(),
  intervencionId: z.uuidv4(),
  versionBase: VersionSchema,
  capturadoEnDispositivo: z.iso.datetime({ offset: true }).refine((valor) => Number.isFinite(Date.parse(valor)))
    .transform((valor) => new Date(valor).toISOString()),
};

const eventosConDatos = [
  z.strictObject({ ...base, tipo: z.literal('intervencion-planificada'), datos: Plan }),
  z.strictObject({ ...base, tipo: z.literal('intervencion-replanificada'), datos: Plan }),
  z.strictObject({ ...base, tipo: z.literal('intervencion-iniciada'), datos: z.strictObject({}) }),
  z.strictObject({ ...base, tipo: z.literal('intervencion-cancelada'), datos: z.strictObject({ motivo: Texto }) }),
  z.strictObject({ ...base, tipo: z.literal('respuesta-checklist'), datos: z.strictObject({
    orden: Orden, valor: z.union([z.boolean(), z.number(), Texto]), evidencias: Fotos.optional(),
    reemplazaEventoId: z.uuidv4().optional(),
  }) }),
  z.strictObject({ ...base, tipo: z.literal('hallazgo-registrado'), datos: RegistroHallazgo }),
  z.strictObject({ ...base, tipo: z.literal('hallazgo-corregido'), datos: z.strictObject({
    hallazgoId: z.uuidv4(), descripcion: Texto, evidencias: FotosRequeridas,
  }) }),
  z.strictObject({ ...base, tipo: z.literal('hallazgo-cerrado'), datos: z.strictObject({
    hallazgoId: z.uuidv4(), correccionEventoId: z.uuidv4(), observacion: Texto,
  }) }),
  z.strictObject({ ...base, tipo: z.literal('entrega-registrada'), datos: z.strictObject({
    evidencias: FotosRequeridas, observacion: Texto.optional(),
  }) }),
  z.strictObject({ ...base, tipo: z.literal('recepcion-registrada'), datos: Observacion }),
  z.strictObject({ ...base, tipo: z.literal('verificacion-registrada'), datos: Observacion }),
  z.strictObject({ ...base, tipo: z.literal('aprobacion-registrada'), datos: Observacion }),
] as const;

const TextoComentario = z.string().max(2000).trim().min(1);
const tipoComentario = z.literal('comentario-agregado');
const datosComentario = { texto: TextoComentario, evidencias: Fotos.optional() };

// La cola y el registro trabajan con intervencionId y datos en su representación interna.
export const EventoPropuestoV2Schema = z.discriminatedUnion('tipo', [
  ...eventosConDatos,
  z.strictObject({ ...base, tipo: tipoComentario, datos: z.strictObject(datosComentario) }),
]);

const { intervencionId, ...metadatos } = base;
export const EventoParaRegistroV2Schema = z.discriminatedUnion('tipo', [
  ...eventosConDatos,
  z.strictObject({ ...metadatos, tipo: tipoComentario, payload: z.strictObject({ intervencionId, ...datosComentario }) }),
]).transform((evento): EventoPropuestoV2 => {
  if (evento.tipo !== 'comentario-agregado') return evento;
  const { payload: { intervencionId, ...datos }, ...captura } = evento;
  return { ...captura, intervencionId, datos };
});

export type PlanEntradaV2 = z.infer<typeof PlanEntradaV2Schema>;
export type ActorV2 = z.infer<typeof ActorV2Schema>;
export type SesionV2 = z.infer<typeof SesionV2Schema>;
export type EventoPropuestoV2 = z.infer<typeof EventoPropuestoV2Schema>;
export type EventoConfirmadoV2 = z.infer<typeof EventoConfirmadoV2Schema>;
export type PaginaV2 = z.infer<typeof PaginaV2Schema>;
export type AckV2 = z.infer<typeof AckV2Schema>;

export interface PlanResueltoV2 {
  entrada: z.infer<typeof PlanEntradaConfirmadaV2Schema>;
  zona: z.infer<typeof ZonaSchema>;
  inicioUtc: string | null;
  finUtc: string | null;
  supuestos: string[];
}

export interface ProyeccionV2 {
  id: string;
  /** Versión de la intervención que usan las capturas en versionBase. */
  version: number;
  /** Revisión consecutiva del registro, omitida cuando coincide con version. */
  versionRegistro?: number;
  ultimoSeq: string;
  /** Las proyecciones anteriores al evento de comentario omiten el contador y equivalen a cero. */
  comentarios?: number;
  estado: z.infer<typeof EstadoIntervencionV2Schema>;
  planResuelto: PlanResueltoV2;
  versionCatalogo: number;
  checklist: z.infer<typeof ItemChecklistSchema>[];
  respuestas: Array<{ orden: number; valor: boolean | number | string; actorId: string; rol: ActorV2['rol']; eventoId: string }>;
  hallazgos: Array<z.infer<typeof RegistroHallazgo> & {
    abierto: boolean; registradoEn: string; correccionEventoId: string | null; cierreEventoId: string | null; cerradoEn: string | null;
  }>;
  custodia: Array<Pick<EventoConfirmadoV2, 'actor' | 'tipo' | 'capturadoEnDispositivo' | 'sincronizadoEnServidor'> & { eventoId: string }>;
  evaluacionUltima: { versionCatalogoReglas: string; decisiones: Array<{
    reglaId: string; decision: string; severidad: string; parametros: Record<string, z.infer<ReturnType<typeof z.json>>>;
    explicacion: string; intervencionIds: string[];
  }> } | null;
}
