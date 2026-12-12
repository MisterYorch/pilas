/** Lee un token de movimiento (`--mov-riel`, …) y devuelve su duración y curva en JavaScript. */
export function leerTokenMovimiento(nombre: string): { duracion: number; curva: (t: number) => number; curvaCss: string } {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return { duracion: 0, curva: (t) => t, curvaCss: 'linear' };
  const valor = getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
  const duracion = Number(/([\d.]+)ms/.exec(valor)?.[1] ?? 0);
  const curvaCss = /cubic-bezier\([^)]+\)/.exec(valor)?.[0];
  const puntos = curvaCss?.slice(13, -1).split(',').map(Number);
  return {
    duracion: Number.isFinite(duracion) ? duracion : 0,
    curva: puntos?.length === 4 ? bezier(puntos[0]!, puntos[1]!, puntos[2]!, puntos[3]!) : (t) => t,
    curvaCss: curvaCss ?? 'linear',
  };
}

function bezier(x1: number, y1: number, x2: number, y2: number) {
  const coordenada = (t: number, a: number, b: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
  return (x: number) => {
    let bajo = 0;
    let alto = 1;
    for (let paso = 0; paso < 24; paso++) {
      const medio = (bajo + alto) / 2;
      if (coordenada(medio, x1, x2) < x) bajo = medio; else alto = medio;
    }
    return coordenada((bajo + alto) / 2, y1, y2);
  };
}

/** Desplaza un contenedor con el movimiento de detalle; con movimiento reducido, salta. */
export function animarDesplazamiento(elemento: HTMLElement, izquierda: number, arriba: number): () => void {
  const { duracion, curva } = leerTokenMovimiento('--mov-detalle');
  const origenX = elemento.scrollLeft;
  const origenY = elemento.scrollTop;
  if (duracion <= 0) {
    elemento.scrollTo(izquierda, arriba);
    return () => {};
  }
  let marco = 0;
  const comienzo = performance.now();
  const paso = (ahora: number) => {
    const t = Math.min(1, (ahora - comienzo) / duracion);
    const avance = curva(t);
    elemento.scrollTo(origenX + (izquierda - origenX) * avance, origenY + (arriba - origenY) * avance);
    if (t < 1) marco = requestAnimationFrame(paso);
  };
  marco = requestAnimationFrame(paso);
  return () => cancelAnimationFrame(marco);
}
