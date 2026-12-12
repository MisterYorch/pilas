import { useCallback, useLayoutEffect, useRef } from 'react';
import type { RespuestaRiesgo } from '../../../../../packages/dominio/src/riesgo/contrato.js';

const idMovimiento = 'auditar-reordenar';

function filasDe(lista: HTMLUListElement) {
  return lista.querySelectorAll<HTMLLIElement>(':scope > li[data-intervencion]');
}

function milisegundos(valor: string) {
  const numero = Number.parseFloat(valor);
  return valor.trim().endsWith('ms') ? numero : numero * 1000;
}

export function usarReordenacion(resultado: RespuestaRiesgo | null) {
  const lista = useRef<HTMLUListElement>(null);
  const posiciones = useRef<Map<string, number> | null>(null);

  useLayoutEffect(() => {
    const anteriores = posiciones.current;
    posiciones.current = null;
    const elemento = lista.current;
    if (!anteriores || !elemento) return;

    const filas = Array.from(filasDe(elemento));
    for (const fila of filas) {
      fila.getAnimations().filter((animacion) => animacion.id === idMovimiento).forEach((animacion) => animacion.cancel());
    }

    const estilos = getComputedStyle(elemento);
    const duracion = milisegundos(estilos.animationDuration);
    if (!(duracion > 0) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const retrasoMaximo = milisegundos(estilos.getPropertyValue('--mov-reordenar-retraso-max'));
    const desplazamientoEntrada = Number.parseFloat(estilos.getPropertyValue('--espacio-3'));
    const inicio = elemento.getBoundingClientRect().top;
    const desplazamientos = filas.map((fila) => {
      const antes = anteriores.get(fila.dataset.intervencion!);
      return antes === undefined ? desplazamientoEntrada : antes - (fila.getBoundingClientRect().top - inicio);
    });
    desplazamientos.forEach((distancia, indice) => {
      if (!distancia) return;
      const animacion = filas[indice]!.animate(
        [{ transform: `translateY(${distancia}px)` }, { transform: 'translateY(0)' }],
        { duration: duracion, easing: estilos.animationTimingFunction, delay: Math.min(indice * retrasoMaximo / 4, retrasoMaximo), fill: 'backwards' },
      );
      animacion.id = idMovimiento;
    });
  }, [resultado]);

  const capturar = useCallback(() => {
    const elemento = lista.current;
    if (!elemento) return;
    const inicio = elemento.getBoundingClientRect().top;
    posiciones.current = new Map(
      Array.from(filasDe(elemento), (fila) => [fila.dataset.intervencion!, fila.getBoundingClientRect().top - inicio]),
    );
  }, []);

  return { lista, capturar };
}
