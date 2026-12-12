import type { AriaAttributes, ReactElement, ReactNode } from 'react';
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer';
import { RESORTE_HOJA } from './movimiento-reglas';

export type PropiedadesHoja = {
  disparador: ReactElement<Pick<AriaAttributes, 'aria-haspopup' | 'aria-expanded'> & { onClick?: () => void }>;
  abierta?: boolean;
  alCambiar?: (abierta: boolean) => void;
  titulo: string;
  descripcion?: string;
  lado?: 'bottom' | 'end';
  focoFinal?: () => HTMLElement | null;
  /** Corre al terminar de abrirse o cerrarse, animación incluida. */
  alTerminar?: (abierta: boolean) => void;
  children: ReactNode;
};

export default function HojaDrawer({ disparador, abierta, alCambiar, titulo, descripcion, lado = 'bottom', focoFinal, alTerminar, children }: PropiedadesHoja) {
  return (
    <Drawer open={abierta} onOpenChange={alCambiar} onOpenChangeComplete={alTerminar} side={lado} driver="pointer" physics={RESORTE_HOJA}>
      <DrawerTrigger render={disparador} />
      <DrawerBackdrop className="hoja-velo" />
      <DrawerContent className="hoja" finalFocus={focoFinal}>
        <div className="hoja-asa" aria-hidden="true" />
        <div className="hoja-cabecera">
          <DrawerTitle className="hoja-titulo">{titulo}</DrawerTitle>
          <DrawerClose className="control">Cerrar</DrawerClose>
        </div>
        {descripcion ? <DrawerDescription className="hoja-descripcion">{descripcion}</DrawerDescription> : null}
        <div className="hoja-cuerpo">{children}</div>
      </DrawerContent>
    </Drawer>
  );
}
