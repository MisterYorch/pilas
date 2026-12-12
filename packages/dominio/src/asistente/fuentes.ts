import { z } from 'zod';
import { DocumentoBusquedaSchema } from '../busqueda/contrato.js';
import { EstadoIntervencionV2Schema } from '../sincronizacion/contrato.js';

const fechaCivil = z.iso.date();
const seq = z.string().regex(/^\d+$/u);
const id = z.string().min(1);
const horaCivil = z.string().refine((valor) =>
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/u.test(valor) && fechaCivil.safeParse(valor.slice(0, 10)).success);
const zona = z.object({ codigo: id, nombre: z.string() });
const trabajo = z.object({
  id, orden: id, numeroIot: id.optional(), numeroOrden: id.optional(),
  descripcion: z.string(), zona: id, inicioConsta: z.boolean(),
});
const conflicto = z.object({
  codigo: z.string().regex(/^C-\d+$/u), confianza: z.enum(['alta', 'media', 'baja']),
  frase: z.string(), zonas: z.array(id),
});

export const NocheAsistenteSchema = z.object({
  fecha: fechaCivil, apertura: horaCivil, corteSeq: seq,
  zonas: z.array(zona), trabajos: z.array(trabajo), conflictos: z.array(conflicto),
});
export type NocheAsistente = z.infer<typeof NocheAsistenteSchema>;

export const IndicadoresAsistenteSchema = z.object({
  metadatos: z.object({ corteSeq: seq }),
  hallazgos: z.array(z.object({
    hallazgoId: id, intervencionId: id, severidad: z.enum(['menor', 'mayor', 'crítica']),
    estado: z.enum(['abierto', 'cerrado']),
  })),
});

const bloqueo = z.object({ codigo: id, mensaje: z.string().min(1) });
export const EntregaAsistenteSchema = z.object({
  id, liberada: z.boolean(),
  proyeccion: z.object({ estado: EstadoIntervencionV2Schema }),
  bloqueosAprobacion: z.array(bloqueo), bloqueosProximaEtapa: z.array(bloqueo),
});
export type EntregaAsistente = z.infer<typeof EntregaAsistenteSchema>;

export const BusquedaAsistenteSchema = z.object({
  modo: z.enum(['lexico', 'semantico']),
  resultados: z.array(DocumentoBusquedaSchema.partial({ tipo: true }).extend({
    puntaje: z.number().optional(), noche: fechaCivil.optional(),
  })),
});
export type BusquedaAsistente = z.infer<typeof BusquedaAsistenteSchema>;

export type Lectura<T> = { dato: T } & (
  | { origen: 'servidor' }
  | { origen: 'guardada'; guardadaEn: string }
);
export type PeriodoAsistente = { desde: string; hasta: string };

export interface FuentesAsistente {
  noche(): Promise<Lectura<NocheAsistente>>;
  indicadores(periodo: PeriodoAsistente): Promise<Lectura<z.infer<typeof IndicadoresAsistenteSchema>>>;
  entrega(id: string): Promise<Lectura<EntregaAsistente>>;
  buscar(texto: string, origen?: 'indice'): Promise<Lectura<BusquedaAsistente>>;
  exportar(periodo: PeriodoAsistente, corte: string): Promise<void>;
  ahora(): number;
}
