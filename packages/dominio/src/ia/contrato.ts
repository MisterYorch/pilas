import { z } from 'zod';

export const CrearCredencialSchema = z.strictObject({
  nombre: z.string().trim().min(1).max(60).regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u),
  permitePropuestas: z.boolean().default(false),
});

export const RevisarSugerenciaSchema = z.strictObject({
  decision: z.enum(['aceptada', 'descartada']),
});

export type CredencialIA = {
  id: string;
  nombre: string;
  permitePropuestas: boolean;
  creadaEn: string;
};

export type LlamadaIA = {
  id: number;
  actor: string;
  herramienta: string;
  parametros: string;
  resultado: 'aceptado' | 'denegado' | 'fallido';
  codigo: string | null;
  hora: string;
};

export type SugerenciaIA = {
  id: string;
  tipo: 'prioridad' | 'nota';
  trabajoId: string;
  trabajo: string;
  otrosTrabajos: { id: string; titulo: string }[];
  texto: string;
  actor: string;
  creadaEn: string;
  estado: 'pendiente' | 'aceptada' | 'descartada';
  revisadaPor: string | null;
  revisadaEn: string | null;
};

export type HerramientaIA = { nombre: string; descripcion: string; propuesta: boolean };

export type ConexionIA = {
  credenciales: CredencialIA[];
  herramientas: HerramientaIA[];
  llamadas: LlamadaIA[];
  sugerencias: SugerenciaIA[];
};
