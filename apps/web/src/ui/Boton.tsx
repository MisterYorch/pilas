import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { IconoFlechaIzquierda } from './iconos';

export type VarianteBoton = 'principal' | 'secundario' | 'fantasma' | 'suave' | 'peligro';
// sm 32 · md 36 (40 táctil) · lg 48 (principal en móvil). Las teclas de campo de 56–64 no son un tamaño de Boton.
export type TamanoBoton = 'sm' | 'md' | 'lg';

type Comunes = {
  variante?: VarianteBoton;
  tamano?: TamanoBoton;
  /** «pastilla» para Volver y acciones de barra; por defecto, radio de 12. */
  forma?: 'normal' | 'pastilla';
  icono?: ReactNode;
  iconoFinal?: ReactNode;
};

export type PropiedadesBoton = Comunes & ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Muestra el giro y anuncia «ocupado» sin perder el foco ni cambiar el ancho. */
  cargando?: boolean;
};

export function atributosBoton({ variante = 'secundario', tamano = 'md', forma = 'normal' }: Comunes, extra?: string) {
  return {
    className: ['ui-boton', extra].filter(Boolean).join(' '),
    'data-variante': variante,
    'data-tamano': tamano,
    'data-forma': forma,
  } as const;
}

export const Boton = forwardRef<HTMLButtonElement, PropiedadesBoton>(function Boton(
  { variante, tamano, forma, icono, iconoFinal, cargando = false, className, children, disabled, onClick, type = 'button', ...resto },
  ref,
) {
  // aria-disabled de quien llama se respeta: así se hace el botón bloqueado que sigue enfocable y dice por qué.
  const bloqueado = cargando || resto['aria-disabled'] === true || resto['aria-disabled'] === 'true';
  // Native button a propósito: ui-sdk Button documenta que para un clic simple basta el nativo (ADR 0004).
  return (
    <button
      ref={ref}
      type={type}
      {...atributosBoton({ variante, tamano, forma }, className)}
      {...resto}
      disabled={disabled}
      aria-busy={cargando || undefined}
      aria-disabled={bloqueado || undefined}
      data-cargando={cargando ? (icono ? 'icono' : 'superpuesto') : undefined}
      onClick={bloqueado ? (evento) => evento.preventDefault() : onClick}
    >
      {cargando ? <span className="ui-giro" aria-hidden="true" /> : icono}
      <span className="ui-boton-texto">{children}</span>
      {iconoFinal}
    </button>
  );
});

export type PropiedadesBotonIcono = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Nombre accesible obligatorio: el icono no habla. */
  etiqueta: string;
  /** Contador o punto sobre el icono (avisos sin leer, pendientes). */
  insignia?: number | string;
  variante?: 'secundario' | 'fantasma';
  children: ReactNode;
};

// 36 × 36 en escritorio, 40 táctil, con área de toque ≥ 44 por un pseudo-elemento que no ocupa sitio.
export const BotonIcono = forwardRef<HTMLButtonElement, PropiedadesBotonIcono>(function BotonIcono(
  { etiqueta, insignia, variante = 'secundario', className, children, type = 'button', ...resto },
  ref,
) {
  const hayInsignia = insignia !== undefined && insignia !== 0 && insignia !== '';
  return (
    <button
      ref={ref}
      type={type}
      className={['ui-boton-icono', className].filter(Boolean).join(' ')}
      data-variante={variante}
      aria-label={hayInsignia ? `${etiqueta}, ${insignia}` : etiqueta}
      title={etiqueta}
      {...resto}
    >
      {children}
      {hayInsignia ? <span className="ui-insignia" aria-hidden="true">{insignia}</span> : null}
    </button>
  );
});

// «Volver»: pastilla fantasma pequeña con flecha (36 px) y filo fino, como «Volver a Activos» de la referencia.
// Nombra el destino («Volver a la noche»).
export function Volver({ children = 'Volver', className, ...resto }: Omit<LinkProps, 'children'> & { children?: ReactNode }) {
  return (
    <Link {...resto} {...atributosBoton({ variante: 'fantasma', tamano: 'md', forma: 'pastilla' }, ['ui-volver', className].filter(Boolean).join(' '))}>
      <IconoFlechaIzquierda tamano={16} />
      <span className="ui-boton-texto">{children}</span>
    </Link>
  );
}
