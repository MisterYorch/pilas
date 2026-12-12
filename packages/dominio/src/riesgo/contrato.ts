import { z } from 'zod';
import { ItemChecklistSchema } from '../contratos/index.js';
import { FACTORES_RIESGO } from './index.js';

const texto = z.string().trim().min(1).max(160);
const referencia = z.string().trim().min(1).max(500);
export const FechaNocheSchema = z.iso.date();
const FactorSchema = z.enum(FACTORES_RIESGO);
const FactorHistoricoSchema = z.enum(['fallas', 'atraso', 'vueltas']);
const NivelSchema = z.enum(['bajo', 'medio', 'alto']);
const ConfianzaSchema = z.enum(['baja', 'media', 'alta']);

export function claveSistemaRiesgo(sistema: string): string {
  return sistema.trim().normalize('NFC').toLowerCase();
}

const camposFuente = {
  pagina: z.number().int().positive().optional(),
  desde: FechaNocheSchema,
  hasta: FechaNocheSchema,
  mapeoZona: z.strictObject({
    textoOriginal: referencia,
    regla: referencia,
    confianza: ConfianzaSchema,
  }).optional(),
};
const FuenteSchema = z.strictObject({ referencia, ...camposFuente })
  .refine(({ desde, hasta }) => desde <= hasta, { path: ['hasta'], message: 'El período debe terminar en o después de su inicio.' });

const PesoSchema = z.number().min(0).max(100);
export const ConfigRiesgoSchema = z.strictObject({
  pesos: z.strictObject({
    plan: PesoSchema,
    fallas: PesoSchema,
    atraso: PesoSchema,
    vueltas: PesoSchema,
    emergencia: PesoSchema,
  }),
  topes: z.strictObject({
    fallas: z.number().positive(),
    atrasoMin: z.number().positive(),
    vueltas: z.number().positive(),
  }),
});

const FilaHistoricaSchema = z.strictObject({
  zona: texto,
  sistema: texto.transform(claveSistemaRiesgo),
  factor: FactorHistoricoSchema,
  valor: z.number().nonnegative(),
  fuente: FuenteSchema,
}).refine(({ factor, valor }) => factor === 'atraso' || Number.isSafeInteger(valor), {
  path: ['valor'],
  message: 'Las fallas y las vueltas son conteos enteros.',
});

const FilaEmergenciaSchema = z.strictObject({
  intervencionId: texto,
  valor: z.boolean(),
  fuente: FuenteSchema,
});

export const CargaRiesgoSchema = z.strictObject({
  historico: z.array(FilaHistoricaSchema).max(1000).default([]),
  emergencia: z.array(FilaEmergenciaSchema).max(1000).default([]),
}).superRefine(({ historico, emergencia }, ctx) => {
  if (historico.length + emergencia.length === 0 || historico.length + emergencia.length > 1000) {
    ctx.addIssue({ code: 'custom', message: 'Incluye entre 1 y 1000 registros.' });
  }

  const revisarDuplicados = (hoja: string, claves: string[][]) => {
    const vistas = new Set<string>();
    claves.forEach((partes, indice) => {
      const clave = JSON.stringify(partes);
      if (vistas.has(clave)) {
        ctx.addIssue({ code: 'custom', path: [hoja, indice], message: 'Clave y fin de período duplicados en el lote.' });
      }
      vistas.add(clave);
    });
  };
  revisarDuplicados('historico', historico.map((fila) => [fila.zona, fila.sistema, fila.factor, fila.fuente.hasta]));
  revisarDuplicados('emergencia', emergencia.map((fila) => [fila.intervencionId, fila.fuente.hasta]));
});

const PuntajeSchema = z.number().min(0).max(100);
const EvaluacionSchema = z.strictObject({
  id: z.string().min(1),
  descripcion: z.string(),
  orden: z.string().nullable(),
  iot: z.string().nullable(),
  empresa: z.string(),
  zona: z.string(),
  sistema: z.string().nullable(),
  fechaInicio: FechaNocheSchema,
  horaInicio: z.string().nullable(),
  confianza: ConfianzaSchema.nullable(),
  actividad: z.strictObject({
    codigo: z.string(),
    fuenteDocumento: z.string().optional(),
    fuentePagina: z.number().int().positive().optional(),
    controles: z.array(ItemChecklistSchema),
  }).optional(),
  puntaje: PuntajeSchema.nullable(),
  cobertura: PuntajeSchema,
  factoresUsados: z.array(FactorSchema),
  factoresSinDato: z.array(FactorSchema),
  factores: z.array(z.strictObject({
    factor: FactorSchema,
    valor: z.union([NivelSchema, z.number().nonnegative(), z.boolean(), z.null()]),
    fuente: z.strictObject({ referencia: z.string().min(1), ...camposFuente }).nullable(),
  })).length(FACTORES_RIESGO.length),
});

export const RespuestaRiesgoSchema = z.strictObject({
  noche: FechaNocheSchema,
  versionConfig: z.string().regex(/^riesgo-v1:[a-f0-9]{64}$/),
  config: ConfigRiesgoSchema,
  intervenciones: z.array(EvaluacionSchema),
});

export const ReciboCargaRiesgoSchema = z.strictObject({
  incorporados: z.number().int().nonnegative(),
  existentes: z.number().int().nonnegative(),
});

export type CargaRiesgo = z.infer<typeof CargaRiesgoSchema>;
export type RespuestaRiesgo = z.infer<typeof RespuestaRiesgoSchema>;
export type EvaluacionRiesgo = z.infer<typeof EvaluacionSchema>;
export type EvidenciaRiesgo = EvaluacionRiesgo['factores'][number];
