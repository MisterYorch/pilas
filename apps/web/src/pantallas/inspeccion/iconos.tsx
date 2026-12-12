import type { ReactNode } from 'react';

const trazos = {
  foto: <><path d="M13.5 5c0-.55-.45-1-1-1h-2L9 2H5L3.5 4h-2c-.55 0-1 .45-1 1v6c0 .55.45 1 1 1h11c.55 0 1-.45 1-1V5Z" /><circle cx="7" cy="7.5" r="2.25" /></>,
  sinRed: <><path d="m.5.5 13 13" /><circle cx="7" cy="11.94" r="1.31" /><path d="M4.53 9c.33-.33.71-.6 1.14-.78" /><path d="M2.36 7.31c.61-.61 1.26-.99 1.26-.99" /><path d="M5.55 5.54s.59-.16 1.45-.16c.86 0 1.72.17 2.52.5.8.33 1.52.82 2.13 1.43" /><path d="M3.48 3.46A9.2 9.2 0 0 1 7 2.76c1.2 0 2.4.24 3.52.7 1.12.46 2.13 1.14 2.98 1.99" /><path d="M.5 5.45c.36-.36.73-.66 1.18-.99" /></>,
  recibido: <><path d="M9.8 8.55 6.6 12.16l-1.6-1.2" /><path d="M10.77 10.99a2.7 2.7 0 0 0 .52-5.38.17.17 0 0 1-.12-.2 3.99 3.99 0 0 0-7.7-1.24.2.2 0 0 1-.21.13 3.06 3.06 0 0 0-1.97 5.4c.46.4 1.03.66 1.63.75" /></>,
  telefono: <><rect x="2.5" y=".5" width="9" height="13" rx="1" /><path d="M6.5 11h1" /></>,
  critico: <><path d="M9.79 13.21a1 1 0 0 1-.7.29H4.91a1 1 0 0 1-.7-.29L.79 9.79a1 1 0 0 1-.29-.7V4.91c0-.27.1-.52.29-.7L4.21.79c.18-.19.43-.29.7-.29h4.18c.26 0 .52.1.7.29l3.42 3.42c.19.18.29.43.29.7v4.18c0 .26-.1.52-.29.7l-3.42 3.42Z" /><path d="M7 4v3.25" /><circle cx="7" cy="9.75" r=".25" /></>,
  atras: <path d="M13 7H1.5M6.5 2 1.5 7l5 5" />,
  siguiente: <path d="M1 7h11.5M7.5 2l5 5-5 5" />,
  aprobado: <><circle cx="7" cy="7" r="6.5" /><path d="M4 7.25 6 9.25 10 4.75" /></>,
  noAplica: <><circle cx="7" cy="7" r="6.5" /><path d="M4 7h6" /></>,
  cola: <><path d="M13.5 8H10a1 1 0 0 0-1 1 2 2 0 0 1-4 0 1 1 0 0 0-1-1H.5v4.5c0 .55.45 1 1 1h11c.55 0 1-.45 1-1V8Z" /><path d="M4.5 4 7 6.5 9.5 4" /><path d="M7 .5v6" /></>,
} satisfies Record<string, ReactNode>;

export type NombreIcono = keyof typeof trazos;

export function Icono({ nombre }: { nombre: NombreIcono }) {
  return (
    <svg className="icono" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth={1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {trazos[nombre]}
    </svg>
  );
}

export const creditoIconos = 'Iconos: Free icons from Streamline (Core Line, CC BY 4.0, modificados); atrás, siguiente, aprobado y no aplica, propios.';
