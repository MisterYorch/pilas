/**
 * Geometría de la marca Pilas v3 (TMP-73). Una sola fuente para el símbolo, el logotipo, la mascota, el
 * favicon y los iconos: docs/diseno/marca/v3/construir.tsx genera los SVG sueltos con estas mismas rutas.
 *
 * Rejilla de 48 × 48. El frente es el del tren CAF del Metro de Quito visto de frente (fotos públicas en
 * docs/diseno/marca/v3/MARCA-V3.md §1): cabina alta que se cierra hacia el techo, parabrisas grande más
 * ancho arriba, faros en las esquinas bajas y librea roja facetada abajo.
 *
 * El símbolo es ese frente partido en dos piezas: la P (fuste y panza, con el parabrisas como contraforma)
 * y el bloque de la librea abajo a la derecha. Por debajo de 24 px queda la silueta (P y librea); desde 24 px
 * se dibujan faros y facetas y se lee el tren.
 */

const n = (v: number) => String(Math.round(v * 100) / 100);

/** Los lados de la cabina se cierran 1,1 unidades hacia el techo, como el frente CAF. */
const izq = (y: number) => 6 + (1.1 * (45 - y)) / 30.5;
const der = (y: number) => 42 - (1.1 * (45 - y)) / 30.5;

const TECHO = `L7.1 14.5C7.1 7.9 12.4 3 19 3H29C35.6 3 40.9 7.9 40.9 14.5`;
const BASE_IZQ = `H10.5C8 45 ${n(izq(40.5))} 43 ${n(izq(40.5))} 40.5`;

/** Silueta completa del frente (la mascota). */
export const CABINA = `M${n(izq(40.5))} 40.5${TECHO}L${n(der(40.5))} 40.5C${n(der(40.5))} 43 40 45 37.5 45${BASE_IZQ}Z`;

/** Máscara del parabrisas: trapecio invertido con el borde inferior curvo, como el CAF MQ117. En el símbolo es la contraforma de la P. */
export const PARABRISAS = 'M15.6 8.6H32.4C34.1 8.6 35.3 10.1 35 11.8L33.8 19.3C33.6 20.5 32.6 21.4 31.4 21.6Q24 23 16.6 21.6C15.4 21.4 14.4 20.5 14.2 19.3L13 11.8C12.7 10.1 13.9 8.6 15.6 8.6Z';

/** La P: fuste a la izquierda y panza arriba. Se pinta con fill-rule evenodd para que el parabrisas quede hueco. */
export const LETRA_P = `M${n(izq(40.5))} 40.5${TECHO}L${n(der(25))} 25C${n(der(25))} 26.1 ${n(der(25) - 0.9)} 27 ${n(der(25) - 2)} 27H16V41C16 43.2 14.2 45 12 45${BASE_IZQ}Z${PARABRISAS}`;

/** Bloque de la librea, separado de la P por una junta de 2 unidades. */
export const LIBREA = `M19.6 29H${n(der(29) - 1.6)}C${n(der(29) - 0.7)} 29 ${n(der(29))} 29.7 ${n(der(29))} 30.6L${n(der(40.5))} 40.5C${n(der(40.5))} 43 40 45 37.5 45H19.6C18.7 45 18 44.3 18 43.4V30.6C18 29.7 18.7 29 19.6 29Z`;

/** Facetas de la librea (el rojo «low-poly» del tren de Quito), recortadas por LIBREA. */
export const FACETAS_LIBREA = { luz: 'M17.5 28.5H29.5L17.5 38.5Z', sombra: 'M27 45.5L42.5 28.5V45.5Z' } as const;

/** Faros del símbolo: uno en el fuste y otro en la librea, simétricos respecto al centro (x = 24). */
export const FAROS = [{ cx: 11.1, cy: 39, r: 2.3 }, { cx: 36.9, cy: 39, r: 2.3 }] as const;

/**
 * «ilas» en Geist (SIL Open Font License 1.1, la tipografía del sistema) a peso 760, convertida a
 * curvas con fontTools y llevada a la rejilla: línea base en y = 45 y altura de mayúscula = 42, la de la P.
 */
export const LETRAS_ILAS = 'M47.66 45V13.22H57.31V45ZM47.5 9.55V2.13H57.48V9.55ZM72.75 45Q68.67 45 66.36 42.94Q64.05 40.88 64.05 36.27V3H73.7V35.22Q73.7 36.68 74.4 37.31Q75.09 37.94 76.38 37.94H78.37V45ZM92.04 45.71Q87.06 45.71 83.91 43.42Q80.77 41.13 80.77 37.02Q80.77 32.83 83.45 30.54Q86.14 28.26 91.33 27.18L101.34 25.15Q101.34 22.26 100.05 20.77Q98.76 19.29 96.36 19.29Q94 19.29 92.68 20.4Q91.36 21.51 90.95 23.63L81.3 23.26Q82.23 17.84 86.12 15.18Q90.01 12.51 96.36 12.51Q103.67 12.51 107.33 15.89Q110.99 19.27 110.99 25.89V36.24Q110.99 37.65 111.46 38.11Q111.93 38.58 112.82 38.58H113.64V45Q113.19 45.14 112.19 45.26Q111.19 45.37 110.21 45.37Q108.38 45.37 106.69 44.76Q104.99 44.14 103.93 42.52Q102.87 40.9 102.87 37.9L103.64 38.61Q103.05 40.75 101.54 42.36Q100.03 43.96 97.64 44.84Q95.25 45.71 92.04 45.71ZM94.47 39.29Q96.5 39.29 98.03 38.48Q99.57 37.67 100.46 36.13Q101.34 34.58 101.34 32.36V30.96L94.74 32.43Q92.78 32.85 91.74 33.77Q90.7 34.68 90.7 36.12Q90.7 37.63 91.65 38.46Q92.6 39.29 94.47 39.29ZM131.32 45.71Q126.06 45.71 122.71 44.33Q119.35 42.95 117.66 40.53Q115.96 38.11 115.73 34.99L125.49 34.68Q125.88 36.84 127.23 37.97Q128.58 39.1 131.36 39.1Q133.58 39.1 134.72 38.37Q135.87 37.63 135.87 36.17Q135.87 35.23 135.42 34.61Q134.96 34 133.67 33.53Q132.37 33.06 129.86 32.63Q124.76 31.76 121.87 30.56Q118.98 29.36 117.8 27.48Q116.63 25.6 116.63 22.78Q116.63 18.15 120.27 15.33Q123.9 12.51 131.2 12.51Q136.11 12.51 139.25 13.94Q142.4 15.37 144.01 17.87Q145.63 20.37 145.84 23.59L136.2 23.95Q136.17 22.47 135.59 21.38Q135.02 20.29 133.9 19.7Q132.79 19.12 131.08 19.12Q128.95 19.12 127.75 20.02Q126.56 20.91 126.56 22.45Q126.56 23.52 127.05 24.22Q127.55 24.92 128.75 25.35Q129.96 25.78 132 26.08Q137.08 26.77 140.11 28.04Q143.14 29.31 144.47 31.26Q145.81 33.22 145.81 36Q145.81 40.71 141.95 43.21Q138.1 45.71 131.32 45.71Z';
export const ANCHO_LOGOTIPO = 146;

/** Librea de la mascota: banda baja que sube por los lados, en cinco facetas. Se recorta con CABINA. */
export const LIBREA_MASCOTA = {
  base: 'M0 30L13 34H35L48 30V48H0Z',
  sombra: ['M0 30L13 34L5 48H0Z', 'M35 34L48 30V48H42Z'],
  luz: ['M24 34L30 48H14Z'],
} as const;

/**
 * Logo v5 (MARCA-Y-BURBUJA, TMP-163): la cara frontal del tren de la mascota, sin ojos. Mismo frente (CABINA),
 * mismo parabrisas y misma librea que la mascota, en la rejilla de 48.
 */
export const CARA_FAROS = [{ cx: 12.4, cy: 38.6 }, { cx: 35.6, cy: 38.6 }] as const;
/** Librea de la cara: banda baja con la junta en V del frente, recortada por CABINA. */
export const CARA_LIBREA = 'M0 29.5L13 33.5H35L48 29.5V48H0Z';
/** Faceta de luz de la librea (el rojo «low-poly»), recortada por CABINA. */
export const CARA_LIBREA_LUZ = 'M17 33.5H31L24 45.5Z';

/** «P» en Geist a peso 760, dibujada en la rejilla de «ilas»: línea base en y = 45 y altura de mayúscula = 42. */
export const LETRA_P_GEIST = 'M0 3H17.2C25.6 3 31 8.2 31 16.4C31 24.6 25.6 29.8 17.2 29.8H9.65V45H0ZM9.65 10.9V21.9H16.4C19.9 21.9 21.6 19.9 21.6 16.4C21.6 12.9 19.9 10.9 16.4 10.9Z';
/** «ilas» empieza en x = 47,5; con este desplazamiento queda a la distancia de Geist tras la P. */
export const DESPLAZAMIENTO_ILAS = -13;
