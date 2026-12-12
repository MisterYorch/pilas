import { z } from 'zod';

const P256 = { namedCurve: 'P-256' };
const utf8 = new TextEncoder();

// La última cifra conserva a cero los bits de relleno de base64url.
export const FirmaRelevoSchema = z.string().regex(/^[A-Za-z0-9_-]{85}[AQgw]$/);
export const ClavePublicaRelevoSchema = z.string().regex(/^[A-Za-z0-9_-]{86}[AEIMQUYcgkosw048]$/);
export const DestinoRelevoSchema = z.strictObject({ actorId: z.string().min(1).max(128), dispositivoId: z.uuidv4() });

export const SobreCifradoSchema = z.strictObject({
  v: z.literal(2),
  efimera: ClavePublicaRelevoSchema,
  nonce: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
  cifrado: z.string().min(22).max(48 * 1024 * 4 / 3).regex(/^[A-Za-z0-9_-]+$/),
});
export type SobreCifrado = z.infer<typeof SobreCifradoSchema>;

export function aBase64Url(bytes: Uint8Array): string {
  let binario = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function deBase64Url(texto: string): Uint8Array {
  const binario = atob(texto.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binario, (letra) => letra.charCodeAt(0));
}

export function generarFirmaRelevo() {
  return crypto.subtle.generateKey({ name: 'ECDSA', ...P256 }, false, ['sign', 'verify']);
}

export function generarCifradoRelevo() {
  return crypto.subtle.generateKey({ name: 'ECDH', ...P256 }, false, ['deriveBits']);
}

export async function publicarClave(clave: CryptoKey) {
  return aBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', clave)));
}

export async function importarClaveCifrado(clave: string) {
  return crypto.subtle.importKey('raw', deBase64Url(clave), { name: 'ECDH', ...P256 }, false, []);
}

// Dominios distintos: una firma de inscripción no autoriza un lote ni acredita su recepción.
type UsoFirma = 'inscripcion' | 'emision' | 'confirmacion';
const firmable = (uso: UsoFirma, mensaje: string) => utf8.encode(`Pilas/relevo/v2/${uso}:\n${mensaje}`);
const ECDSA = { name: 'ECDSA', hash: 'SHA-256' };

export async function firmar(uso: UsoFirma, mensaje: string, privada: CryptoKey) {
  return aBase64Url(new Uint8Array(await crypto.subtle.sign(ECDSA, privada, firmable(uso, mensaje))));
}

export async function verificarFirma(uso: UsoFirma, mensaje: string, firma: string, publica: string) {
  if (!FirmaRelevoSchema.safeParse(firma).success || !ClavePublicaRelevoSchema.safeParse(publica).success) return false;
  try {
    const clave = await crypto.subtle.importKey('raw', deBase64Url(publica), { name: 'ECDSA', ...P256 }, false, ['verify']);
    return await crypto.subtle.verify(ECDSA, clave, deBase64Url(firma), firmable(uso, mensaje));
  } catch {
    return false;
  }
}

export function mensajeInscripcion(servidorId: string, actorId: string, dispositivoId: string, firmaPublica: string, cifradoPublico: string) {
  return JSON.stringify([servidorId, actorId, dispositivoId, firmaPublica, cifradoPublico]);
}

async function derivarClave(privada: CryptoKey, publica: CryptoKey, nonce: Uint8Array) {
  const material = await crypto.subtle.deriveBits({ name: 'ECDH', public: publica }, privada, 256);
  const secreto = await crypto.subtle.importKey('raw', material, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: nonce, info: utf8.encode('Pilas/relevo/v2/cifrado') },
    secreto, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

export async function cifrarSobre(sobre: object, destino: string): Promise<SobreCifrado> {
  const efimera = await generarCifradoRelevo();
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const clave = await derivarClave(efimera.privateKey, await importarClaveCifrado(destino), nonce);
  const cifrado = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, clave, utf8.encode(JSON.stringify(sobre)));
  return { v: 2, efimera: await publicarClave(efimera.publicKey), nonce: aBase64Url(nonce), cifrado: aBase64Url(new Uint8Array(cifrado)) };
}

export async function descifrarSobre(valor: unknown, privada: CryptoKey): Promise<unknown> {
  const { efimera, nonce: nonceTexto, cifrado } = SobreCifradoSchema.parse(valor);
  const nonce = deBase64Url(nonceTexto);
  const clave = await derivarClave(privada, await importarClaveCifrado(efimera), nonce);
  const abierto = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, clave, deBase64Url(cifrado));
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(abierto));
}
