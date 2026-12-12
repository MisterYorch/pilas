import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { Visor } from './Visor';
import { crearEscala } from './geometria';

test('cada visor tiene una ayuda de teclado propia', () => {
  const minimapa = {
    escala: crearEscala('2026-12-10T22:00', '2026-12-11T06:00'),
    cierre: '2026-12-10T23:00', apertura: '2026-12-11T05:30',
    marcas: [], filas: [], trabajos: [], conflictos: [], conflictosDe: new Map(), onSeleccionar: () => undefined,
  };
  const html = renderToStaticMarkup(
    <>
      <Visor nombre="Línea 1" minimapa={minimapa}>{null}</Visor>
      <Visor nombre="Línea 2" minimapa={minimapa}>{null}</Visor>
    </>,
  );
  const ayudas = [...html.matchAll(/<p class="visualmente-oculto" id="([^"]+)"/g)].map(([, id]) => id);
  const referencias = [...html.matchAll(/aria-describedby="([^"]+)"/g)].map(([, id]) => id);

  expect(new Set(ayudas).size).toBe(2);
  expect(referencias).toEqual(ayudas);
});
