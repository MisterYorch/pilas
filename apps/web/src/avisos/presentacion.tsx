import type { Aviso } from '../../../../packages/dominio/src/avisos/contrato.js';

export const rotuloSeveridad: Record<Aviso['severidad'], string> = {
  critica: 'Crítico',
  advertencia: 'Advertencia',
  info: 'Información',
};

const trazoSeveridad: Record<Aviso['severidad'], string> = {
  critica: 'M5.1 1.5h5.8l3.6 3.6v5.8l-3.6 3.6H5.1l-3.6-3.6V5.1Z M8 4.5v4m0 2.5v.5',
  advertencia: 'M8 1.5 15 14H1Z M8 6v3m0 2.5v.5',
  info: 'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z M8 5v.5m0 2v4',
};

export function enlaceIntervencion({ intervencion }: Aviso) {
  return '/entrega/' + encodeURIComponent(intervencion.id);
}

export function SeveridadAviso({ severidad }: { severidad: Aviso['severidad'] }) {
  return (
    <span className="avisos-severidad">
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
        <path d={trazoSeveridad[severidad]} />
      </svg>
      {rotuloSeveridad[severidad]}
    </span>
  );
}
