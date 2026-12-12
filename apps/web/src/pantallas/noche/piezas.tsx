import type { ConflictoNoche, TrabajoNoche } from '@compufest/dominio';
import type { IdentidadEmpresa } from './empresas';
import { hora } from './geometria';
import { FormaEmpresa } from './iconos';

export type Seleccion = { tipo: 'conflicto'; codigo: string } | { tipo: 'trabajo'; id: string } | undefined;

export function textoVia(via: TrabajoNoche['via']): string {
  if (via === null) return 'vía no consta';
  return via === 'ambas' ? 'ambas vías' : `vía ${via}`;
}

export function tonoDeTrabajo(trabajo: TrabajoNoche, conflictos: readonly ConflictoNoche[]) {
  if (conflictos.some(({ decision, severidad }) => decision === 'conflicto' && severidad === 'bloquea')) return 'bloquea';
  if (conflictos.some(({ decision }) => decision === 'conflicto')) return 'alerta';
  const porConfirmar = conflictos.length || trabajo.conflictosOcultos || trabajo.confianza === 'baja'
    || trabajo.via === null || !trabajo.inicioConsta || !trabajo.finConsta;
  return porConfirmar ? 'pendiente' : 'programado';
}

export function horarioDe(trabajo: TrabajoNoche): string {
  const inicio = trabajo.inicioConsta ? hora(trabajo.inicio) : 'inicio no consta';
  const fin = trabajo.finConsta ? hora(trabajo.fin) : 'fin no consta';
  return `${inicio}–${fin}`;
}

// `contar` vive en textos.ts (texto puro, sin JSX) para que el tipado raíz pueda comprobarlo.
export { contar } from './textos';

export function conflictosPorTrabajo(conflictos: readonly ConflictoNoche[]): Map<string, ConflictoNoche[]> {
  const mapa = new Map<string, ConflictoNoche[]>();
  for (const conflicto of conflictos) for (const id of conflicto.trabajos) mapa.set(id, [...(mapa.get(id) ?? []), conflicto]);
  return mapa;
}

export function Placa({ identidad }: { identidad?: IdentidadEmpresa }) {
  if (!identidad) return null;
  return (
    <span className="noche-placa-grupo" aria-hidden="true">
      <FormaEmpresa forma={identidad.forma} />
      <span className="noche-placa">{identidad.sigla}</span>
    </span>
  );
}
