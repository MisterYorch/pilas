import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RespuestaBusquedaSchema } from '../../../packages/dominio/src/busqueda/index.js';
import { EventoPropuestoV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { registrar, resolverSesion } from '../src/rutas/registro-v2.js';
import type { EntornoApi } from '../src/entorno.js';
import { migrar } from '../src/migraciones/index.js';
import { crearRutasBusqueda } from '../src/rutas/busqueda.js';
import { leerCorpusBusqueda } from '../src/rutas/busqueda/documentos.js';
import { ColaModeloLlena } from '../src/rutas/busqueda/modelo.js';

let db: Database.Database;
const app = new Hono<EntornoApi>()
  .use('*', (c, next) => { c.set('db', db); return next(); })
  .route('/', crearRutasBusqueda());
const supervisor = { headers: { 'X-Actor-Id': 'supervisor' } };
const mantenedor = { headers: { 'X-Actor-Id': 'mantenedor' } };
const empresa = 'Empresa Ficticia';
const zona = { codigo: 'LAB-81', nombre: 'Patio de ensayos', tipo: 'estacion', ordenLineal: 1 };
const planPropio = '18fecbaf-f104-4e94-8abe-7fa6d79e0001';
const planAjeno = '18fecbaf-f104-4e94-8abe-7fa6d79e0002';

beforeEach(() => {
  db = new Database(':memory:');
  migrar(db);
  db.exec('CREATE TABLE IF NOT EXISTS catalogos_v2 (version INTEGER, contenido TEXT)');
  const catalogo = {
    zonas: [zona],
    actividades: [{ codigo: 'SIM-19', empresa, sistema: 'Hidráulica', descripcion: 'Ensayo del motor sumergible' }],
    checklist: [{ codigoActividad: 'sim-19', orden: 1, item: 'Comprobar presión del motor', tipoRespuesta: 'si_no', critico: false }],
  };
  db.prepare('INSERT INTO catalogos_v2 (version, contenido) VALUES (1, ?)').run(JSON.stringify(catalogo));
  const sesion = resolverSesion(db, new Headers(supervisor.headers), false);
  for (const fila of [
    { id: planPropio, empresa, numeroIot: 'FIC-81', descripcion: 'Ensayo de motor sumergible', codigoActividad: 'SIM-19' },
    { id: planAjeno, empresa: 'Otra empresa', numeroIot: 'FIC-82', descripcion: 'Motor ajeno' },
  ]) {
    const { id, ...plan } = fila;
    registrar(db, sesion, EventoPropuestoV2Schema.parse({
      id: randomUUID(), dispositivoId: randomUUID(), intervencionId: id,
      versionBase: 0, tipo: 'intervencion-planificada', capturadoEnDispositivo: '2026-12-09T21:30:00-05:00',
      datos: { plan: { ...plan, zona: zona.codigo, tipo: 'inspeccion', inicio: { fecha: '2026-12-09', hora: '22:00' } } },
    }));
  }
  db.prepare('INSERT INTO antecedentes_busqueda (tipo, id, titulo, empresa_clave) VALUES (?, ?, ?, ?)').run(
    'falla', 'f-01', 'Motor sumergible que no arranca', 'empresa ficticia',
  );
  db.prepare('INSERT INTO antecedentes_busqueda (tipo, id, titulo) VALUES (?, ?, ?)').run(
    'incidente', 'i-01', 'Motor sumergible sin alimentación',
  );
});
afterEach(() => db.close());

describe('API de búsqueda', () => {
  it('encuentra las cinco fuentes, devuelve el esquema y evita caché HTTP', async () => {
    const respuesta = await app.request('/busqueda?q=motor', supervisor);
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get('Cache-Control')).toBe('no-store');
    const datos = RespuestaBusquedaSchema.parse(await respuesta.json());
    expect(datos.modo).toBe('lexico');
    expect(new Set(datos.resultados.map(({ tipo }) => tipo))).toEqual(
      new Set(['actividad', 'checklist', 'intervencion', 'falla', 'incidente']),
    );
    expect(datos.resultados.find(({ referencia }) => referencia?.includes('FIC-81'))?.intervencionId).toBe(planPropio);
  });

  it('limita la búsqueda y las sugerencias al alcance del actor', async () => {
    const respuesta = await app.request('/busqueda?q=motor', mantenedor);
    const datos = RespuestaBusquedaSchema.parse(await respuesta.json());
    expect(datos.resultados.some(({ id }) => id.includes(planAjeno) || id === 'incidente:i-01')).toBe(false);
    const parecidos = await app.request(`/busqueda/parecidos/${planPropio}`, mantenedor);
    expect(RespuestaBusquedaSchema.parse(await parecidos.json()).resultados.map(({ id }) => id)).toEqual(['falla:f-01']);
    expect((await app.request(`/busqueda/parecidos/${planAjeno}`, mantenedor)).status).toBe(404);
    expect((await app.request('/busqueda?q=motor')).status).toBe(401);
  });

  it('invalida el alcance en caché si cambia la empresa de un actor', async () => {
    const buscar = async () => {
      const respuesta = await app.request('/busqueda?q=motor&tipo=intervencion', mantenedor);
      return RespuestaBusquedaSchema.parse(await respuesta.json()).resultados.map(({ intervencionId }) => intervencionId);
    };
    expect(await buscar()).toEqual([planPropio]);
    db.prepare('UPDATE actores_v2 SET empresa_clave = ? WHERE id = ?').run('otra empresa', 'mantenedor');
    expect(await buscar()).toEqual([planAjeno]);
    expect((await app.request(`/busqueda/parecidos/${planPropio}`, mantenedor)).status).toBe(404);
  });

  it('rechaza el enlace a una actividad de otra empresa al planificar o replanificar', () => {
    const sesion = resolverSesion(db, new Headers(supervisor.headers), false);
    const plan = { empresa: 'Otra empresa', numeroIot: 'FIC-82', descripcion: 'Ensayo sintético', codigoActividad: 'sim-19',
      zona: zona.codigo, tipo: 'inspeccion', inicio: { fecha: '2026-12-09' } };
    const idNuevo = randomUUID();
    for (const [tipo, intervencionId, versionBase, numeroIot] of [
      ['intervencion-planificada', idNuevo, 0, 'FIC-83'], ['intervencion-replanificada', planAjeno, 1, 'FIC-82'],
    ] as const) {
      const propuesta = EventoPropuestoV2Schema.parse({
        id: randomUUID(), dispositivoId: randomUUID(), intervencionId, versionBase, tipo,
        capturadoEnDispositivo: '2026-12-09T21:30:00-05:00', datos: { plan: { ...plan, numeroIot } },
      });
      expect(() => registrar(db, sesion, propuesta)).toThrow(expect.objectContaining({ status: 422 }));
    }
    expect(db.prepare('SELECT version FROM proyecciones_v2 WHERE intervencion_id = ?').get(planAjeno)).toEqual({ version: 1 });
    expect(db.prepare('SELECT 1 FROM identidades_v2 WHERE id = ?').get(idNuevo)).toBeUndefined();
  });

  it('enlaza el mismo código en dos empresas y publica solo sus puntos de catálogo y de plan', async () => {
    const otraEmpresa = 'Otra empresa';
    const antes = (db.prepare('SELECT contenido FROM catalogos_v2 WHERE version = 1').get() as { contenido: string }).contenido;
    const catalogo = JSON.parse(antes);
    catalogo.actividades.push({ codigo: 'sim-19', empresa: otraEmpresa, sistema: 'Ensayo', descripcion: 'Motor de banco ajeno' });
    const propio = catalogo.checklist[0];
    const ajeno = { ...propio, item: 'Comprobar presión del acople' };
    catalogo.checklist = [{ ...propio, empresa }, { ...ajeno, empresa: otraEmpresa }, { ...propio, orden: 2, item: 'Punto ambiguo' }];
    db.prepare('INSERT INTO catalogos_v2 (version, contenido) VALUES (2, ?)').run(JSON.stringify(catalogo));
    const sesion = resolverSesion(db, new Headers(supervisor.headers), false);
    const idNuevo = randomUUID();
    for (const [id, dueña, iot, tipo, versionBase, punto] of [
      [planPropio, empresa, 'FIC-81', 'intervencion-replanificada', 1, propio],
      [idNuevo, otraEmpresa, 'FIC-83', 'intervencion-planificada', 0, ajeno],
    ] as const) {
      const { evento } = registrar(db, sesion, EventoPropuestoV2Schema.parse({
        id: randomUUID(), dispositivoId: randomUUID(), intervencionId: id, versionBase, tipo,
        capturadoEnDispositivo: '2026-12-09T21:30:00-05:00', datos: {
          plan: { empresa: dueña, numeroIot: iot, codigoActividad: ' SIM-19 ', descripcion: 'Ensayo sintético',
            zona: zona.codigo, tipo: 'inspeccion', inicio: { fecha: '2026-12-09', hora: '22:00' } },
        },
      }));
      expect(evento.datos).toMatchObject({ versionCatalogo: 2, checklist: [punto] });
    }

    const buscar = async (q: string, actor = mantenedor) => {
      const respuesta = await app.request(`/busqueda?q=${q}`, actor);
      expect(respuesta.status).toBe(200);
      return RespuestaBusquedaSchema.parse(await respuesta.json()).resultados;
    };
    const actividades = (await buscar('sim-19', supervisor)).filter(({ tipo }) => tipo === 'actividad');
    expect(actividades).toHaveLength(2);
    expect(new Set(actividades.map(({ id }) => id)).size).toBe(2);
    expect(await buscar('ambiguo', supervisor)).toEqual([]);
    expect((await buscar('presión', mantenedor)).filter(({ tipo }) => tipo === 'checklist')).toMatchObject([
      { titulo: propio.item }, { titulo: propio.item },
    ]);
    expect(await buscar('acople')).toEqual([]);
    expect((await buscar('FIC-83')).every(({ intervencionId }) => intervencionId !== idNuevo)).toBe(true);

    db.prepare(`UPDATE proyecciones_v2 SET estado_json = json_insert(estado_json, '$.checklist[#]', json(?))
      WHERE intervencion_id = ?`).run(JSON.stringify(ajeno), planPropio);
    expect(await buscar('acople')).toEqual([]);
    db.prepare("UPDATE actores_v2 SET empresa_clave = 'otra empresa' WHERE id = 'mantenedor'").run();
    expect((await buscar('acople')).filter(({ tipo }) => tipo === 'checklist')).toMatchObject([
      { titulo: ajeno.item }, { titulo: ajeno.item },
    ]);
    expect((await buscar('motor')).filter(({ tipo }) => tipo === 'actividad')).toMatchObject([{ titulo: 'Motor de banco ajeno' }]);
  });

  it('comprueba la empresa en la versión de catálogo de la proyección sellada', () => {
    const cabeceras = new Headers(mantenedor.headers);
    const puntosSellados = () => leerCorpusBusqueda(db, cabeceras).documentos
      .filter(({ tipo, intervencionId }) => tipo === 'checklist' && intervencionId === planPropio);
    const actual = (db.prepare('SELECT contenido FROM catalogos_v2 WHERE version = 1').get() as { contenido: string }).contenido;
    const guardar = db.prepare('INSERT INTO catalogos_v2 (version, contenido) VALUES (?, ?)');
    guardar.run(2, actual.replace(empresa, 'Otra empresa'));
    expect(puntosSellados()).toMatchObject([{ titulo: 'Comprobar presión del motor' }]);

    guardar.run(3, actual);
    db.prepare(`UPDATE proyecciones_v2 SET catalogo_version = 2, estado_json = json_set(estado_json, '$.versionCatalogo', 2)
      WHERE intervencion_id = ?`).run(planPropio);
    expect(puntosSellados()).toEqual([]);
    expect(leerCorpusBusqueda(db, cabeceras).documentos.some(({ id }) => id === `intervencion:${planPropio}`)).toBe(true);
  });

  it('responde con BM25 por encima de 5000 documentos sin vectorizar ni cruzar empresas', async () => {
    const vectorizar = vi.fn(async () => []);
    const appAcotada = new Hono<EntornoApi>()
      .use('*', (c, next) => { c.set('db', db); return next(); })
      .route('/', crearRutasBusqueda(vectorizar));
    const existentes = leerCorpusBusqueda(db, new Headers(mantenedor.headers)).documentos.length;
    const agregar = db.prepare('INSERT INTO antecedentes_busqueda (tipo, id, titulo, empresa_clave) VALUES (?, ?, ?, ?)');
    db.transaction(() => {
      for (let i = 0; i < 5000 - existentes; i++) agregar.run('falla', `sintetica-${i}`, 'Motor de prueba', 'empresa ficticia');
    })();
    const ruta = '/busqueda?q=motor&limite=50';
    const aceptada = await appAcotada.request(ruta, mantenedor);
    expect(RespuestaBusquedaSchema.parse(await aceptada.json()).resultados).toHaveLength(50);
    expect(vectorizar).toHaveBeenCalledTimes(1);

    vectorizar.mockClear();
    agregar.run('falla', 'sintetica-excedente', 'Motor de prueba', 'empresa ficticia');
    const respuesta = await appAcotada.request(ruta, mantenedor);
    expect(respuesta.status).toBe(200);
    expect(RespuestaBusquedaSchema.parse(await respuesta.json())).toMatchObject({
      modo: 'lexico', resultados: expect.arrayContaining([{ id: expect.stringMatching(/^falla:/),
        tipo: 'falla', titulo: 'Motor de prueba', puntaje: expect.any(Number) }]),
    });
    const planes = await appAcotada.request('/busqueda?q=motor&tipo=intervencion', mantenedor);
    expect(RespuestaBusquedaSchema.parse(await planes.json()).resultados.map(({ intervencionId }) => intervencionId))
      .toEqual([planPropio]);
    const parecidos = await appAcotada.request(`/busqueda/parecidos/${planAjeno}`, mantenedor);
    expect(parecidos.status).toBe(404);
    expect(vectorizar).not.toHaveBeenCalled();
  });

  it('acota el registro sin perder reglas ni el acceso a un plan anterior por IOT o ficha', async () => {
    const idReciente = randomUUID();
    registrar(db, resolverSesion(db, new Headers(supervisor.headers), false), EventoPropuestoV2Schema.parse({
      id: randomUUID(), dispositivoId: randomUUID(), intervencionId: idReciente,
      versionBase: 0, tipo: 'intervencion-planificada', capturadoEnDispositivo: '2026-12-09T21:30:00-05:00',
      datos: { plan: { empresa, numeroOrden: 'FIC-83', codigoActividad: 'SIM-19', descripcion: 'Revisión reciente',
        zona: zona.codigo, tipo: 'inspeccion', inicio: { fecha: '2026-12-09', hora: '23:00' } } },
    }));
    const puntos = Array.from({ length: 12_000 }, (_, i) => ({
      codigoActividad: 'sim-19', orden: i + 1, item: 'Punto sintético', tipoRespuesta: 'si_no', critico: false,
    }));
    db.prepare("UPDATE proyecciones_v2 SET estado_json = json_set(estado_json, '$.checklist', json(?)) WHERE intervencion_id = ?")
      .run(JSON.stringify(puntos), idReciente);

    const corpus = leerCorpusBusqueda(db, new Headers(mantenedor.headers));
    expect(corpus.registroParcial).toBe(true);
    expect(corpus.documentos.filter(({ intervencionId }) => intervencionId === idReciente)).toHaveLength(12_000);
    expect(corpus.documentos.some(({ intervencionId }) => intervencionId === planPropio)).toBe(false);
    const buscar = async (ruta: string, actor = mantenedor) => {
      const respuesta = await app.request(`/busqueda${ruta}`, actor);
      expect(respuesta.status).toBe(200);
      return RespuestaBusquedaSchema.parse(await respuesta.json());
    };
    expect(await buscar('?q=R05&tipo=regla')).toMatchObject({ parcial: true, resultados: [{ id: 'regla:R05' }] });
    expect(await buscar('?q=fic-81&tipo=intervencion')).toMatchObject({
      modo: 'lexico', parcial: true, resultados: [{ intervencionId: planPropio }],
    });
    expect(await buscar('?q=FIC-82', supervisor)).toMatchObject({ resultados: [{ intervencionId: planAjeno }] });
    expect((await buscar('?q=FIC-81+FIC-82', supervisor)).resultados.map(({ intervencionId }) => intervencionId).sort())
      .toEqual([planPropio, planAjeno]);
    expect((await buscar('?q=FIC-82')).resultados.every(({ intervencionId }) => intervencionId !== planAjeno)).toBe(true);
    expect((await buscar(`/parecidos/${planPropio}`)).resultados.map(({ id }) => id)).toEqual(['falla:f-01']);
    expect((await app.request(`/busqueda/parecidos/${planAjeno}`, mantenedor)).status).toBe(404);
  });

  it('reintenta construir los vectores tras un rechazo transitorio de la cola', async () => {
    const vectorizar = vi.fn(async (textos: readonly string[]) => textos.map(() => Float32Array.of(1)))
      .mockRejectedValueOnce(new ColaModeloLlena());
    const appConModelo = new Hono<EntornoApi>()
      .use('*', (c, next) => { c.set('db', db); return next(); })
      .route('/', crearRutasBusqueda(vectorizar));
    const buscar = async () => RespuestaBusquedaSchema.parse(await (await appConModelo.request('/busqueda?q=motor', mantenedor)).json());
    expect((await buscar()).modo).toBe('lexico');
    expect((await buscar()).modo).toBe('semantico');
    expect((await buscar()).modo).toBe('semantico');
    expect(vectorizar.mock.calls.length).toBe(4);
  });

  it('valida filtros y consulta, e incorpora los antecedentes posteriores sin reiniciar', async () => {
    expect((await app.request('/busqueda?q=%20', supervisor)).status).toBe(400);
    expect((await app.request('/busqueda?q=motor&tipo=otro', supervisor)).status).toBe(400);
    expect((await app.request('/busqueda?q=motor&q=bomba', supervisor)).status).toBe(400);
    expect((await app.request('/busqueda?q=motor&limite=51', supervisor)).status).toBe(400);
    expect((await app.request('/busqueda?q=disyuntor', supervisor)).status).toBe(200);
    db.prepare('INSERT INTO antecedentes_busqueda (tipo, id, titulo) VALUES (?, ?, ?)').run('falla', 'f-02', 'Se abrió el disyuntor');
    const respuesta = await app.request('/busqueda?q=disyuntor&tipo=falla', supervisor);
    expect(RespuestaBusquedaSchema.parse(await respuesta.json()).resultados.map(({ id }) => id)).toEqual(['falla:f-02']);
  });

  it('encuentra reglas del catálogo y hallazgos del registro sin cruzar empresas', async () => {
    const sesion = resolverSesion(db, new Headers(supervisor.headers), false);
    const propio = randomUUID();
    const ajeno = randomUUID();
    for (const [id, intervencionId] of [[propio, planPropio], [ajeno, planAjeno]] as const) {
      registrar(db, sesion, EventoPropuestoV2Schema.parse({
        id: randomUUID(), dispositivoId: randomUUID(), intervencionId,
        versionBase: 1, tipo: 'hallazgo-registrado', capturadoEnDispositivo: '2026-12-09T22:00:00-05:00',
        datos: { hallazgoId: id, clase: 'observacion', severidad: 'menor', descripcion: 'Abrazadera floja en el ensayo' },
      }));
    }
    const reglas = await app.request('/busqueda?q=R05&tipo=regla', mantenedor);
    expect(reglas.status).toBe(200);
    expect(RespuestaBusquedaSchema.parse(await reglas.json()).resultados).toMatchObject([
      { id: 'regla:R05', tipo: 'regla', referencia: expect.stringContaining('Validar con el Metro') },
    ]);

    const buscarHallazgos = async (actor: typeof mantenedor) => {
      const respuesta = await app.request('/busqueda?q=abrazadera&tipo=hallazgo', actor);
      expect(respuesta.status).toBe(200);
      return RespuestaBusquedaSchema.parse(await respuesta.json()).resultados;
    };
    expect((await buscarHallazgos(supervisor)).map(({ hallazgoId }) => hallazgoId).sort()).toEqual([propio, ajeno].sort());
    expect(await buscarHallazgos(mantenedor)).toMatchObject([{
      id: `hallazgo:${planPropio}:${propio}`, tipo: 'hallazgo', intervencionId: planPropio, hallazgoId: propio,
      titulo: 'Abrazadera floja en el ensayo', descripcion: expect.stringContaining('Abierto'),
    }]);
  });

  it('conserva el índice de intervenciones legadas antes de recibir planes v2', async () => {
    db.close();
    db = new Database(':memory:');
    migrar(db);
    const antigua = {
      empresa, numeroIot: 'ANT-81', descripcion: 'Probar el alternador sintético',
      tipo: 'prueba', zona, inicio: { fecha: '2026-12-09' },
    };
    db.prepare('INSERT INTO eventos VALUES (?, ?, ?, ?)').run(
      'sim-antigua', 'intervencion-programada', JSON.stringify(antigua), '2026-12-10T03:00:00Z',
    );
    const respuesta = await app.request('/busqueda?q=alternador', mantenedor);
    expect(RespuestaBusquedaSchema.parse(await respuesta.json()).resultados).toMatchObject([
      { id: 'intervencion:ANT-81', intervencionId: 'ANT-81' },
    ]);
  });

});
