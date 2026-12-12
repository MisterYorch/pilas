import { z } from 'zod';

const entero = z.number().int().nonnegative();
export const RevisionImportacionSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const ReciboSchema = z.strictObject({
  id: z.uuidv4(), revision: RevisionImportacionSchema, aplicadoEn: z.iso.datetime(),
  filasAplicadas: entero, filasSinCambio: entero, filasInvalidas: entero,
  corteSeq: z.string().regex(/^(0|[1-9][0-9]*)$/), versionCatalogo: entero,
});
export const AvisoImportacionSchema = z.strictObject({
  gravedad: z.enum(['error', 'advertencia']), codigo: z.string(),
  columna: z.string().nullable(), mensaje: z.string(), sugerencia: z.string(),
});
const tablaPdfSchema = z.strictObject({
  hoja: z.string(),
  columnas: z.array(z.strictObject({ encabezado: z.string(), columna: z.string().nullable() })),
});
const diagnosticoPdfSchema = z.strictObject({ pagina: entero.positive(), motivo: z.string() });
export const PaginaPdfOmitidaSchema = diagnosticoPdfSchema;
export type PaginaPdfOmitida = z.infer<typeof PaginaPdfOmitidaSchema>;
const referencia = z.string().min(1).max(128);
const ubicacionOriginal = z.discriminatedUnion('tipo', [
  z.strictObject({ tipo: z.literal('pk'), valor: referencia, fin: referencia.optional() }),
  z.strictObject({ tipo: z.literal('circuito_via'), valor: referencia }),
]);
export const camposReporteImportado = {
  numeroAviso: referencia.optional(),
  ubicacionOriginal: ubicacionOriginal.optional(),
  codigoCierre: referencia.optional(),
  referenciaChecklist: z.string().min(1).max(2000).optional(),
};
export type UbicacionOriginal = z.infer<typeof ubicacionOriginal>;
const filaSchema = z.strictObject({
  posicion: entero.positive(), hoja: z.string(), fila: entero.positive(),
  decision: z.enum(['cabecera', 'valida', 'invalida', 'sin_cambio']), avisos: z.array(AvisoImportacionSchema),
  ubicacionOriginal: camposReporteImportado.ubicacionOriginal,
  pdf: z.strictObject({
    pagina: entero.positive(), fila: entero.positive(), celdas: z.array(z.tuple([z.string(), z.string()])),
  }).optional(),
});
export const InformeSchema = z.strictObject({
  id: z.uuidv4(), versionPlantilla: z.literal([1, 1.1]), versionValidador: z.string(),
  archivoSha256: RevisionImportacionSchema, revision: RevisionImportacionSchema,
  estado: z.enum(['preparada', 'aplicada']), preparadoEn: z.iso.datetime(),
  resumen: z.strictObject({ validas: entero, invalidas: entero, sinCambio: entero, advertencias: entero }),
  tablasPdf: z.array(tablaPdfSchema).optional(),
  paginasPdfOmitidas: z.array(PaginaPdfOmitidaSchema).optional(),
  totalPaginasPdfOmitidas: entero.positive().optional(),
  lineasPdfIgnoradas: z.array(diagnosticoPdfSchema).optional(),
  totalLineasPdfIgnoradas: entero.positive().optional(),
  filas: z.array(filaSchema), siguiente: entero, hayMas: z.boolean(), recibo: ReciboSchema.nullable(),
});
export type Informe = z.infer<typeof InformeSchema>;
export type DiagnosticosPdf = Pick<Informe,
  'paginasPdfOmitidas' | 'totalPaginasPdfOmitidas' | 'lineasPdfIgnoradas' | 'totalLineasPdfIgnoradas'>;
export type Recibo = z.infer<typeof ReciboSchema>;
export type AvisoImportacion = z.infer<typeof AvisoImportacionSchema>;
export type FilaInforme = z.infer<typeof filaSchema>;
export type TablaPdf = z.infer<typeof tablaPdfSchema>;
