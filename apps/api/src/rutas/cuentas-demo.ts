import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';

export const actoresDemo = ['supervisor', 'mantenedor', 'operador'] as const;
export const versionScryptDemo = 2;
export const opcionesScryptDemo = {
  1: { N: 2 ** 14, r: 8, p: 1, maxmem: 32 * 1024 * 1024 },
  2: { N: 2 ** 15, r: 8, p: 1, maxmem: 40 * 1024 * 1024 },
} as const;

/**
 * Palabras cortas, comunes y sin tildes ni eñe, para teclear la frase en un teléfono en menos de 10 s.
 * Cuatro palabras de esta lista dan casi 32 bits: suficiente para cuentas de demo con datos inventados,
 * con una cuota de 8 fallos por minuto por IP y usuario y una cola acotada de verificaciones.
 */
export const palabrasDemo = [
  'agua', 'aire', 'alba', 'alma', 'ancla', 'arco', 'arena', 'arpa', 'arroz', 'astro', 'avena', 'barco',
  'baile', 'balsa', 'banco', 'barro', 'beso', 'bici', 'boca', 'bola', 'bolsa', 'bombo', 'bosque', 'bote',
  'brazo', 'brisa', 'bruma', 'buzo', 'cable', 'cabra', 'cacao', 'caja', 'calle', 'calma', 'cama', 'campo',
  'canoa', 'canto', 'capa', 'cara', 'carta', 'casa', 'cebra', 'cerro', 'cielo', 'cine', 'cinta', 'circo',
  'clavo', 'cobre', 'coco', 'codo', 'cofre', 'cola', 'copa', 'coral', 'corte', 'costa', 'cubo', 'cueva',
  'cuna', 'dado', 'danza', 'dedo', 'disco', 'dulce', 'duna', 'eco', 'eje', 'faro', 'fiesta', 'fila',
  'flor', 'foca', 'fresa', 'fruta', 'fuego', 'gafas', 'gallo', 'ganso', 'gato', 'globo', 'goma', 'gorra',
  'grano', 'grillo', 'haba', 'hada', 'hielo', 'higo', 'hilo', 'hoja', 'hongo', 'hora', 'horno', 'huevo',
  'humo', 'idea', 'isla', 'jarra', 'jaula', 'joya', 'jugo', 'junco', 'kiwi', 'lago', 'lana', 'lata',
  'lazo', 'leche', 'libro', 'lima', 'lino', 'llama', 'llave', 'lobo', 'loro', 'luna', 'lupa', 'mango',
  'mano', 'manta', 'mapa', 'mar', 'marco', 'mesa', 'miel', 'mina', 'mono', 'monte', 'mora', 'moto',
  'mula', 'muro', 'nabo', 'nariz', 'nido', 'nieve', 'noche', 'nube', 'nudo', 'nuez', 'ola', 'olivo',
  'olla', 'onda', 'oreja', 'oro', 'oso', 'oveja', 'pala', 'palma', 'pan', 'papa', 'pato', 'paz',
  'pera', 'perla', 'perro', 'pez', 'piano', 'pie', 'piedra', 'pino', 'pipa', 'pista', 'plata', 'playa',
  'pluma', 'polvo', 'pozo', 'prado', 'puma', 'pulpo', 'queso', 'radio', 'rama', 'rana', 'rayo', 'red',
  'reloj', 'remo', 'roca', 'rosa', 'rueda', 'ruta', 'sal', 'salsa', 'sapo', 'selva', 'silla', 'sol',
  'sopa', 'taza', 'techo', 'tela', 'tigre', 'tinta', 'toro', 'torre', 'trigo', 'tren', 'tubo', 'tuna',
  'uva', 'vaca', 'valle', 'vaso', 'vela', 'verde', 'vino', 'yate', 'yeso', 'yuca', 'zorro', 'zumo',
  'ajo', 'bota', 'burro', 'carro', 'cuy', 'gota', 'loma', 'nave', 'ostra', 'pasto', 'plato', 'pollo',
  'reina', 'sello', 'tapa', 'trompo', 'viaje', 'vapor', 'choclo', 'conejo', 'cometa', 'collar', 'chispa', 'tambor',
] as const;

/** Espacios repetidos o al borde no cuentan: el teclado del teléfono los añade al autocompletar. */
export function normalizarContrasena(contrasena: string) {
  return contrasena.normalize('NFC').trim().replace(/\s+/g, ' ');
}

export function fraseDemo(palabras = 4) {
  return Array.from({ length: palabras }, () => palabrasDemo[randomInt(palabrasDemo.length)]).join(' ');
}

function hashDemo(contrasena: string, sal: string, version: keyof typeof opcionesScryptDemo) {
  return scryptSync(normalizarContrasena(contrasena), sal, 64, opcionesScryptDemo[version]).toString('hex');
}

export function generarCuentasDemo() {
  const credenciales = actoresDemo.map((actorId) => ({ actorId, usuario: actorId, contrasena: fraseDemo() }));
  const cuentas = credenciales.map(({ actorId, usuario, contrasena }) => {
    const sal = randomBytes(16).toString('hex');
    return { actorId, usuario, sal, versionScrypt: versionScryptDemo, hash: hashDemo(contrasena, sal, versionScryptDemo) };
  });
  return {
    credenciales,
    entorno: {
      PILAS_SESION_CUENTAS: JSON.stringify(cuentas),
      PILAS_SESION_CLAVE: randomBytes(32).toString('hex'),
    },
  };
}

/** Comprueba que unas credenciales guardadas abren las cuentas de un sesion.env, antes de reutilizarlo. */
export function credencialesCoinciden(
  credenciales: ReadonlyArray<{ actorId: string; usuario: string; contrasena: string }>,
  cuentas: ReadonlyArray<{ actorId: string; usuario: string; sal: string; hash: string; versionScrypt?: keyof typeof opcionesScryptDemo }>,
) {
  return credenciales.length === cuentas.length && cuentas.every((cuenta) => {
    const credencial = credenciales.find(({ usuario }) => usuario === cuenta.usuario);
    return credencial?.actorId === cuenta.actorId
      && timingSafeEqual(
        Buffer.from(hashDemo(credencial.contrasena, cuenta.sal, cuenta.versionScrypt ?? 1), 'hex'),
        Buffer.from(cuenta.hash, 'hex'),
      );
  });
}
