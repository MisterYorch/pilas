import { expect, test } from 'vitest';
import { encuadreEnMinimapa, limitarDesplazamiento, limitarZoom, origenDesdeMinimapa, zoomAnclado } from './encuadre.js';

const vista = {
  origen: { x: 240, y: 180 },
  lienzo: { x: 1200, y: 900 },
  visible: { x: 600, y: 300 },
};

test('al acercar, el punto del gráfico bajo el puntero sigue en el mismo píxel', () => {
  const puntero = { x: 230, y: 100 };
  expect(zoomAnclado(vista, 2, puntero)).toEqual({ x: 710, y: 180 });
});

test('el pellizco conserva el ancla incluso cuando se mueve el centro entre los dedos', () => {
  expect(zoomAnclado(vista, 1.5, { x: 200, y: 100 }, { x: 220, y: 80 })).toEqual({ x: 440, y: 200 });
});

test('limita el zoom y el desplazamiento a los bordes reales, incluso si una dimensión cabe entera', () => {
  expect(limitarZoom(0.5)).toBe(1);
  expect(limitarZoom(7)).toBe(4);
  expect(limitarDesplazamiento(vista, { x: -12, y: 999 })).toEqual({ x: 0, y: 600 });
  expect(zoomAnclado(vista, 0.5, { x: 600, y: 280 })).toEqual({ x: 0, y: 180 });
});

test('el minimapa representa el tiempo visible y conserva la zona al desplazarse', () => {
  const marco = encuadreEnMinimapa(vista);
  expect(marco).toEqual({ inicio: 0.2, ancho: 0.5 });
  expect(origenDesdeMinimapa(vista, marco.inicio)).toEqual(vista.origen);
  expect(origenDesdeMinimapa(vista, 0.9)).toEqual({ x: 600, y: 180 });
  expect(origenDesdeMinimapa(vista, -0.1)).toEqual({ x: 0, y: 180 });
  expect(encuadreEnMinimapa({ ...vista, lienzo: { x: 0, y: 50 } })).toEqual({ inicio: 0, ancho: 1 });
});
