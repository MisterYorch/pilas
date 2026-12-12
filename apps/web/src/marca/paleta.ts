/**
 * Marca Pilas v3 (TMP-73, ADR 0009). El nombre vive en esta constante.
 * «¡Pilas!» es «¡atento!» en Ecuador.
 */
/**
 * Nombre de la mascota (el tren con cara), distinto del producto, como Dex en Deska. Provisional: lo confirma el
 * propietario (feedback v7, punto 5). Es la única fuente; aún no la usa ninguna pantalla (la burbuja de avisos
 * quedó fuera del congelado, MARCA-SOLO TMP-163).
 */
export const MASCOTA_NOMBRE = 'Chaski';

/** El homónimo «Pilas!» obliga a publicar el nombre siempre con su descriptor (ADR 0009, nota del 10-dic). */
export const MARCA = {
  nombre: 'Pilas',
  lema: 'supervisión del mantenimiento del Metro',
  descriptor: 'Pilas · supervisión del mantenimiento del Metro',
} as const;

/**
 * Colores de la marca por tema. Son de ilustración, no de interfaz: el rojo Metro #E6223D solo vive en la
 * librea (el bloque de la P y la banda de la mascota). Los componentes los leen como --marca-* (marca.css);
 * los SVG sueltos y los iconos los reciben literales del constructor.
 */
export const PALETA_MARCA = {
  claro: {
    tinta: '#1F211F', // la P y las letras: la tinta del sistema v4
    rojo: '#E6223D',
    rojoSombra: '#C91D36',
    rojoLuz: '#EF4A60',
    faro: '#FFE2A0',
    cuerpo: '#FFFFFF',
    contorno: '#1F211F',
    exterior: '#1F211F', // lo que queda fuera de la cabina: pantógrafo y riel
    techo: '#CDD1D5',
    vidrio: '#25313A',
    ojos: '#F6F3EA',
    capsula: '#DEE1E4',
    piloto: '#B3122B',
    bogie: '#2E312F',
    apagado: '#8A9097',
    vapor: '#D2D6DA',
    ventanaEncendida: '#E58A7C',
    boca: '#3B3E43',
    ambar: '#8A530B',
    ambarFondo: '#FEF6E4',
    verde: '#16331F',
    verdeFondo: '#DCF0DC',
    fondo: '#F8F8F5',
  },
  tunel: {
    tinta: '#F5F5F7',
    rojo: '#E6223D',
    rojoSombra: '#C41C34',
    rojoLuz: '#EC4259',
    faro: '#FFD98A',
    cuerpo: '#E9EAEE',
    contorno: '#0E0F11',
    exterior: '#9EA3A9',
    techo: '#9EA3A9',
    vidrio: '#1B232A',
    ojos: '#FFF3DC',
    capsula: '#B9BDC2',
    piloto: '#B3122B',
    bogie: '#0E0F11',
    apagado: '#6E737A',
    vapor: '#5E6268',
    // Ventanas encendidas en Túnel: rojo cálido y tenue, no alarma (5,3:1 sobre la pastilla pulsada).
    ventanaEncendida: '#E8806F',
    boca: '#0B0C0E',
    ambar: '#F5D58C',
    ambarFondo: '#3B301A',
    verde: '#CDEFA0',
    verdeFondo: '#1F3524',
    fondo: '#151618',
  },
} as const;

export type TemaMarca = keyof typeof PALETA_MARCA;
export type ColorMarca = keyof (typeof PALETA_MARCA)['claro'];

/** Nombre CSS de un color: tinta → --marca-tinta, rojoSombra → --marca-rojo-sombra. */
export const variableMarca = (nombre: ColorMarca) => `--marca-${nombre.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;

/** Valor CSS de un color de la marca: la variable del tema con el valor claro de respaldo. */
export const colorMarca = (nombre: ColorMarca) => `var(${variableMarca(nombre)}, ${PALETA_MARCA.claro[nombre]})`;
