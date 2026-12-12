import type { Evento } from '@compufest/dominio';

type Json = Evento['payload'];

export interface AlcanceLocal {
  servidorId: string;
  actorId: string;
  revisionPermisos: string;
  dispositivoId: string;
  /** Noche de la sala (`PILAS_NOCHE_DEMO`) que dio la última sesión en línea; manda sobre el reloj también sin red. */
  nocheDemo?: string;
}

export interface EventoPropuestoV2 {
  id: string;
  dispositivoId: string;
  intervencionId: string;
  versionBase: number;
  capturadoEnDispositivo: string;
  tipo: string;
  datos: Record<string, Json>;
}

export interface EventoConfirmadoV2 {
  id: string;
  seq: string;
  esquema: 2;
  intervencionId: string;
  version: number;
  dispositivoId: string | null;
  capturadoEnDispositivo: string | null;
  sincronizadoEnServidor: string;
  tipo: string;
  datos: Record<string, Json>;
  actor: { id: string; rol: 'supervisor' | 'operador' | 'mantenedor' };
  revisionPermisos: string;
  avisos: readonly string[];
  importacionId: string | null;
}

export interface PropuestaCaptura extends EventoPropuestoV2 {
  predecesores?: readonly string[];
}

export interface FotoCaptura {
  sha256: string;
  bytes: Blob;
}

export interface CapturaPendiente {
  alcance: string;
  contexto: AlcanceLocal;
  propuesta: EventoPropuestoV2;
  predecesores: readonly string[];
  fotos: readonly string[];
  sincronizadoEnServidor: null;
  ordenLocal: number;
  proximoIntento: number;
}

export interface ProyeccionLocal {
  ultimoSeq: string;
  version: number;
  estado: Json;
}
