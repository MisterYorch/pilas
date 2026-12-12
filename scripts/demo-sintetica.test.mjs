import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { register } from 'tsx/esm/api';

const retirarTsx = register();
const { createApp } = await import('../apps/api/src/app.ts');
const { openDatabase } = await import('../apps/api/src/database.ts');
retirarTsx();
const script = fileURLToPath(new URL('./demo-sintetica.mjs', import.meta.url));

const casos = [
  // TMP-168: ensayos (05:00) y demo de la final (09:00) abren la noche recién cerrada.
  { hora: '05:00', noche: '2026-12-09', anterior: '2026-12-08', siguiente: '2026-12-10' },
  { hora: '06:00', noche: '2026-12-09', anterior: '2026-12-08', siguiente: '2026-12-10' },
  { hora: '09:00', noche: '2026-12-09', anterior: '2026-12-08', siguiente: '2026-12-10' },
  { hora: '14:00', noche: '2026-12-10', anterior: '2026-12-09', siguiente: '2026-12-11' },
  { hora: '23:00', noche: '2026-12-10', anterior: '2026-12-09', siguiente: '2026-12-11' },
];

async function json(respuesta) {
  const cuerpo = await respuesta.text();
  assert.equal(respuesta.ok, true, cuerpo);
  return JSON.parse(cuerpo);
}

for (const { hora, noche, anterior, siguiente } of casos) {
  test(`demo a las ${hora} GYE, tablero sin rango y datos por rol`, async (t) => {
    const salida = await mkdtemp(join(tmpdir(), 'pilas-demo-sintetica-test-'));
    t.after(() => rm(salida, { recursive: true, force: true }));
    const ahora = new Date(`2026-12-10T${hora}:00-05:00`);
    const ruta = execFileSync(process.execPath, [script, '--salida', salida, '--ahora', ahora.toISOString()], {
      encoding: 'utf8',
      env: { ...process.env, API_TASA_EVENTOS_ACTOR: '1', API_TASA_EVENTOS_INSTALACION: '1' },
    }).trim();
    const manifiesto = JSON.parse(await readFile(ruta, 'utf8'));
    assert.equal(manifiesto.noche, noche);
    assert.match(manifiesto.marca, /Datos inventados/);

    const db = openDatabase(manifiesto.base);
    t.after(() => db.close());
    const evidenciasAnteriores = process.env.EVIDENCIAS_DIR;
    process.env.EVIDENCIAS_DIR = manifiesto.evidencias;
    t.after(() => {
      if (evidenciasAnteriores === undefined) delete process.env.EVIDENCIAS_DIR;
      else process.env.EVIDENCIAS_DIR = evidenciasAnteriores;
    });
    t.mock.timers.enable({ apis: ['Date'], now: ahora });
    const app = createApp(db);
    async function cabeceras(rol) {
      const sesion = await json(await app.request('/v2/sesion', { headers: { 'X-Actor-Id': rol } }));
      return {
        'X-Actor-Id': rol, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos,
      };
    }

    const headers = await cabeceras('supervisor');
    const tablero = async (ruta = '/v2/tablero') => json(await app.request(ruta, { headers }));
    const { desde, hasta, trabajos } = await tablero();
    assert.equal(desde, noche);
    assert.equal(hasta, siguiente);
    assert.ok(trabajos.length >= 25 && trabajos.length <= 40, `${trabajos.length} trabajos`);
    assert.deepEqual(new Set(trabajos.map(({ estado }) => estado)), new Set([
      'planificada', 'en_curso', 'entregada', 'recibida', 'verificada', 'aprobada', 'cancelada',
    ]));
    assert.equal(new Set(trabajos.map(({ empresa }) => empresa)).size, 4);
    assert.ok(new Set(trabajos.map(({ sistema }) => sistema)).size >= 5);
    for (const { referencia, titulo } of trabajos) {
      assert.match(titulo, / · Datos inventados$/, referencia);
    }
    assert.ok(trabajos.some(({ zona }) => zona === 'Patio de Pruebas · Datos inventados'));
    assert.ok(trabajos.every(({ fuente }) => fuente?.plan.includes('Datos inventados')));

    const mantenedor = await json(await app.request('/v2/tablero', { headers: await cabeceras('mantenedor') }));
    const propios = trabajos.filter(({ empresa }) => empresa === 'Empresa Ficticia');
    assert.ok(propios.length > 0 && propios.length < trabajos.length);
    assert.deepEqual(mantenedor.trabajos.map(({ id }) => id).sort(), propios.map(({ id }) => id).sort());
    assert.ok(mantenedor.trabajos.every(({ empresa }) => empresa === 'Empresa Ficticia'));

    const conflictos = trabajos.flatMap(({ conflictos }) => conflictos);
    assert.ok(conflictos.some(({ codigo, severidad }) => codigo === 'R01' && severidad === 'bloquea'));
    assert.ok(conflictos.some(({ codigo, severidad }) => codigo === 'R02' && severidad === 'por-confirmar'));
    const bomba = trabajos.find(({ referencia }) => referencia === 'IOT-DEMO-BOMBA');
    const corte = trabajos.find(({ referencia }) => referencia === 'IOT-DEMO-CORTE');
    assert.equal(bomba?.id, manifiesto.guion.id);
    assert.equal(bomba.estado, 'planificada');
    assert.equal(corte?.estado, 'planificada');
    assert.equal(bomba.checklistPendiente, 3);
    const { checklist } = await json(await app.request(`/v2/intervenciones/${bomba.id}`, { headers }));
    assert.deepEqual(checklist.map(({ orden, tipoRespuesta, critico }) => [orden, tipoRespuesta, critico]), [
      [1, 'medida', true], [2, 'si_no', false], [3, 'si_no', false],
    ]);
    assert.equal(checklist[0].unidad, 'cm');
    assert.equal(checklist[0].rangoAceptable, '30-50');
    assert.match(checklist[0].item, /nivel.*pozo/i);
    assert.match(checklist[1].item, /válvula de retención/i);
    assert.match(checklist[2].item, /alarma.*nivel alto/i);
    assert.ok(bomba.conflictos.some(({ codigo, con }) => codigo === 'R02' && con === corte.id));
    const linea = await json(await app.request(`/noche?fecha=${noche}&cierre=22:00&apertura=05:00&confianza=alta`, { headers }));
    assert.equal(new URL(manifiesto.guion.abrir, 'http://localhost').searchParams.get('confianza'), 'alta');
    assert.equal(linea.sintetico, true);
    assert.equal(linea.zonas.find(({ codigo }) => codigo === 'PAT-01')?.nombre, 'Patio de Pruebas · Datos inventados');
    assert.equal(linea.conflictos[0].codigo, 'C-1');
    assert.match(linea.conflictos[0].frase, /IOT-DEMO-CORTE.*IOT-DEMO-BOMBA.*22:30–23:00/);

    const { cumplimiento } = await json(await app.request(`/v2/indicadores?desde=${noche}&hasta=${siguiente}`, { headers }));
    assert.deepEqual(cumplimiento.filter(({ empresa }) => empresa === 'Empresa Ficticia')
      .map(({ sistema }) => sistema), ['Bombas pluviales', 'Portones']);

    // TMP-153: el plan preventivo de bombeo proyecta meses, trimestres, semestres y años, con una vencida.
    const preventivo = await json(await app.request(`/v2/preventivo?desde=${noche}&semanas=8`, { headers }));
    const bombeo = preventivo.semanas.flatMap(({ fechas }) => fechas).filter(({ sistema }) => sistema === 'Bombeo de drenaje');
    const pasos = new Set(bombeo.filter(({ origen }) => origen === 'ultima-intervencion').map(({ paso }) => paso.cantidad));
    assert.deepEqual([...pasos].sort((a, b) => a - b), [1, 3, 6, 12]);
    assert.ok(bombeo.every(({ empresa }) => empresa === 'Empresa Ficticia'));
    assert.deepEqual(bombeo.filter(({ vencida }) => vencida).map(({ codigoActividad, fecha }) => [codigoActividad, fecha]), [['BOM-PRE-A', noche]]);
    assert.equal(bombeo.find(({ codigoActividad }) => codigoActividad === 'BOM-PRE-M')?.anclaReferencia, 'IOT-BOM-PRE-M');
    // r3: la nocturna ancla en su noche de servicio y la diurna, sembrada de día, en su día civil.
    const antes = (dias) => new Date(Date.parse(`${noche}T00:00:00Z`) - dias * 86_400_000).toISOString().slice(0, 10);
    const ancla = (codigo) => bombeo.find(({ codigoActividad }) => codigoActividad === codigo)?.ancla;
    assert.deepEqual([ancla('BOM-PRE-M'), ancla('BOM-PRE-S')], [antes(24), antes(165)]);
    assert.ok(preventivo.semanas.every(({ inicio, fin, fechas }) => fechas.every(({ fecha }) => fecha >= inicio && fecha <= fin)));
    assert.deepEqual(preventivo.sinPeriodicidad.filter(({ sistema }) => sistema === 'Bombeo de drenaje')
      .map(({ codigoActividad, periodicidadTexto }) => [codigoActividad, periodicidadTexto]), [['BOM-PRE-X', 'Según lluvias']]);

    const critico = trabajos.find(({ criticosAbiertos }) => criticosAbiertos > 0);
    assert.ok(critico && critico.id !== bomba.id);
    assert.equal(critico.referencia, `IOT-FIC-${noche.slice(5).replace('-', '')}-01`);
    assert.equal(critico.titulo, 'Revisar la válvula de retención · Datos inventados');
    assert.equal(critico.checklistPendiente, 3);
    const inspeccion = await json(await app.request(`/v2/intervenciones/${critico.id}`, { headers }));
    assert.deepEqual(inspeccion.checklist, checklist);
    const actividad = await json(await app.request(`/v2/intervenciones/${critico.id}/actividad`, { headers }));
    const comentarios = actividad.eventos.filter(({ tipo }) => tipo === 'comentario-agregado');
    assert.deepEqual(comentarios.map(({ actor }) => actor.rol), ['mantenedor', 'operador', 'supervisor']);
    const [foto] = actividad.eventos.find(({ tipo }) => tipo === 'hallazgo-registrado').adjuntos;
    const evidencia = await app.request(`/v2/intervenciones/${critico.id}/evidencias/${foto.id}`, { headers });
    assert.equal(evidencia.status, 200);
    assert.equal(evidencia.headers.get('content-type'), 'image/jpeg');
    assert.ok((await evidencia.arrayBuffer()).byteLength > 0);

    for (const [rol, tipo] of [['mantenedor', 'entrega-bloqueada'], ['operador', 'trabajo-entregado'], ['supervisor', 'trabajo-recibido']]) {
      const { avisos } = await json(await app.request(`/v2/avisos?rol=${rol}`, { headers: await cabeceras(rol) }));
      assert.ok(avisos.some((aviso) => aviso.tipo === tipo), `${rol}: ${tipo}`);
    }

    const previo = await tablero(`/v2/tablero?desde=${anterior}&hasta=${noche}`);
    assert.ok(previo.trabajos.length >= 25 && previo.trabajos.some(({ estado }) => estado === 'aprobada'));
    t.mock.timers.setTime(Date.parse(`${siguiente}T12:00:00-05:00`));
    const proximo = await tablero();
    assert.equal(proximo.desde, siguiente);
    assert.ok(proximo.trabajos.length >= 25 && proximo.trabajos.every(({ estado }) => estado === 'planificada'));
  });
}
