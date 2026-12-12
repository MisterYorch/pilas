import * as moduloJsQR from 'jsqr';

type Decodificador = (
  datos: Uint8ClampedArray, ancho: number, alto: number,
  opciones?: { inversionAttempts?: 'dontInvert' | 'onlyInvert' | 'attemptBoth' | 'invertFirst' },
) => { data: string } | null;
// jsQR publica un UMD de CommonJS con `exports.default`: según el empaquetador o el typecheck (Bundler o NodeNext),
// la función llega en `default` o en `default.default`.
const exportado = (moduloJsQR as unknown as { default: Decodificador | { default: Decodificador } }).default;
const jsQR: Decodificador = typeof exportado === 'function' ? exportado : exportado.default;

/** Lado mayor del fotograma que se analiza: basta para un QR de ~20 cm a 30–50 cm y deja a jsQR en ~30 ms. */
const LADO_MAXIMO = 720;
const INTERVALO_MS = 90;

export type FalloCamara = 'sin-contexto-seguro' | 'denegada' | 'sin-camara' | 'ocupada' | 'otro';

export const MENSAJES_CAMARA: Record<FalloCamara, string> = {
  'sin-contexto-seguro': 'La cámara necesita abrir Pilas con HTTPS o en localhost. Usa «Pegar texto» mientras tanto.',
  denegada: 'El navegador no dio permiso para la cámara. Permítelo en la barra de direcciones o usa «Pegar texto».',
  'sin-camara': 'Esta laptop no tiene cámara disponible. Usa «Pegar texto».',
  ocupada: 'Otra aplicación está usando la cámara. Ciérrala y vuelve a intentar.',
  otro: 'No se pudo abrir la cámara. Vuelve a intentar o usa «Pegar texto».',
};

export function decodificar(imagen: ImageData): string | null {
  return jsQR(imagen.data, imagen.width, imagen.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
}

function lienzo(ancho: number, alto: number) {
  const escala = Math.min(1, LADO_MAXIMO / Math.max(ancho, alto));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(ancho * escala));
  canvas.height = Math.max(1, Math.round(alto * escala));
  return { canvas, contexto: canvas.getContext('2d', { willReadFrequently: true })! };
}

/** Decodifica una imagen (data URL o URL local): el gancho de prueba recorre el mismo decodificador que la cámara. */
export async function decodificarImagen(origen: string): Promise<string | null> {
  const imagen = new Image();
  imagen.src = origen;
  await imagen.decode();
  const { canvas, contexto } = lienzo(imagen.naturalWidth, imagen.naturalHeight);
  contexto.drawImage(imagen, 0, 0, canvas.width, canvas.height);
  return decodificar(contexto.getImageData(0, 0, canvas.width, canvas.height));
}

export async function abrirCamara(video: HTMLVideoElement): Promise<MediaStream> {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('sin contexto'), { fallo: 'sin-contexto-seguro' });
  let flujo: MediaStream | undefined;
  try {
    flujo = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    video.srcObject = flujo;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    return flujo;
  } catch (error) {
    cerrarCamara(flujo, flujo && video.srcObject === flujo ? video : null);
    const nombre = (error as DOMException).name;
    const fallo: FalloCamara = nombre === 'NotAllowedError' || nombre === 'SecurityError' ? 'denegada'
      : nombre === 'NotFoundError' || nombre === 'OverconstrainedError' ? 'sin-camara'
        : nombre === 'NotReadableError' ? 'ocupada' : 'otro';
    throw Object.assign(new Error(nombre), { fallo });
  }
}

export function falloDe(error: unknown): FalloCamara {
  return (error as { fallo?: FalloCamara }).fallo ?? 'otro';
}

/** Analiza fotogramas del video cada ~90 ms y entrega cada texto leído. Devuelve la función para detener. */
export function leerFotogramas(video: HTMLVideoElement, alLeer: (texto: string) => void): () => void {
  let activo = true;
  let temporizador: number | undefined;
  let pintura: (ReturnType<typeof lienzo> & { origen: string }) | undefined;
  const ciclo = () => {
    if (!activo) return;
    if (video.readyState >= 2 && video.videoWidth > 0) {
      const origen = `${video.videoWidth}x${video.videoHeight}`;
      if (pintura?.origen !== origen) pintura = { ...lienzo(video.videoWidth, video.videoHeight), origen };
      const { canvas, contexto } = pintura;
      contexto.drawImage(video, 0, 0, canvas.width, canvas.height);
      const texto = decodificar(contexto.getImageData(0, 0, canvas.width, canvas.height));
      if (texto) alLeer(texto);
    }
    temporizador = window.setTimeout(ciclo, INTERVALO_MS);
  };
  ciclo();
  return () => {
    activo = false;
    window.clearTimeout(temporizador);
  };
}

export function cerrarCamara(flujo: MediaStream | undefined, video: HTMLVideoElement | null) {
  flujo?.getTracks().forEach((pista) => pista.stop());
  if (video) video.srcObject = null;
}
