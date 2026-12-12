import { EVIDENCIA_BYTES_MAXIMOS as BYTES_MAXIMOS, EVIDENCIA_LADO_MAXIMO as LADO_MAXIMO } from './dominio.js';

export interface FotoPreparada {
  bytes: Blob;
  sha256: string;
  ancho: number;
  alto: number;
}

export class FotoError extends Error {
  constructor(readonly codigo: 'ILEGIBLE' | 'PESADA' | 'SIN_HUELLA', mensaje: string) {
    super(mensaje);
    this.name = 'FotoError';
  }
}

export async function huellaSha256(datos: Blob | ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new FotoError('SIN_HUELLA', 'Este navegador no calcula la huella SHA-256 sin HTTPS. Abre la app por su dirección segura.');
  }
  const buffer = datos instanceof Blob ? await datos.arrayBuffer() : datos;
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function aJpeg(lienzo: HTMLCanvasElement, calidad: number): Promise<Blob> {
  return new Promise((resolver, rechazar) => {
    lienzo.toBlob((blob) => (blob ? resolver(blob) : rechazar(new FotoError('ILEGIBLE', 'No se pudo comprimir la foto.'))), 'image/jpeg', calidad);
  });
}

export async function prepararFoto(archivo: Blob): Promise<FotoPreparada> {
  let imagen: ImageBitmap;
  try {
    imagen = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
  } catch {
    throw new FotoError('ILEGIBLE', 'No se pudo leer la foto. Tómala otra vez.');
  }
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
  const ancho = Math.max(1, Math.round(imagen.width * escala));
  const alto = Math.max(1, Math.round(imagen.height * escala));
  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  lienzo.getContext('2d')?.drawImage(imagen, 0, 0, ancho, alto);
  imagen.close();

  let bytes = await aJpeg(lienzo, 0.82);
  for (const calidad of [0.7, 0.55, 0.4]) {
    if (bytes.size <= BYTES_MAXIMOS) break;
    bytes = await aJpeg(lienzo, calidad);
  }
  if (bytes.size > BYTES_MAXIMOS) throw new FotoError('PESADA', 'La foto sigue pesando más de 2 MiB. Tómala más cerca o con menos detalle.');
  return { bytes, sha256: await huellaSha256(bytes), ancho, alto };
}
