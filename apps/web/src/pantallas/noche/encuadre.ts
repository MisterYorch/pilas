export interface Punto {
  x: number;
  y: number;
}

/** Píxeles del área de datos. El eje fijo de horas y la columna fija de zonas quedan fuera. */
export interface Encuadre {
  origen: Punto;
  lienzo: Punto;
  visible: Punto;
}

export const ZOOM_MINIMO = 1;
export const ZOOM_MAXIMO = 4;
export const PASO_ZOOM = Math.SQRT2;

const limitar = (valor: number, min: number, max: number) => Math.min(max, Math.max(min, valor));

export function limitarZoom(zoom: number): number {
  return limitar(zoom, ZOOM_MINIMO, ZOOM_MAXIMO);
}

export function limitarDesplazamiento({ lienzo, visible }: Encuadre, origen: Punto): Punto {
  return {
    x: limitar(origen.x, 0, Math.max(0, lienzo.x - visible.x)),
    y: limitar(origen.y, 0, Math.max(0, lienzo.y - visible.y)),
  };
}

/** Escala el tiempo bajo el puntero. La altura solo cambia de posición si se mueve el centro del pellizco. */
export function zoomAnclado(vista: Encuadre, factor: number, ancla: Punto, destino = ancla): Punto {
  const lienzo = { x: vista.lienzo.x * factor, y: vista.lienzo.y };
  return limitarDesplazamiento({ ...vista, lienzo }, {
    x: (vista.origen.x + ancla.x) * factor - destino.x,
    y: vista.origen.y + ancla.y - destino.y,
  });
}

/** Proyección horizontal del gráfico en la regla de tiempo, entre 0 y 1. */
export function encuadreEnMinimapa(vista: Encuadre) {
  const ancho = vista.lienzo.x;
  if (ancho <= 0) return { inicio: 0, ancho: 1 };
  const visible = Math.min(1, vista.visible.x / ancho);
  return { inicio: limitar(vista.origen.x / ancho, 0, 1 - visible), ancho: visible };
}

export function origenDesdeMinimapa(vista: Encuadre, inicio: number): Punto {
  return { x: limitar(inicio * vista.lienzo.x, 0, Math.max(0, vista.lienzo.x - vista.visible.x)), y: vista.origen.y };
}
