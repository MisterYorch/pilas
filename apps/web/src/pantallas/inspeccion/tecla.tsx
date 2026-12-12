import { type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Icono, type NombreIcono } from './iconos';

interface PropsTecla extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  accion: string;
  consecuencia?: string;
  icono?: NombreIcono;
  principal?: boolean;
  extra?: ReactNode;
}

// Tecla de campo en Modo Túnel y tesela en Planificación (DESIGN.md, «Botones»): la forma la pone el CSS.
export function Tecla({ accion, consecuencia, icono, principal = false, extra, className, ...resto }: PropsTecla) {
  return (
    <button
      type="button"
      {...resto}
      className={['tecla', principal ? 'tecla-principal' : '', className ?? ''].filter(Boolean).join(' ')}
    >
      {icono && <span className="tecla-icono"><Icono nombre={icono} /></span>}
      <span className="tecla-rotulo">
        <span className="tecla-accion">{accion}</span>
        {consecuencia && <span className="tecla-consecuencia">{consecuencia}</span>}
      </span>
      {extra}
    </button>
  );
}
