import { createHmac, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { isIP } from 'node:net';
import { promisify } from 'node:util';
import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { EntornoApi } from '../entorno.js';
import { actoresDemo, normalizarContrasena, opcionesScryptDemo } from './cuentas-demo.js';
import { resolverSesion } from './registro-v2.js';

/** Una sesión dura un turno. En línea se renueva al consultar /v2/sesion con menos de la mitad restante. */
export const VIGENCIA_MS = 12 * 60 * 60_000;
const MAX_SESSIONES = 1024;
const MAX_VERIFICACIONES = 4;
const MAX_EN_ESPERA = 64;
const MAX_PENDIENTES_POR_IP = 8;
const PARES_LOCALES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const COOKIE = 'pilas_sesion';
const Usuario = z.string().regex(/^[a-z0-9._-]{1,64}$/);
const Entrada = z.strictObject({ usuario: Usuario, contrasena: z.string().min(1).max(256) });
const Cuentas = z.array(z.strictObject({
  usuario: Usuario,
  actorId: z.enum(actoresDemo),
  sal: z.string().regex(/^[a-f0-9]{32}$/),
  hash: z.string().regex(/^[a-f0-9]{128}$/),
  versionScrypt: z.union([z.literal(1), z.literal(2)]).default(1),
})).min(1).max(64);

type Configuracion = { cuentas: z.infer<typeof Cuentas>; clave: Buffer };
type Cuenta = z.infer<typeof Cuentas>[number];
type Sesion = { cuenta: Cuenta; vence: number };
type C = Context<EntornoApi>;

const derivar = promisify((contrasena: string, sal: string, bytes: number,
  opciones: ScryptOptions, terminar: (error: Error | null, hash: Buffer) => void) => {
  scrypt(contrasena, sal, bytes, opciones, terminar);
});

export function leerConfiguracionSesion(env: NodeJS.ProcessEnv): Configuracion | undefined {
  const { PILAS_SESION_CUENTAS: cuentasJson, PILAS_SESION_CLAVE: clave } = env;
  if (cuentasJson === undefined && clave === undefined) return undefined;
  try {
    const cuentas = Cuentas.parse(JSON.parse(cuentasJson ?? ''));
    if (!clave || !/^[a-f0-9]{64}$/.test(clave)
      || new Set(cuentas.map(({ usuario }) => usuario)).size !== cuentas.length
      || new Set(cuentas.map(({ actorId }) => actorId)).size !== cuentas.length) throw new Error();
    return { cuentas, clave: Buffer.from(clave, 'hex') };
  } catch {
    throw new Error('Configura cuentas de demo únicas y una clave de sesión de 32 bytes.');
  }
}

export function crearSesiones({ cuentas, clave }: Configuracion) {
  const porUsuario = new Map(cuentas.map((cuenta) => [cuenta.usuario, cuenta]));
  const activas = new Map<string, Sesion>();
  const salDesconocida = randomBytes(16).toString('hex');
  const hashDesconocido = randomBytes(64);
  const versionDesconocida = cuentas[0]!.versionScrypt;
  const firmar = (id: string) => createHmac('sha256', clave).update(id).digest();
  const enEspera: Array<() => void> = [];
  const pendientesPorIp = new Map<string, number>();
  let verificaciones = 0;

  // Las verificaciones scrypt esperan turno en una cola corta en lugar de rechazar a quien llega a la vez.
  async function tomarTurno(ip: string) {
    const pendientes = pendientesPorIp.get(ip) ?? 0;
    if (pendientes >= MAX_PENDIENTES_POR_IP || enEspera.length >= MAX_EN_ESPERA) return false;
    pendientesPorIp.set(ip, pendientes + 1);
    if (verificaciones < MAX_VERIFICACIONES) {
      verificaciones++;
      return true;
    }
    await new Promise<void>((avisar) => enEspera.push(avisar));
    return true;
  }

  function soltarTurno(ip: string) {
    const pendientes = pendientesPorIp.get(ip)!;
    if (pendientes === 1) pendientesPorIp.delete(ip);
    else pendientesPorIp.set(ip, pendientes - 1);
    const siguiente = enEspera.shift();
    if (siguiente) siguiente();
    else verificaciones--;
  }

  function idFirmado(token: string | undefined): string | undefined {
    if (!token || !/^[a-f0-9]{48}\.[a-f0-9]{64}$/.test(token)) return;
    const [id, firma] = token.split('.') as [string, string];
    if (timingSafeEqual(firmar(id), Buffer.from(firma, 'hex'))) return id;
  }

  function obtener(token: string | undefined) {
    const id = idFirmado(token);
    const sesion = id && activas.get(id);
    return sesion && sesion.vence > Date.now() ? sesion : undefined;
  }

  function revocar(token: string | undefined) {
    const id = idFirmado(token);
    if (id) activas.delete(id);
  }

  return {
    obtener,
    revocar,
    renovar(token: string | undefined) {
      const sesion = obtener(token);
      if (sesion && sesion.vence - Date.now() < VIGENCIA_MS / 2) {
        sesion.vence = Date.now() + VIGENCIA_MS;
        return sesion;
      }
    },
    async comprobar(usuario: string, contrasena: string, ip: string) {
      if (!await tomarTurno(ip)) return { ocupada: true } as const;
      try {
        const cuenta = porUsuario.get(usuario);
        const hash = cuenta ? Buffer.from(cuenta.hash, 'hex') : hashDesconocido;
        const opciones = opcionesScryptDemo[cuenta?.versionScrypt ?? versionDesconocida];
        const calculado = await derivar(normalizarContrasena(contrasena), cuenta?.sal ?? salDesconocida, hash.length, opciones);
        return { cuenta: timingSafeEqual(hash, calculado) ? cuenta : undefined };
      } finally {
        soltarTurno(ip);
      }
    },
    emitir(cuenta: Cuenta) {
      const ahora = Date.now();
      for (const [id, sesion] of activas) if (sesion.vence <= ahora) activas.delete(id);
      if (activas.size >= MAX_SESSIONES) return;
      const id = randomBytes(24).toString('hex');
      const sesion = { cuenta, vence: ahora + VIGENCIA_MS };
      activas.set(id, sesion);
      return { token: `${id}.${firmar(id).toString('hex')}`, sesion };
    },
  };
}

function errorSesion(c: C, estado: 400 | 401 | 403 | 409 | 413 | 415 | 429 | 503, codigo: string, mensaje: string) {
  return c.json({ error: { codigo, mensaje } }, estado);
}

function mismoOrigen(c: C) {
  const sitio = c.req.header('Sec-Fetch-Site');
  const origen = c.req.header('Origin');
  const host = c.req.header('Host') ?? new URL(c.req.url).host;
  return (!sitio || sitio === 'same-origin' || sitio === 'none')
    && (origen === undefined || origen === `https://${host}` || origen === `http://${host}`);
}

function opcionesCookie(c: C, maxAge: number) {
  const seguro = new URL(c.req.url).protocol === 'https:'
    || c.req.header('Origin')?.startsWith('https://')
    || c.req.header('X-Forwarded-Proto') === 'https'
    || process.env.PILAS_SESION_HTTPS === '1';
  return { path: '/', httpOnly: true, sameSite: 'Strict' as const, secure: Boolean(seguro), maxAge };
}

export function sesionHttp(c: C) {
  return c.get('sesiones')?.obtener(getCookie(c, COOKIE));
}

/** Devuelve la sesión vigente y, si le queda menos de medio turno, la extiende y reemite la cookie. */
export function renovarSesionHttp(c: C) {
  const token = getCookie(c, COOKIE);
  const renovada = c.get('sesiones')?.renovar(token);
  if (renovada && token) setCookie(c, COOKIE, token, opcionesCookie(c, VIGENCIA_MS / 1000));
  return renovada ?? sesionHttp(c);
}

/**
 * IP de quien intenta entrar. La API escucha solo en 127.0.0.1: si el par es local, la petición
 * llega por la vista previa o el túnel, y la IP real viaja en CF-Connecting-IP o en la última
 * entrada de X-Forwarded-For. Si el par no es local, esas cabeceras se ignoran.
 */
export function ipCliente(c: C) {
  let par: string | undefined;
  try {
    par = getConnInfo(c).remote.address;
  } catch {
    // app.request() de las pruebas no tiene socket; se trata como un proxy local.
  }
  if (par === undefined || PARES_LOCALES.has(par)) {
    const reenviada = c.req.header('CF-Connecting-IP')?.trim()
      || c.req.header('X-Forwarded-For')?.split(',').at(-1)?.trim();
    if (reenviada && isIP(reenviada)) return reenviada;
  }
  return par ?? 'local';
}

export async function identificarActor(c: C, next: () => Promise<void>) {
  const sesiones = c.get('sesiones');
  if (!sesiones || c.req.path === '/salud') return next();

  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && !mismoOrigen(c)) {
    return errorSesion(c, 403, 'ACCION_NO_PERMITIDA', 'Abre Pilas en su dirección habitual y vuelve a intentarlo.');
  }
  if (c.req.method === 'POST' && ['/v2/sesion/entrar', '/v2/sesion/salir'].includes(c.req.path)) return next();

  const sesion = sesionHttp(c);
  if (!sesion) return errorSesion(c, 401, 'SESION_REQUERIDA', 'Inicia sesión para continuar.');
  if (c.req.path === '/eventos' && sesion.cuenta.actorId !== 'supervisor') {
    return errorSesion(c, 403, 'ACCION_NO_PERMITIDA', 'El historial legado está reservado para supervisión.');
  }
  const headers = new Headers(c.req.raw.headers);
  const declarado = headers.get('X-Actor-Id');
  // La cola presenta su actor como parte del alcance de la captura, nunca como credencial.
  if (c.req.path !== '/v2/sesion' && declarado !== null && declarado !== sesion.cuenta.actorId) {
    return errorSesion(c, 409, 'CONTEXTO_CAMBIO', 'La cuenta cambió. Vuelve a abrir la sesión correspondiente a la captura.');
  }
  headers.set('X-Actor-Id', sesion.cuenta.actorId);
  c.req.raw = new Request(c.req.raw, { headers });
  return next();
}

export function respuestaSesion(c: C, actual = sesionHttp(c)) {
  const headers = c.req.raw.headers;
  const cabeceras = actual ? new Headers(headers) : headers;
  if (actual) cabeceras.set('X-Actor-Id', actual.cuenta.actorId);
  const sesion = resolverSesion(c.get('db'), cabeceras, false);
  const { nocheDemo, empresaMantenedor } = c.get('demo');
  const empresa = sesion.actor.id === 'mantenedor' && sesion.actor.empresa === empresaMantenedor.clave
    ? empresaMantenedor.nombre : sesion.actor.empresa;
  return {
    ...sesion,
    nocheDemo,
    empresaMantenedor: empresaMantenedor.configurada && sesion.actor.id === 'mantenedor' ? empresa : undefined,
    ...(actual && {
      modo: 'demo' as const,
      actores: [sesion.actor],
      cuenta: { usuario: actual.cuenta.usuario, vence: actual.vence, empresa, demo: true },
    }),
  };
}

export const sesion = new Hono<EntornoApi>()
  .post('/v2/sesion/entrar', bodyLimit({
    maxSize: 4096,
    onError: (c) => errorSesion(c, 413, 'LIMITE_EXCEDIDO', 'Revisa el tamaño de los datos de acceso.'),
  }), async (c) => {
    const sesiones = c.get('sesiones');
    if (!sesiones) return errorSesion(c, 503, 'SIN_CUENTAS', 'Las cuentas aún no están configuradas.');
    if (c.req.header('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
      return errorSesion(c, 415, 'FORMATO_NO_ADMITIDO', 'Vuelve a abrir Pilas e intenta entrar.');
    }
    const entrada = Entrada.safeParse(await c.req.json().catch(() => undefined));
    if (!entrada.success) return errorSesion(c, 400, 'SOLICITUD_INVALIDA', 'Revisa el usuario y la contraseña.');
    const { usuario, contrasena } = entrada.data;
    const limite = c.get('limitesEscritura').sesion;
    const ip = ipCliente(c);
    const par = `${ip}|${usuario}`;
    const espera = limite.bloqueo(par);
    if (espera) {
      c.header('Retry-After', String(espera));
      return errorSesion(c, 429, 'TASA_EXCEDIDA',
        `Se alcanzó el límite de intentos fallidos de esta cuenta. Reintenta en ${espera} s.`);
    }
    const { cuenta, ocupada } = await sesiones.comprobar(usuario, contrasena, ip);
    if (ocupada) {
      c.header('Retry-After', '2');
      return errorSesion(c, 429, 'TASA_EXCEDIDA', 'Hay varios intentos en curso. Reintenta en 2 s.');
    }
    if (!cuenta) {
      limite.fallo(par);
      return errorSesion(c, 401, 'CREDENCIALES_INVALIDAS', 'Revisa el usuario y la contraseña.');
    }
    limite.acierto(par);
    sesiones.revocar(getCookie(c, COOKIE));
    const nueva = sesiones.emitir(cuenta);
    if (!nueva) return errorSesion(c, 503, 'SESIONES_OCUPADAS', 'El servidor alcanzó el límite de sesiones. Reintenta más tarde.');
    setCookie(c, COOKIE, nueva.token, opcionesCookie(c, VIGENCIA_MS / 1000));
    return c.json(respuestaSesion(c, nueva.sesion));
  })
  .post('/v2/sesion/salir', (c) => {
    c.get('sesiones')?.revocar(getCookie(c, COOKIE));
    setCookie(c, COOKIE, '', opcionesCookie(c, 0));
    return c.body(null, 204);
  });
