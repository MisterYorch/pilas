import { z } from 'zod';
import { camposReporteImportado } from '../importacion/protocolo.js';

const FechaSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((fecha) => {
  const date = new Date(`${fecha}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === fecha;
}, 'Fecha inexistente.');
const HoraSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const FuenteSchema = z.object({ documento: z.string().optional(), pagina: z.number().int().positive().optional() }).strict();
const InicioSchema = z.object({ fecha: FechaSchema, hora: HoraSchema.optional() }).strict();
const FinSchema = z.object({ fecha: FechaSchema.optional(), hora: HoraSchema.optional() }).strict();

export const EmpresaSchema = z.object({ id: z.string(), nombre: z.string() });
export const SistemaSchema = z.object({ id: z.string(), nombre: z.string() });
export const ZonaSchema = z.object({ codigo: z.string(), nombre: z.string(), tipo: z.enum(['estacion', 'interestacion', 'pozo', 'patio']), ordenLineal: z.number(), estacionPadre: z.string().optional(), adyacentes: z.array(z.string()).optional() }).strict();
export const ActividadSchema = z.object({ codigo: z.string(), empresa: z.string(), sistema: z.string(), descripcion: z.string(), periodicidadTexto: z.string().optional(), periodicidadDias: z.number().int().positive().nullable().optional(), perfiles: z.array(z.string()).optional(), duracionMin: z.number().positive().optional(), turno: z.enum(['diurno', 'nocturno']).nullable().optional(), riesgo: z.string().optional(), requisitosSeguridad: z.array(z.string()).optional(), criterioAceptacion: z.string().optional(), fuenteDocumento: z.string().optional(), fuentePagina: z.number().int().positive().optional() }).strict();
export const IntervencionSchema = z.object({ ...camposReporteImportado, numeroOrden: z.string().optional(), numeroIot: z.string().optional(), empresa: z.string(), sistema: z.string().optional(), responsable: z.string().optional(), cuadrilla: z.array(z.string()).default([]), tipo: z.enum(['mantenimiento', 'inspeccion', 'prueba']), codigoActividad: z.string().optional(), inicio: InicioSchema, fin: FinSchema.optional(), zona: ZonaSchema, via: z.enum(['1', '2', 'ambas']).optional(), zonasEstacion: z.string().optional(), categoriaRiesgo: z.enum(['alta', 'media', 'baja']).optional(), requiereCorteTraccion: z.boolean().nullable().optional(), requiereEnergia: z.boolean().nullable().optional(), descripcion: z.string(), fuente: FuenteSchema.optional(), confianza: z.enum(['alta', 'media', 'baja']).optional() }).strict().refine((intervencion) => Boolean(intervencion.numeroOrden || intervencion.numeroAviso || intervencion.numeroIot), { message: 'Se requiere una orden, un aviso o un IOT.', path: ['numeroIot'] }).refine((intervencion) => {
  if (!intervencion.fin) return true;
  const fechaFin = intervencion.fin.fecha ?? intervencion.inicio.fecha;
  const horaInicio = intervencion.inicio.hora ?? '00:00';
  const horaFin = intervencion.fin.hora ?? '23:59';
  return `${fechaFin}T${horaFin}` >= `${intervencion.inicio.fecha}T${horaInicio}`;
}, { message: 'fin no puede ser anterior a inicio.', path: ['fin'] });
export const ReglaSchema = z.object({ id: z.string(), tipo: z.string(), parametros: z.record(z.string(), z.unknown()), texto: z.string(), fuente: z.string() });
export const SeveridadReglaSchema = z.enum(['bloquea', 'alerta']);
export const ConflictoSchema = z.object({
  tipo: z.string(),
  intervenciones: z.array(z.string()),
  reglaId: z.string(),
  explicacion: z.string(),
  explicacionCatalogo: z.string().optional(),
  severidad: SeveridadReglaSchema.optional(),
  decision: z.enum(['conflicto', 'indeterminado']).optional(),
  versionCatalogo: z.number().int().positive().optional(),
  parametros: z.record(z.string(), z.unknown()).optional(),
});
export const EventoSchema = z.object({
  id: z.string().min(1),
  tipo: z.string().min(1),
  payload: z.json(),
  creadoEn: z.iso.datetime({ offset: true }).optional(),
}).strict();
export const EventoConfirmadoSchema = z.object({ id: z.string().min(1), duplicado: z.boolean() });
export const ItemChecklistSchema = z.object({ codigoActividad: z.string(), orden: z.number().int().positive(), item: z.string(), tipoRespuesta: z.enum(['si_no', 'medida', 'texto']), unidad: z.string().optional(), rangoAceptable: z.string().optional(), critico: z.boolean() }).strict();
export const HallazgoSchema = z.object({ id: z.string(), severidad: z.enum(['menor', 'mayor', 'crítica']), descripcion: z.string(), evidencia: z.object({ sha256: z.string().regex(/^[a-f0-9]{64}$/) }) });
export const EventoEntregaSchema = z.object({ id: z.string(), intervencionId: z.string(), paso: z.enum(['entrega', 'recepción', 'verificación', 'aprobación']), rol: z.enum(['mantenedor', 'operador', 'supervisor']), actor: z.string(), capturadoEnDispositivo: z.string(), sincronizadoEnServidor: z.string().nullable() });
export const ResultadoCumplimientoSchema = z.object({ numerador: z.number().nonnegative(), denominador: z.number().nonnegative(), exclusiones: z.array(z.string()), versionCriterio: z.string() });

export type Zona = z.infer<typeof ZonaSchema>;
export type Intervencion = z.infer<typeof IntervencionSchema>;
export type Regla = z.infer<typeof ReglaSchema>;
export type Conflicto = z.infer<typeof ConflictoSchema>;

export type Actividad = z.infer<typeof ActividadSchema>;
export type ItemChecklist = z.infer<typeof ItemChecklistSchema>;
export type Hallazgo = z.infer<typeof HallazgoSchema>;
export type Evento = z.infer<typeof EventoSchema>;
export type EventoConfirmado = z.infer<typeof EventoConfirmadoSchema>;
export type EventoEntrega = z.infer<typeof EventoEntregaSchema>;
export type ResultadoCumplimiento = z.infer<typeof ResultadoCumplimientoSchema>;
