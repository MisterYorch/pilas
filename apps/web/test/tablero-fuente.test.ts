import 'fake-indexeddb/auto';
import { abrirBaseLocal } from '../src/datos/base-local.js';
import { guardarCaptura } from '../src/datos/outbox.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  aplicarAlcance, claveTablero, leerActividad, leerTablero, versionBaseComentario, type ContextoLectura,
} from '../src/pantallas/trabajos/fuente.js';
import type { Tablero, TrabajoTablero } from '../src/pantallas/trabajos/modelo.js';

/*
 * Fuente del tablero (TABLERO-UI-FIX, P1-2 y P1-3). Datos inventados: dos empresas ficticias, sin datos del Metro.
 */

function trabajo(id: string, empresa: string): TrabajoTablero {
  return {
    id, version: 3, referencia: `IOT-S-${id}`, titulo: `Trabajo ${id}`, descripcion: null, estado: 'planificada', prioridad: null,
    puntajeRiesgo: null, empresa, cuadrilla: null, sistema: null, zona: 'Estación A', zonaOrden: 0, via: null, fecha: '2026-12-10',
    inicio: null, fin: null, horaConsta: false, estimadoMin: null, venceA: null, etiquetas: [], conflictos: [],
    checklistPendiente: null, hallazgosAbiertos: 0, criticosAbiertos: 0, comentarios: 0, actualizadoEn: '2026-12-11T02:00:00.000Z',
    fuente: null, necesitaMiAccion: false,
  };
}

const tablero: Tablero = {
  desde: '2026-12-10', hasta: '2026-12-11', rol: 'mantenedor', generadoEn: '2026-12-11T03:00:00.000Z',
  trabajos: [trabajo('a1', 'Empresa Ficticia'), trabajo('b1', 'Empresa Otra'), trabajo('a2', ' empresa ficticia ')],
};

describe('P1-2 · base de los comentarios', () => {
  it('dos comentarios en cola sobre la versión operativa 3 llevan base 3 y 3 (el servidor rechaza una base futura)', () => {
    const primero = versionBaseComentario(3, []);
    const segundo = versionBaseComentario(3, [{ propuesta: { tipo: 'comentario-agregado' } }]);
    expect([primero, segundo]).toEqual([3, 3]);
  });

  it('solo los cambios operativos que esperan antes suben la base', () => {
    expect(versionBaseComentario(3, [
      { propuesta: { tipo: 'intervencion-iniciada' } }, { propuesta: { tipo: 'comentario-agregado' } },
    ])).toBe(4);
  });
});

describe('P1-3 · alcance de empresa del mantenedor', () => {
  it('el adaptador deja al mantenedor solo con su empresa, comparada como la clave del servidor', () => {
    const propio = aplicarAlcance(tablero, { rol: 'mantenedor', empresa: 'empresa ficticia' });
    expect(propio.trabajos.map(({ id }) => id)).toEqual(['a1', 'a2']);
  });

  it('sin empresa confirmada el mantenedor no ve ningún trabajo', () => {
    expect(aplicarAlcance(tablero, { rol: 'mantenedor', empresa: null }).trabajos).toEqual([]);
  });

  it('supervisor y operador ven todas las empresas', () => {
    expect(aplicarAlcance(tablero, { rol: 'supervisor', empresa: null }).trabajos).toHaveLength(3);
  });

  it('la clave de copia incluye servidor, actor, empresa, revisión, vigencia y rango', () => {
    const base: ContextoLectura = {
      rol: 'mantenedor', empresa: 'empresa ficticia', servidorId: 'laptop1', actorId: 'mantenedor',
      revisionPermisos: 'r1', dispositivoId: 'dispositivo', vigencia: 'sesion-1',
    };
    const claves = new Set([
      claveTablero(base, null, null),
      claveTablero({ ...base, empresa: 'empresa otra' }, null, null),
      claveTablero({ ...base, revisionPermisos: 'r2' }, null, null),
      claveTablero({ ...base, servidorId: 'laptop2' }, null, null),
      claveTablero({ ...base, actorId: 'mantenedor-2' }, null, null),
      claveTablero({ ...base, vigencia: 'sesion-2' }, null, null),
      claveTablero(base, '2026-12-10', '2026-12-11'),
      claveTablero({ ...base, rol: 'supervisor', empresa: null }, null, null),
    ]);
    expect(claves.size).toBe(8);
  });
});

describe('P1-3 · lectura con sesión', () => {
  afterEach(() => vi.unstubAllGlobals());

  const responder = (rutas: Record<string, () => Response | Promise<Response>>) => vi.fn(async (entrada: RequestInfo | URL) => {
    const url = String(entrada);
    const clave = Object.keys(rutas).find((prefijo) => url.startsWith(prefijo));
    if (!clave) return new Response(null, { status: 404 });
    return rutas[clave]!();
  });

  it('el mantenedor sin empresa en la sesión ve un estado explícito, no la noche de todas las empresas', async () => {
    vi.stubGlobal('fetch', responder({
      '/api/v2/sesion': () => Response.json({ servidorId: 's', revisionPermisos: 'r1', actor: { id: 'mantenedor', rol: 'mantenedor' } }),
      '/api/v2/tablero': () => new Response(null, { status: 404 }),
      '/api/noche': () => Response.json({ trabajos: [] }),
    }));
    const lectura = await leerTablero('mantenedor', new AbortController().signal);
    expect(lectura).toMatchObject({ estado: 'error' });
    expect(lectura.estado === 'error' && lectura.mensaje).toMatch(/solo los trabajos de tu empresa/);
  });

  it('un rechazo de sesión no se tapa con la copia del dispositivo', async () => {
    vi.stubGlobal('fetch', responder({
      '/api/v2/sesion': () => Response.json({ servidorId: 's', revisionPermisos: 'r9', actor: { id: 'supervisor', rol: 'supervisor' } }),
      '/api/v2/tablero': () => Response.json({ ...tablero, rol: 'supervisor' }),
    }));
    const primera = await leerTablero('supervisor', new AbortController().signal);
    expect(primera).toMatchObject({ estado: 'lista', origen: 'servidor', admiteComentarios: true });

    vi.stubGlobal('fetch', responder({ '/api/v2/sesion': () => new Response(null, { status: 401 }) }));
    expect(await leerTablero('supervisor', new AbortController().signal)).toMatchObject({ estado: 'error' });

    // Y tras el rechazo, sin red, la copia ya no existe.
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await leerTablero('supervisor', new AbortController().signal)).toMatchObject({ estado: 'error' });
  });

  it.each([401, 403, 409, 503])('un tablero vacío trata la respuesta %s de Línea según la sesión', async (status) => {
    vi.stubGlobal('fetch', responder({
      '/api/v2/sesion': () => Response.json({
        servidorId: 's-106', revisionPermisos: `r-${status}`, actor: { id: 'supervisor', rol: 'supervisor' },
      }),
      '/api/v2/tablero': () => Response.json({ ...tablero, rol: 'supervisor', trabajos: [] }),
      '/api/noche': () => new Response(null, { status }),
    }));
    const lectura = await leerTablero('supervisor', new AbortController().signal);
    expect(lectura).toMatchObject(status === 503
      ? { estado: 'lista', origen: 'servidor', tablero: { trabajos: [] } }
      : { estado: 'error', mensaje: expect.stringContaining('rechazó la sesión') });
  });

  it('sin red usa la copia de su alcance y conserva si el servidor aceptaba comentarios', async () => {
    vi.stubGlobal('fetch', responder({
      '/api/v2/sesion': () => Response.json({ servidorId: 's', revisionPermisos: 'r1', actor: { id: 'operador', rol: 'operador' } }),
      '/api/v2/tablero': () => Response.json({ ...tablero, rol: 'operador' }),
      '/api/v2/intervenciones/a1/actividad': () => Response.json({ id: 'a1', eventos: [{
        id: 'e1', tipo: 'comentario-agregado', momento: '2026-12-11T03:00:00.000Z', actor: { rol: 'operador', nombre: 'Operador', empresa: null },
        resumen: 'Agregó un comentario.', texto: 'Tren detenido.', adjuntos: [],
      }] }),
    }));
    await leerTablero('operador', new AbortController().signal);
    expect(await leerActividad('a1', 'operador', new AbortController().signal)).toMatchObject({ estado: 'lista', origen: 'servidor' });

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await leerTablero('operador', new AbortController().signal)).toMatchObject({ estado: 'lista', origen: 'dispositivo', admiteComentarios: true });
    const actividad = await leerActividad('a1', 'operador', new AbortController().signal);
    expect(actividad).toMatchObject({ estado: 'lista', origen: 'dispositivo' });
    expect(actividad.estado === 'lista' && actividad.eventos.map(({ texto }) => texto)).toEqual(['Tren detenido.']);
    // Sin copia de otro trabajo: error explícito, nunca «aún no hay eventos».
    expect(await leerActividad('b1', 'operador', new AbortController().signal)).toMatchObject({ estado: 'error' });
  });

  it('al abrir Trabajos sin rango recupera la última noche consultada del mismo alcance', async () => {
    const signal = new AbortController().signal;
    const rango = { desde: tablero.desde, hasta: tablero.hasta };
    vi.stubGlobal('fetch', responder({
      '/api/v2/sesion': () => Response.json({
        servidorId: 's-offline', revisionPermisos: 'r-offline', actor: { id: 'operador', rol: 'operador' },
      }),
      '/api/v2/tablero': () => Response.json({ ...tablero, rol: 'operador' }),
    }));
    expect(await leerTablero('operador', signal, rango)).toMatchObject({ estado: 'lista', origen: 'servidor' });

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Sin red'); }));
    expect(await leerTablero('operador', signal)).toMatchObject({
      estado: 'lista', origen: 'dispositivo', tablero: rango, guardadaEn: expect.any(String),
    });
    expect(await leerTablero('operador', signal, { desde: '2026-12-12', hasta: '2026-12-13' })).toMatchObject({ estado: 'error' });
    expect(await leerTablero('mantenedor', signal)).toMatchObject({ estado: 'error' });
  });
});

describe('TMP-101 · vigencia de las copias', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(['servidorId', 'revisionPermisos', 'empresa'] as const)('descarta el respaldo de un ámbito anterior si cambia %s', async (campo) => {
    const signal = new AbortController().signal;
    const sesion = { servidorId: 's-101', revisionPermisos: 'r-101', empresa: 'empresa ficticia' };
    let cambia = false;
    vi.stubGlobal('fetch', vi.fn(async (entrada: RequestInfo | URL) => {
      if (String(entrada) === '/api/v2/sesion') {
        const vigente = { ...sesion };
        if (cambia) vigente[campo] = 'nuevo';
        const { servidorId, revisionPermisos, empresa } = vigente;
        return Response.json({ servidorId, revisionPermisos, actor: { id: 'mantenedor', rol: 'mantenedor', empresa } });
      }
      if (cambia) return new Response(null, { status: 503 });
      return Response.json(tablero);
    }));
    expect(await leerTablero('mantenedor', signal)).toMatchObject({ estado: 'lista' });
    cambia = true;
    expect(await leerTablero('mantenedor', signal)).toMatchObject({ estado: 'error' });
    cambia = false;
    const soloSesion = vi.mocked(fetch).getMockImplementation()!;
    vi.stubGlobal('fetch', vi.fn(async (...args: Parameters<typeof fetch>) => {
      if (String(args[0]) === '/api/v2/sesion') return soloSesion(...args);
      throw new TypeError('Sin red tras validar la sesión');
    }));
    expect(await leerTablero('mantenedor', signal)).toMatchObject({ estado: 'error' });
  });
});


describe('TMP-101 · solo pendientes del ámbito con lectura autorizada', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([401, 403, 409])('borra respaldo y deja fuera los pendientes tras un %s de actividad', async (status) => {
    const signal = new AbortController().signal;
    let rechazo = false;
    let sinRed = false;
    const servidorId = `servidor-pendientes-${status}`;
    const id = 'a1';
    vi.stubGlobal('fetch', vi.fn(async (entrada: RequestInfo | URL) => {
      if (sinRed) throw new TypeError('Sin red');
      if (String(entrada) === '/api/v2/sesion') {
        return Response.json({ servidorId, revisionPermisos: 'r1', actor: { id: 'mantenedor', rol: 'mantenedor', empresa: 'empresa ficticia' } });
      }
      if (String(entrada).startsWith('/api/v2/tablero')) return Response.json(tablero);
      if (rechazo) return new Response(null, { status });
      return Response.json({ id, eventos: [] });
    }));
    const lista = await leerTablero('mantenedor', signal);
    if (lista.estado !== 'lista') throw new Error('No se validó el tablero de prueba');
    const { alcance } = lista;
    const guardar = (contexto: ContextoLectura, texto: string) => guardarCaptura(contexto, {
      id: crypto.randomUUID(), dispositivoId: alcance.dispositivoId, intervencionId: id, versionBase: 3,
      capturadoEnDispositivo: new Date().toISOString(), tipo: 'comentario-agregado',
      datos: { intervencionId: id, texto },
    }, []);
    await Promise.all([
      guardar(alcance, 'De esta sesión'),
      guardar({ ...alcance, servidorId: 'otro-servidor' }, 'De otra laptop'),
      guardar({ ...alcance, actorId: 'otro-mantenedor' }, 'De otro actor'),
      guardar({ ...alcance, empresa: 'otra empresa' }, 'De otra empresa'),
      guardar({ ...alcance, revisionPermisos: 'r2' }, 'De otra revisión'),
    ]);
    expect(await leerActividad(id, 'mantenedor', signal)).toMatchObject({ estado: 'lista', eventos: [{ texto: 'De esta sesión' }] });

    rechazo = true;
    expect(await leerActividad(id, 'mantenedor', signal)).toMatchObject({ estado: 'error' });
    sinRed = true;
    expect(await leerTablero('mantenedor', signal)).toMatchObject({ estado: 'error' });
    expect(await leerActividad(id, 'mantenedor', signal)).toMatchObject({ estado: 'error' });
    expect(await (await abrirBaseLocal()).get('offline', claveTablero(alcance, null, null))).toBeUndefined();

    sinRed = false;
    rechazo = false;
    expect(await leerActividad(id, 'mantenedor', signal)).toMatchObject({ estado: 'lista', eventos: [] });
  });
});

it('una lectura que termina después de cambiar la revisión no repone la copia anterior', async () => {
  const signal = new AbortController().signal;
  let revisionPermisos = 'r1';
  let avisoInicio!: () => void;
  let completarAnterior!: (respuesta: Response) => void;
  const inicioAnterior = new Promise<void>((resolver) => { avisoInicio = resolver; });
  const respuestaAnterior = new Promise<Response>((resolver) => { completarAnterior = resolver; });
  vi.stubGlobal('fetch', vi.fn(async (entrada: RequestInfo | URL) => {
    if (String(entrada) === '/api/v2/sesion') return Response.json({
      servidorId: 'servidor-concurrente', revisionPermisos,
      actor: { id: 'mantenedor', rol: 'mantenedor', empresa: 'empresa ficticia' },
    });
    if (revisionPermisos === 'r1') {
      avisoInicio();
      return respuestaAnterior;
    }
    return Response.json({ ...tablero, trabajos: [] });
  }));
  try {
    const anterior = leerTablero('mantenedor', signal);
    await inicioAnterior;
    revisionPermisos = 'r2';
    expect(await leerTablero('mantenedor', signal)).toMatchObject({ estado: 'lista', tablero: { trabajos: [] } });
    completarAnterior(Response.json(tablero));
    expect(await anterior).toMatchObject({ estado: 'error' });

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Sin red'); }));
    expect(await leerTablero('mantenedor', signal)).toMatchObject({ estado: 'lista', origen: 'dispositivo', tablero: { trabajos: [] } });
  } finally {
    vi.unstubAllGlobals();
  }
});
