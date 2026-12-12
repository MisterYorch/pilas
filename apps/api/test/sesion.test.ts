import { randomBytes, scryptSync } from 'node:crypto';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { opcionesScryptDemo, versionScryptDemo } from '../src/rutas/cuentas-demo.js';

const usuario = 'demo-mantenedor';
const password = randomBytes(20).toString('base64url');
const sal = randomBytes(16).toString('hex');
let db: Database.Database;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  vi.stubEnv('PILAS_SESION_CLAVE', randomBytes(32).toString('hex'));
  vi.stubEnv('PILAS_SESION_CUENTAS', JSON.stringify([{
    usuario, actorId: 'mantenedor', sal, hash: scryptSync(password, sal, 64).toString('hex'),
  }]));
  vi.stubEnv('PILAS_EMPRESA_MANTENEDOR', 'Empresa Nube');
  db = new Database(':memory:');
  app = createApp(db);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  db.close();
});

function entrar(contrasena = password, nombre = usuario, origen = 'https://pilas.test', ip?: string) {
  return app.request('https://pilas.test/v2/sesion/entrar', {
    method: 'POST',
    headers: { Origin: origen, 'Content-Type': 'application/json', ...(ip && { 'CF-Connecting-IP': ip }) },
    body: JSON.stringify({ usuario: nombre, contrasena }),
  });
}

function sesion(cookie = '') {
  return app.request('/v2/sesion', { headers: { Cookie: cookie, 'X-Actor-Id': 'supervisor' } });
}

test('abre la cuenta con cookie privada y obtiene actor y empresa del padrón', async () => {
  expect((await sesion()).status).toBe(401);
  const respuesta = await entrar();
  expect(respuesta.status).toBe(200);
  const cookie = respuesta.headers.get('Set-Cookie')!;
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/SameSite=Strict/i);
  expect(cookie).toMatch(/Secure/i);
  const contexto = await sesion(cookie.split(';')[0]);
  expect(contexto.status).toBe(200);
  const datos = await contexto.json();
  expect(datos).toMatchObject({
    actor: { id: 'mantenedor', rol: 'mantenedor', empresa: 'empresa nube' },
    cuenta: { usuario, empresa: 'Empresa Nube', demo: true },
  });
  expect(datos.actores).toEqual([datos.actor]);
  expect((await app.request('/v2/indicadores', {
    headers: { Cookie: cookie, 'X-Actor-Id': 'supervisor' },
  })).status).toBe(409);
  expect((await app.request('/v2/indicadores', {
    headers: { Cookie: cookie, 'X-Servidor-Id': datos.servidorId, 'X-Revision-Permisos': datos.revisionPermisos },
  })).status).toBe(403);
});

test('responde igual a credenciales incorrectas y limita solo los fallos por IP y usuario', async () => {
  vi.stubEnv('API_TASA_SESION_ACTOR', '2');
  // En r2 cinco fallos de la instalación bloqueaban también a un par nuevo.
  vi.stubEnv('API_TASA_SESION_INSTALACION', '5');
  app = createApp(db);
  const mala = await entrar('incorrecta', usuario, undefined, '203.0.113.1');
  const desconocida = await entrar('incorrecta', 'otra-cuenta', undefined, '203.0.113.1');
  expect([mala.status, desconocida.status]).toEqual([401, 401]);
  expect(await mala.json()).toEqual(await desconocida.json());
  expect((await entrar('incorrecta', usuario, undefined, '203.0.113.1')).status).toBe(401);
  const limitada = await entrar(password, usuario, undefined, '203.0.113.1');
  expect(limitada.status).toBe(429);
  expect(Number(limitada.headers.get('Retry-After'))).toBeGreaterThan(0);
  // Otra IP con la misma cuenta no hereda el bloqueo, y los aciertos no gastan cupo.
  for (let vez = 0; vez < 5; vez++) expect((await entrar(password, usuario, undefined, '203.0.113.2')).status).toBe(200);
  expect((await entrar('incorrecta', 'tercera-cuenta', undefined, '203.0.113.3')).status).toBe(401);
  expect((await entrar('incorrecta', 'cuarta-cuenta', undefined, '203.0.113.4')).status).toBe(401);
  expect((await entrar(password, usuario, undefined, '203.0.113.5')).status).toBe(200);
  expect((await entrar(password, usuario, undefined, '203.0.113.1')).status).toBe(429);
});

test('ocho personas entran como supervisor en el mismo minuto sin bloquearse', async () => {
  const clave = 'gato luna pan tren';
  const salSupervisor = randomBytes(16).toString('hex');
  vi.stubEnv('PILAS_SESION_CUENTAS', JSON.stringify([{
    usuario: 'supervisor', actorId: 'supervisor', sal: salSupervisor, versionScrypt: versionScryptDemo,
    hash: scryptSync(clave, salSupervisor, 64, opcionesScryptDemo[versionScryptDemo]).toString('hex'),
  }]));
  app = createApp(db);
  // Por el túnel todas llegan del mismo proxy local; dos se equivocan una vez antes de acertar.
  const ips = Array.from({ length: 8 }, (_, i) => `198.51.100.${i + 1}`);
  expect((await entrar('gato luna pan', 'supervisor', undefined, ips[0])).status).toBe(401);
  expect((await entrar('gato luna pam tren', 'supervisor', undefined, ips[1])).status).toBe(401);
  const respuestas = await Promise.all(ips.map((ip, i) => entrar(i % 2 ? '  gato  luna pan tren ' : clave, 'supervisor', undefined, ip)));
  expect(respuestas.map(({ status }) => status)).toEqual(Array(8).fill(200));
  // Ocho más desde la misma IP del hotspot tampoco se bloquean.
  const mismaIp = await Promise.all(ips.map(() => entrar(clave, 'supervisor', undefined, '198.51.100.99')));
  expect(mismaIp.map(({ status }) => status)).toEqual(Array(8).fill(200));

  // Una IP con la cuota de trabajo en vuelo llena deja sitio para otro origen.
  const pico = [...ips, 'adicional'].map((_, i) => entrar('incorrecta', `cuenta-${i}`, undefined, '198.51.100.99'));
  const [fallos, otraIp] = await Promise.all([Promise.all(pico), entrar(clave, 'supervisor', undefined, ips[0])]);
  expect(fallos.map(({ status }) => status).sort()).toEqual([...Array(8).fill(401), 429]);
  expect(otraIp.status).toBe(200);
});

test('la sesión dura un turno de 12 h y se renueva en línea con menos de medio turno', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const inicio = Date.now();
  const cookie = (await entrar()).headers.get('Set-Cookie')!;
  expect(cookie).toMatch(/Max-Age=43200/);
  const token = cookie.split(';')[0]!;
  vi.setSystemTime(inicio + 5 * 60 * 60_000);
  const sinRenovar = await sesion(token);
  expect(sinRenovar.status).toBe(200);
  expect(sinRenovar.headers.get('Set-Cookie')).toBeNull();
  expect((await sinRenovar.json()).cuenta.vence).toBe(inicio + 12 * 60 * 60_000);
  vi.setSystemTime(inicio + 7 * 60 * 60_000);
  const renovada = await sesion(token);
  expect(renovada.headers.get('Set-Cookie')).toMatch(/Max-Age=43200/);
  expect((await renovada.json()).cuenta.vence).toBe(inicio + 19 * 60 * 60_000);
  vi.setSystemTime(inicio + 18 * 60 * 60_000);
  expect((await sesion(token)).status).toBe(200);
  vi.setSystemTime(inicio + 32 * 60 * 60_000);
  expect((await sesion(token)).status).toBe(401);
});

test('rechaza alteración, caducidad y reutilización después de cerrar sesión', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const cookie = (await entrar()).headers.get('Set-Cookie')!.split(';')[0]!;
  const alterada = cookie.replace(/[a-f0-9]$/, (letra) => letra === 'a' ? 'b' : 'a');
  expect((await sesion(alterada)).status).toBe(401);
  vi.setSystemTime(Date.now() + 13 * 60 * 60 * 1000);
  expect((await sesion(cookie)).status).toBe(401);
  const vigente = (await entrar()).headers.get('Set-Cookie')!.split(';')[0]!;
  const salida = await app.request('/v2/sesion/salir', { method: 'POST', headers: { Cookie: vigente } });
  expect(salida.status).toBe(204);
  expect(salida.headers.get('Set-Cookie')).toMatch(/Max-Age=0/i);
  expect((await sesion(vigente)).status).toBe(401);
});

test('rechaza el inicio desde otro origen y protege las lecturas sin cookie', async () => {
  expect((await entrar(password, usuario, 'https://otro.test')).status).toBe(403);
  expect((await app.request('/riesgo?noche=2026-12-10', {
    headers: { 'X-Actor-Id': 'supervisor' },
  })).status).toBe(401);
});

test('el flujo comprueba que el alcance de la consulta pertenece a la cuenta', async () => {
  const respuesta = await entrar();
  const cookie = respuesta.headers.get('Set-Cookie')!.split(';')[0]!;
  const { servidorId, revisionPermisos } = await respuesta.json();
  const alcance = new URLSearchParams({ actorId: 'supervisor', servidorId, revisionPermisos });
  expect((await app.request('/v2/flujo?' + alcance, { method: 'HEAD', headers: { Cookie: cookie } })).status).toBe(409);
  alcance.set('actorId', 'mantenedor');
  expect((await app.request('/v2/flujo?' + alcance, { method: 'HEAD', headers: { Cookie: cookie } })).status).toBe(200);
});
