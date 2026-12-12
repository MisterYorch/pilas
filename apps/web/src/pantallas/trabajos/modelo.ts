/**
 * Tipos del tablero de trabajos (contrato `docs/contratos/tablero.md`, versión 1).
 * TABLERO-API publica el esquema Zod en `packages/dominio/src/tablero/`; mientras no llegue a main,
 * este espejo describe la misma forma y `esTablero` comprueba lo mínimo para dibujar sin romperse.
 */

export const ESTADOS = ['planificada', 'en_curso', 'entregada', 'recibida', 'verificada', 'aprobada', 'cancelada'] as const;
export type Estado = typeof ESTADOS[number];

export const PRIORIDADES = ['critica', 'alta', 'media', 'baja'] as const;
export type Prioridad = typeof PRIORIDADES[number];

export type Rol = 'supervisor' | 'mantenedor' | 'operador';

export interface ConflictoTablero {
  codigo: string;
  regla: string;
  severidad: 'bloquea' | 'alerta' | 'por-confirmar';
  con: string;
}

export interface TrabajoTablero {
  id: string;
  version: number;
  referencia: string;
  titulo: string;
  descripcion: string | null;
  estado: Estado;
  prioridad: Prioridad | null;
  puntajeRiesgo: number | null;
  empresa: string;
  cuadrilla: string | null;
  sistema: string | null;
  zona: string;
  zonaOrden: number | null;
  via: '1' | '2' | 'ambas' | null;
  fecha: string;
  inicio: string | null;
  fin: string | null;
  horaConsta: boolean;
  estimadoMin: number | null;
  venceA: string | null;
  etiquetas: string[];
  conflictos: ConflictoTablero[];
  checklistPendiente: number | null;
  hallazgosAbiertos: number;
  criticosAbiertos: number;
  comentarios: number;
  actualizadoEn: string;
  cerradoEn?: string;
  fuente: { plan: string; pagina: number | null } | null;
  necesitaMiAccion: boolean;
}

export interface Tablero {
  desde: string;
  hasta: string;
  rol: Rol;
  generadoEn: string;
  trabajos: TrabajoTablero[];
}

export interface ActividadItem {
  id: string;
  tipo: string;
  momento: string;
  actor: { rol: Rol | 'sistema'; nombre: string; empresa: string | null };
  resumen: string;
  texto: string | null;
  adjuntos: Array<{ tipo: 'foto'; id: string; bytes?: number }>;
  /** Solo en el cliente: comentario guardado en la cola sin red, aún sin confirmar por el servidor. */
  pendiente?: boolean;
}

export const NOMBRE_ESTADO: Record<Estado, string> = {
  planificada: 'Planificada',
  en_curso: 'En curso',
  entregada: 'Entregada',
  recibida: 'Recibida',
  verificada: 'Verificada',
  aprobada: 'Aprobada',
  cancelada: 'Cancelada',
};

export const NOMBRE_PRIORIDAD: Record<Prioridad, string> = {
  critica: 'Crítica',
  alta: 'Alta',
  media: 'Media',
  baja: 'Baja',
};

export const NOMBRE_ROL: Record<Rol, string> = {
  supervisor: 'Supervisor',
  mantenedor: 'Mantenedor',
  operador: 'Operador',
};

/** Estados que siguen vivos esta noche: ni cerrados ni cancelados. */
export const ACTIVOS: readonly Estado[] = ['en_curso', 'entregada', 'recibida', 'verificada'];
export const COMPLETADOS: readonly Estado[] = ['aprobada', 'cancelada'];

const texto = (valor: unknown) => typeof valor === 'string';
const textoONulo = (valor: unknown) => valor === null || typeof valor === 'string';

export function esTrabajo(valor: unknown): valor is TrabajoTablero {
  if (!valor || typeof valor !== 'object') return false;
  const t = valor as Record<string, unknown>;
  return texto(t.id) && typeof t.version === 'number' && texto(t.referencia) && texto(t.titulo)
    && ESTADOS.includes(t.estado as Estado)
    && (t.prioridad === null || PRIORIDADES.includes(t.prioridad as Prioridad))
    && texto(t.empresa) && texto(t.zona) && texto(t.fecha) && textoONulo(t.inicio) && textoONulo(t.fin)
    && Array.isArray(t.etiquetas) && Array.isArray(t.conflictos) && texto(t.actualizadoEn)
    && typeof t.criticosAbiertos === 'number' && typeof t.necesitaMiAccion === 'boolean';
}

export function esTablero(valor: unknown): valor is Tablero {
  if (!valor || typeof valor !== 'object') return false;
  const t = valor as Partial<Tablero>;
  return texto(t.desde) && texto(t.hasta) && Array.isArray(t.trabajos) && t.trabajos.every(esTrabajo);
}

/** El rol decide qué paso le toca: el mantenedor inicia o entrega, el operador recibe, el supervisor verifica o aprueba. */
export function necesitaAccion(estado: Estado, rol: Rol): boolean {
  if (rol === 'mantenedor') return estado === 'planificada' || estado === 'en_curso';
  if (rol === 'operador') return estado === 'entregada';
  return estado === 'recibida' || estado === 'verificada';
}

export function tieneConflicto(trabajo: TrabajoTablero): boolean {
  return trabajo.conflictos.length > 0;
}

export function tieneCritico(trabajo: TrabajoTablero): boolean {
  return trabajo.criticosAbiertos > 0;
}
