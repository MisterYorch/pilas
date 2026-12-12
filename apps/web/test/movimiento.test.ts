import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Location } from 'react-router';
import {
  calcularDireccion,
  CURVA_MAESTRA,
  describirTransicion,
  DESPLAZAMIENTOS_PX,
  profundidad,
  RESORTE_HOJA,
  RESORTE_PILDORA,
  TIEMPOS_MS,
} from '../src/carcasa/movimiento-reglas.js';

const css = readFileSync(fileURLToPath(new URL('../../../docs/diseno/movimiento.css', import.meta.url)), 'utf8');
const bloqueNormal = css.slice(css.indexOf(':root {'), css.indexOf('@media'));
const leer = (token: string) => {
  const valor = new RegExp(`--${token}:\\s*([^;]+);`).exec(bloqueNormal)?.[1];
  if (!valor) throw new Error(`Falta --${token} en movimiento.css`);
  return valor.trim();
};
const ms = (token: string) => Number(/^(\d+)ms/.exec(leer(token))?.[1]);
const px = (token: string) => Number(/^(\d+)px/.exec(leer(token))?.[1]);

const ubicacion = (pathname: string, state: unknown = null): Location =>
  ({ pathname, state, key: pathname, search: '', hash: '' }) as Location;

describe('movimiento de la carcasa', () => {
  it('usa las mismas duraciones, desplazamientos y curva que movimiento.css', () => {
    expect(leer('mov-curva')).toBe(`cubic-bezier(${CURVA_MAESTRA.join(', ')})`);
    expect({
      pantalla: ms('mov-pantalla'),
      pantallaSalida: ms('mov-pantalla-salida'),
      detalle: ms('mov-detalle'),
      detalleSalida: ms('mov-detalle-salida'),
      fundido: ms('mov-fundido'),
    }).toEqual(TIEMPOS_MS);
    expect({
      pantalla: px('mov-pantalla-desplazamiento'),
      pantallaSalida: px('mov-pantalla-desplazamiento-salida'),
      detalle: px('mov-detalle-desplazamiento'),
      detalleSalida: px('mov-detalle-desplazamiento-salida'),
    }).toEqual(DESPLAZAMIENTOS_PX);
  });

  it('traduce el resorte 380/36/0,85 de las hojas a periodo y amortiguación', () => {
    const [k, c, m] = [380, 36, 0.85];
    expect(RESORTE_HOJA.response).toBeCloseTo(2 * Math.PI * Math.sqrt(m / k), 2);
    expect(RESORTE_HOJA.dampingRatio).toBeCloseTo(c / (2 * Math.sqrt(k * m)), 2);
    expect(RESORTE_PILDORA).toMatchObject({ stiffness: 420, damping: 34, mass: 0.75 });
  });

  it('calcula la dirección: sección por la navegación, detalle por profundidad', () => {
    expect(profundidad('/noche')).toBe(0);
    expect(profundidad('/inspeccion/IOT-S-001')).toBe(1);
    const lista = ubicacion('/auditar');
    const detalle = ubicacion('/inspeccion/IOT-S-001');
    expect(calcularDireccion(lista, detalle, 'PUSH')).toBe(1);
    expect(calcularDireccion(detalle, lista, 'POP')).toBe(-1);
    expect(calcularDireccion(lista, ubicacion('/inspeccion/demo', { origen: 'navegacion' }), 'PUSH')).toBe(0);
    expect(calcularDireccion(ubicacion('/inspeccion/demo', { origen: 'navegacion' }), lista, 'POP')).toBe(0);
    expect(calcularDireccion(lista, ubicacion('/noche'), 'PUSH')).toBe(0);
  });

  it('con Adelante rehace la entrada que se abre: Auditar → detalle sigue siendo detalle (P2-3)', () => {
    const lista = ubicacion('/auditar', { origen: 'navegacion' });
    const detalle = ubicacion('/inspeccion/IOT-S-001');
    expect(calcularDireccion(detalle, lista, 'POP', 'atras')).toBe(-1);
    expect(calcularDireccion(lista, detalle, 'POP', 'adelante')).toBe(1);
    expect(calcularDireccion(ubicacion('/noche'), lista, 'POP', 'adelante')).toBe(0);
    expect(calcularDireccion(lista, ubicacion('/noche'), 'POP', 'atras')).toBe(0);
  });

  it('ya no define --mov-velo: el velo lo mueve el Drawer con RESORTE_HOJA (P3-1)', () => {
    expect(css).not.toContain('--mov-velo');
  });

  it('describe cada transición y, con movimiento reducido, solo funde', () => {
    expect(describirTransicion(0, false)).toEqual({ tipo: 'pantalla', eje: 'y', entradaMs: 160, salidaMs: 120, entradaPx: 6, salidaPx: -4 });
    expect(describirTransicion(1, false)).toEqual({ tipo: 'detalle-adelante', eje: 'x', entradaMs: 200, salidaMs: 160, entradaPx: 24, salidaPx: -18 });
    expect(describirTransicion(-1, false)).toEqual({ tipo: 'detalle-atras', eje: 'x', entradaMs: 200, salidaMs: 160, entradaPx: -24, salidaPx: 18 });
    expect(describirTransicion(-1, true)).toEqual({ tipo: 'detalle-atras', eje: 'x', entradaMs: 120, salidaMs: 0, entradaPx: 0, salidaPx: 0 });
  });
});
