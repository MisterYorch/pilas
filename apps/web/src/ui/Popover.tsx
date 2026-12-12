import type { ReactElement, ReactNode } from 'react';
import { Popover as PopoverSdk, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';

// Popover v4: tarjeta flotante de radio 20 con sombra suave. ui-sdk pone el rol de diálogo, el foco al abrir,
// Escape, el clic fuera y la vuelta del foco al disparador; aquí solo forma, color y entrada.
export function Popover({ disparador, titulo, tituloVisible = true, descripcion, abierto, alCambiar, lado = 'bottom', alinear = 'end', ancho = 'md', children }: {
  disparador: ReactElement;
  titulo: string;
  tituloVisible?: boolean;
  descripcion?: ReactNode;
  abierto?: boolean;
  alCambiar?: (abierto: boolean) => void;
  lado?: 'top' | 'bottom' | 'left' | 'right';
  alinear?: 'start' | 'center' | 'end';
  ancho?: 'sm' | 'md';
  children: ReactNode;
}) {
  return (
    <PopoverSdk open={abierto} onOpenChange={alCambiar}>
      <PopoverTrigger render={disparador} />
      <PopoverContent className="ui-popover" data-ancho={ancho} side={lado} align={alinear} sideOffset={8} collisionPadding={12}>
        <PopoverTitle className={tituloVisible ? 'ui-popover-titulo' : 'visualmente-oculto'}>{titulo}</PopoverTitle>
        {descripcion ? <PopoverDescription className="ui-popover-descripcion">{descripcion}</PopoverDescription> : null}
        {children}
      </PopoverContent>
    </PopoverSdk>
  );
}
