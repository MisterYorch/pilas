import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/database.js';
import { consultaCandidatasConflictos } from '../src/rutas/noche.js';
import { registrar, resolverSesion } from '../src/rutas/sincronizacion.js';
import { sembrarCatalogoDePrueba, zonaSintetica } from './catalogo-sincronizacion.js';

let db: ReturnType<typeof openDatabase>;
afterEach(() => db.close());

function preparar() {
  db = openDatabase(':memory:');
  const app = createApp(db);
  sembrarCatalogoDePrueba(db);
  const sesion = resolverSesion(db, new Headers({ 'X-Actor-Id': 'supervisor' }), false);
  const headers = { 'X-Actor-Id': sesion.actor.id, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos };
  const agregar = (plan: {
    numeroOrden: string;
    numeroIot?: string;
    inicio: { fecha: string; hora?: string };
    fin?: { fecha: string; hora: string };
    requiereCorteTraccion?: boolean;
    requiereEnergia?: boolean;
  }, id: string = randomUUID(), versionBase = 0) => registrar(db, sesion, {
    id: randomUUID(), intervencionId: id, dispositivoId: randomUUID(), capturadoEnDispositivo: new Date().toISOString(), versionBase,
    tipo: versionBase ? 'intervencion-replanificada' : 'intervencion-planificada',
    datos: { plan: { empresa: 'Firma sintética', tipo: 'prueba', descripcion: 'Ensayo de escala', zona: zonaSintetica, via: '1', ...plan } },
  }).evento;
  return { app, headers, agregar };
}

function agregarLegada(numeroOrden: string, fecha: string) {
  db.prepare("INSERT INTO eventos (id, tipo, payload, creado_en) VALUES (?, 'intervencion-programada', ?, ?)").run(
    randomUUID(), JSON.stringify({
      numeroOrden, empresa: 'Firma sintética', tipo: 'prueba', descripcion: 'Plan legado',
      inicio: { fecha, hora: '23:30' }, fin: { fecha, hora: '23:45' }, via: '1',
      requiereCorteTraccion: true, requiereEnergia: false,
      zona: { codigo: zonaSintetica, nombre: 'Zona de ensayo', tipo: 'estacion', ordenLineal: 1 },
    }), '2025-10-11T00:00:00.000Z',
  );
}

it('separa una replanificación que sale del período y conserva los inicios indeterminados globales', async () => {
  const { app, headers, agregar } = preparar();
  const plan = { numeroOrden: 'ENSAYO-MOVIL', inicio: { fecha: '2025-10-11', hora: '23:30' } };
  const evento = agregar(plan);
  const indeterminado = agregar({ numeroOrden: 'ENSAYO-SIN-HORA', inicio: { fecha: '2025-02-01' } });
  agregar({ ...plan, inicio: { fecha: '2025-10-13', hora: '23:30' } }, evento.intervencionId, 1);
  const periodo = '/v2/indicadores?desde=2025-10-11&hasta=2025-10-12';
  const actual = await app.request(periodo, { headers });
  const historico = await app.request(`${periodo}&corte=${indeterminado.seq}`, { headers });
  expect(actual.status).toBe(200);
  expect(historico.status).toBe(200);
  expect(await actual.json()).toMatchObject({ cumplimiento: [], metadatos: { inicioIndeterminado: 1 } });
  expect(await historico.json()).toMatchObject({
    cumplimiento: [{ denominador: 1 }], metadatos: { inicioIndeterminado: 1, corteSeq: indeterminado.seq },
  });
});

it('incluye una intervención activa que empezó antes de la noche anterior y continúa después de medianoche', async () => {
  const { app, headers, agregar } = preparar();
  const largo = agregar({
    numeroOrden: 'ENSAYO-LARGO', inicio: { fecha: '2025-10-08', hora: '23:30' },
    fin: { fecha: '2025-10-11', hora: '00:25' }, requiereCorteTraccion: true,
  });
  const madrugada = agregar({
    numeroOrden: 'ENSAYO-MADRUGADA', inicio: { fecha: '2025-10-11', hora: '00:12' },
    fin: { fecha: '2025-10-11', hora: '00:30' }, requiereEnergia: true,
  });
  const res = await app.request('/v2/conflictos?desde=2025-10-11&hasta=2025-10-12', { headers });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ decisiones: expect.arrayContaining([
    expect.objectContaining({ reglaId: 'R01', intervencionIds: [largo.intervencionId, madrugada.intervencionId] }),
  ]) });
});

it('mantiene el R01 entre alias distintos que contienen el separador, con y sin planes legados', async () => {
  const { app, headers, agregar } = preparar();
  const inicio = { fecha: '2025-10-11', hora: '23:30' };
  const fin = { fecha: '2025-10-11', hora: '23:45' };
  const corte = agregar({ numeroOrden: 'B|C', numeroIot: 'A', inicio, fin, requiereCorteTraccion: true, requiereEnergia: false });
  const energia = agregar({ numeroOrden: 'ENSAYO-ENERGIA', inicio, fin, requiereEnergia: true, requiereCorteTraccion: false });
  agregar({ numeroOrden: 'C', numeroIot: 'A|B', inicio: { fecha: '2025-10-13', hora: '23:30' } });
  const ruta = '/v2/conflictos?desde=2025-10-11&hasta=2025-10-12';
  const verificarR01 = async () => {
    const res = await app.request(ruta, { headers });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ decisiones: expect.arrayContaining([
      expect.objectContaining({ reglaId: 'R01', intervencionIds: [corte.intervencionId, energia.intervencionId] }),
    ]) });
  };
  await verificarR01();

  agregarLegada('ENSAYO-LEGADO', '2025-10-13');
  await verificarR01();
});

it('da precedencia a un plan v2 fuera del rango sobre la copia legada', async () => {
  const { app, headers, agregar } = preparar();
  agregarLegada('ENSAYO-DUPLICADO', '2025-10-11');
  agregar({
    numeroOrden: 'ENSAYO-ENERGIA', inicio: { fecha: '2025-10-11', hora: '23:30' },
    fin: { fecha: '2025-10-11', hora: '23:45' }, requiereEnergia: true, requiereCorteTraccion: false,
  });
  const ruta = '/v2/conflictos?desde=2025-10-11&hasta=2025-10-12';
  const antes = await app.request(ruta, { headers });
  expect(antes.status).toBe(200);
  expect(await antes.json()).toMatchObject({
    decisiones: expect.arrayContaining([expect.objectContaining({ reglaId: 'R01' })]),
  });

  agregar({ numeroOrden: 'ENSAYO-DUPLICADO', inicio: { fecha: '2025-10-13', hora: '23:30' } });
  const despues = await app.request(ruta, { headers });
  expect(despues.status).toBe(200);
  expect(await despues.json()).toMatchObject({ decisiones: [] });
});

it('acota la consulta de producción con los índices de ambos extremos del intervalo', () => {
  preparar();
  const plan = db.prepare<{ anterior: string; desde: string; hasta: string }, { detail: string }>(
    `EXPLAIN QUERY PLAN ${consultaCandidatasConflictos}`,
  ).all({ anterior: '2025-10-10', desde: '2025-10-11', hasta: '2025-10-12' });
  const detalle = plan.map(({ detail }) => detail).join('\n');
  expect(detalle).toMatch(/SEARCH .*proy_conflictos_inicio_civil_v2/);
  expect(detalle).toMatch(/SEARCH .*proy_conflictos_fin_civil_v2/);
});
