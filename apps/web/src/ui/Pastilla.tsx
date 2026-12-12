import type { HTMLAttributes, ReactNode } from 'react';

export type TonoPastilla = 'neutro' | 'activo' | 'conflicto' | 'bloqueado' | 'aprobado' | 'pendiente';

// Chip de estado suave: fondo pastel, texto oscuro del mismo tono y borde fino. El estado nunca va solo por
// color: lleva palabra y, si se pasa, icono o punto con forma.
export function Pastilla({ tono = 'neutro', icono, tamano = 'md', className, children, ...resto }: HTMLAttributes<HTMLSpanElement> & {
  tono?: TonoPastilla;
  icono?: ReactNode;
  tamano?: 'sm' | 'md';
}) {
  return (
    <span className={['ui-pastilla', className].filter(Boolean).join(' ')} data-tono={tono} data-tamano={tamano} {...resto}>
      {icono}
      <span>{children}</span>
    </span>
  );
}
