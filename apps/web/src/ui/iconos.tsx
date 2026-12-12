import type { SVGProps } from 'react';

// Iconos de trazo de las primitivas v4: 24 × 24, trazo 1,75, puntas redondas, color = currentColor.
// Siempre decorativos (aria-hidden): el nombre lo pone el control que los lleva.
type Propiedades = SVGProps<SVGSVGElement> & { tamano?: number };

function Icono({ tamano = 18, children, ...resto }: Propiedades) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={tamano}
      height={tamano}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...resto}
    >
      {children}
    </svg>
  );
}

export const IconoFlechaIzquierda = (p: Propiedades) => <Icono {...p}><path d="M19 12H5M11 6l-6 6 6 6" /></Icono>;
export const IconoFlechaDerecha = (p: Propiedades) => <Icono {...p}><path d="M5 12h14M13 6l6 6-6 6" /></Icono>;
export const IconoChevronDerecha = (p: Propiedades) => <Icono {...p}><path d="M9 6l6 6-6 6" /></Icono>;
export const IconoChevronAbajo = (p: Propiedades) => <Icono {...p}><path d="M6 9l6 6 6-6" /></Icono>;
export const IconoVisto = (p: Propiedades) => <Icono {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></Icono>;
export const IconoCerrar = (p: Propiedades) => <Icono {...p}><path d="M6 6l12 12M18 6L6 18" /></Icono>;
export const IconoMas = (p: Propiedades) => <Icono {...p}><path d="M12 5v14M5 12h14" /></Icono>;
export const IconoCampana = (p: Propiedades) => (
  <Icono {...p}>
    <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z" />
    <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
  </Icono>
);
export const IconoPersona = (p: Propiedades) => (
  <Icono {...p}>
    <circle cx="12" cy="8.5" r="3.5" />
    <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
  </Icono>
);
export const IconoReloj = (p: Propiedades) => (
  <Icono {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Icono>
);
// Formas de estado (DESIGN «la regla de la forma primero»): octágono = bloqueado, círculo con visto = aprobado,
// triángulo = conflicto, reloj = pendiente.
export const IconoOctagono = (p: Propiedades) => (
  <Icono {...p}>
    <path d="M8.3 3.5h7.4l5.3 5.3v7.4l-5.3 5.3H8.3L3 16.2V8.8l5.3-5.3Z" />
    <path d="M8 12h8" />
  </Icono>
);
export const IconoCirculoVisto = (p: Propiedades) => (
  <Icono {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M8.3 12.3l2.5 2.5 4.9-5.1" />
  </Icono>
);
export const IconoAlerta = (p: Propiedades) => (
  <Icono {...p}>
    <path d="M12 4.5 21 19.5H3L12 4.5Z" />
    <path d="M12 10v4M12 17h.01" />
  </Icono>
);
export const IconoInfo = (p: Propiedades) => (
  <Icono {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5M12 8h.01" />
  </Icono>
);
