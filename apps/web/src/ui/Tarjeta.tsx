import type { HTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { IconoChevronDerecha } from './iconos';

// Tarjeta sin bordes duros y muy redondeada: superficie blanca sobre crema, filo de 1 px casi invisible.
// «hundida» para un bloque dentro de otra tarjeta (como la ruta A → B de la referencia).
export function Tarjeta({ como: Etiqueta = 'section', variante = 'normal', relleno = 'md', className, children, ...resto }: HTMLAttributes<HTMLElement> & {
  como?: 'section' | 'article' | 'div' | 'li';
  variante?: 'normal' | 'hundida';
  relleno?: 'sm' | 'md' | 'lg';
}) {
  return (
    <Etiqueta className={['ui-tarjeta', className].filter(Boolean).join(' ')} data-variante={variante} data-relleno={relleno} {...resto}>
      {children}
    </Etiqueta>
  );
}

// Fila de lista con flecha a la derecha: toda la tarjeta es el enlace.
export function TarjetaEnlace({ titulo, detalle, inicio, fin, className, ...resto }: Omit<LinkProps, 'children' | 'title'> & {
  titulo: ReactNode;
  detalle?: ReactNode;
  inicio?: ReactNode;
  fin?: ReactNode;
}) {
  return (
    <Link className={['ui-tarjeta ui-tarjeta-enlace', className].filter(Boolean).join(' ')} {...resto}>
      {inicio ? <span className="ui-tarjeta-inicio">{inicio}</span> : null}
      <span className="ui-tarjeta-cuerpo">
        <span className="ui-tarjeta-titulo">{titulo}</span>
        {detalle ? <span className="ui-tarjeta-detalle">{detalle}</span> : null}
      </span>
      {fin ? <span className="ui-tarjeta-fin">{fin}</span> : null}
      <IconoChevronDerecha className="ui-tarjeta-flecha" tamano={18} />
    </Link>
  );
}
