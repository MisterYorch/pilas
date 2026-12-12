import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import ExcelJS from 'exceljs';
import { comprobarEntrega, conectar } from './sse.mjs';

const FILAS_EXCEL = 4999;
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const redondear = (ms) => Math.round(ms * 100) / 100;

export function percentiles(muestras) {
  const tiempos = muestras.filter(Number.isFinite).sort((a, b) => a - b);
  const q = (p) => tiempos.length ? redondear(tiempos[Math.ceil(tiempos.length * p) - 1]) : null;
  return { n: tiempos.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(1) };
}

async function publicar(api, headers, intervencionId, alias, programado) {
  const inicio = performance.now();
  const id = randomUUID();
  const propuesta = {
    id, dispositivoId: randomUUID(), intervencionId, versionBase: 0,
    capturadoEnDispositivo: new Date().toISOString(), tipo: 'intervencion-planificada',
    datos: { plan: {
      numeroOrden: alias, empresa: 'Empresa sintética 1', zona: 'BENCH-Z1', codigoActividad: 'BENCH-A0',
      tipo: 'prueba', descripcion: 'Carga sintética TMP-98', inicio: { fecha: '2030-01-02', hora: '23:00' },
      fin: { hora: '23:30' },
    } },
  };
  const intento = { id, intervencionId, actor: headers['X-Actor-Id'], retrasoMs: redondear(inicio - programado), inicio };
  try {
    const { estado, cuerpo } = await api('/v2/eventos', {
      method: 'POST', headers: { ...headers, ...JSON_HEADERS }, body: JSON.stringify(propuesta),
    });
    return { ...intento, estado, cuerpo, ms: redondear(performance.now() - inicio) };
  } catch (error) {
    return { ...intento, fallo: error.message, ms: redondear(performance.now() - inicio) };
  }
}

async function escribir(contexto, tasa, segundos, prefijo, cursor) {
  const { api, escritores } = contexto;
  const inicio = performance.now();
  const pares = [];
  for (let i = 0; i < tasa * segundos / 2; i++) {
    const programado = inicio + i * 2000 / tasa;
    const espera = programado - performance.now();
    if (espera > 0) await esperar(espera);
    const intervencionId = randomUUID();
    // Dos dispositivos y dos IDs distintos compiten por la versión cero.
    pares.push(Promise.all(escritores.map((headers) => publicar(api, headers, intervencionId, `CARGA-${prefijo}-${i}`, programado))));
  }
  const resultados = await Promise.all(pares);
  const intentos = resultados.flat();
  const duracion = intentos.at(-1).inicio - inicio + 2000 / tasa;
  const registrados = contexto.eventosDesde(cursor);
  const confirmados = new Map(registrados.map(({ seq, id }) => [seq, id]));
  let paresIncorrectos = 0;
  for (const par of resultados) {
    const ganador = par.find((i) => i.estado === 201);
    const rechazo = par.find((i) => i.estado === 409);
    const evento = ganador?.cuerpo?.evento;
    const error = rechazo?.cuerpo?.error;
    if (ganador?.cuerpo?.duplicado !== false || evento?.version !== 1 || evento.id !== ganador.id ||
        confirmados.get(evento.seq) !== evento.id ||
        error?.codigo !== 'VERSION_DESACTUALIZADA' || error.detalles?.versionActual !== 1 ||
        error.detalles.intervencionId !== rechazo.intervencionId || error.detalles.ultimoSeq !== evento.seq) {
      paresIncorrectos++;
    } else {
      confirmados.delete(evento.seq);
    }
  }
  return { resultados, registrados, resumen: {
    tasa, segundos, ofrecidasPorSegundo: redondear(intentos.length * 1000 / duracion),
    retrasoEnvioMs: percentiles(intentos.map((i) => i.retrasoMs)), ms: percentiles(intentos.map((i) => i.ms)),
    aceptados: intentos.filter((i) => i.estado === 201).length, conflictos: intentos.filter((i) => i.estado === 409).length,
    otros: intentos.filter((i) => i.estado !== 201 && i.estado !== 409).length,
    paresIncorrectos, sinAckValido: confirmados.size,
  } };
}

function verificar(resumen, campos) {
  for (const campo of campos) assert.equal(resumen[campo], 0, campo);
}

function abrir(contexto, cantidad, cursor) {
  return contexto.lectores.slice(0, cantidad).map(({ headers }) => conectar(contexto.url, headers, cursor));
}

function visibles(contexto, clientes, registrados) {
  return clientes.map((_, i) => {
    const { empresa } = contexto.lectores[i];
    return empresa ? registrados.filter((evento) => evento.empresa === empresa) : registrados;
  });
}

export async function medirFlujo(contexto, cantidad, tasa, segundos, crudo) {
  const cursor = contexto.corte();
  const clientes = abrir(contexto, cantidad);
  crudo.clientes = clientes.map(({ datos }) => datos);
  try {
    await Promise.all(clientes.map((c) => c.listo));
    assert(clientes.every(({ datos }) => datos.listo?.seq === cursor), 'Los clientes deben estar listos en el mismo corte.');
    const escrituras = await escribir(contexto, tasa, segundos, cantidad, cursor);
    crudo.escrituras = escrituras;
    const entrega = await comprobarEntrega(clientes, visibles(contexto, clientes, escrituras.registrados));
    crudo.resumen = {
      entrega, escritura: escrituras.resumen,
      eventoAClienteMs: percentiles(clientes.flatMap(({ datos }) => datos.eventos.map((e) => e[2]))),
      aperturaMs: percentiles(clientes.map(({ datos }) => datos.listo?.ms)),
    };
    verificar(escrituras.resumen, ['otros', 'paresIncorrectos', 'sinAckValido']);
    verificar(entrega, ['perdidos', 'inesperados', 'desordenados', 'fallosConexion']);
  } finally {
    clientes.forEach((cliente) => cliente.cerrar());
  }
}

export async function medirReconexion(contexto, crudo) {
  const cursor = contexto.corte();
  crudo.cursorGuardado = cursor;
  const antes = abrir(contexto, 200);
  try {
    await Promise.all(antes.map((c) => c.listo));
    assert(antes.every(({ datos }) => datos.listo?.seq === cursor), 'Los móviles deben guardar el corte inicial.');
  } finally {
    antes.forEach((cliente) => cliente.cerrar());
  }

  const escrituras = await escribir(contexto, 50, 6, 'OFFLINE', cursor);
  crudo.escrituras = escrituras;
  assert(escrituras.registrados.length > 128, 'La desconexión debe dejar más de dos páginas para recuperar.');
  const clientes = abrir(contexto, 200, cursor);
  crudo.clientes = clientes.map(({ datos }) => datos);
  try {
    await Promise.all(clientes.map((c) => c.listo));
    const pendientes = visibles(contexto, clientes, escrituras.registrados);
    const nuevo = await publicar(contexto.api, contexto.escritores[0], randomUUID(), 'CARGA-TRAS-RECONEXION', performance.now());
    crudo.enVivo = nuevo;
    assert.equal(nuevo.estado, 201);
    const entrega = await comprobarEntrega(clientes, visibles(contexto, clientes, contexto.eventosDesde(cursor)));
    crudo.resumen = {
      entrega, pendientesPorMovil: escrituras.registrados.length,
      listoMs: percentiles(clientes.map(({ datos }) => datos.listo?.ms)),
      recuperacionMs: percentiles(clientes.map(({ datos }, i) => datos.eventos[pendientes[i].length - 1]?.[3])),
      eventoEnVivoMs: percentiles(clientes.map(({ datos }) => datos.eventos.find(([seq]) => seq === nuevo.cuerpo.evento.seq)?.[2])),
    };
    assert(clientes.every(({ datos }) => datos.listo?.seq === cursor), 'El flujo debe respetar el cursor de cada móvil.');
    verificar(escrituras.resumen, ['otros', 'paresIncorrectos', 'sinAckValido']);
    verificar(entrega, ['perdidos', 'inesperados', 'desordenados', 'fallosConexion']);
  } finally {
    clientes.forEach((cliente) => cliente.cerrar());
  }
}

async function formulario(id) {
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet('intervenciones');
  hoja.addRow(['numero_orden', 'empresa', 'tipo', 'fecha_inicio', 'hora_inicio', 'hora_fin', 'zona', 'descripcion']);
  for (let fila = 1; fila <= FILAS_EXCEL; fila++) {
    hoja.addRow([`CARGA-EXCEL-${fila}`, 'Empresa sintética 1', 'prueba', '2030-01-01', '23:00', '23:30',
      'BENCH-Z1', 'Importación sintética TMP-98']);
  }
  const cuerpo = new FormData();
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  cuerpo.set('archivo', new Blob([await libro.xlsx.writeBuffer()], { type }), 'carga-5000.xlsx');
  cuerpo.set('versionPlantilla', '1');
  cuerpo.set('id', id);
  return cuerpo;
}

export async function medirImportacion({ api, fixture, escritores: [supervisor] }, crudo) {
  const desde = new Date(Date.parse(fixture.fin) - 10 * 86_400_000).toISOString().slice(0, 10);
  const ruta = `/v2/tablero?desde=${desde}&hasta=${fixture.fin}`;
  const lecturas = [];
  crudo.lecturas = lecturas;
  async function leer(fase) {
    const inicio = performance.now();
    try {
      const { estado, cuerpo, bytes } = await api(ruta, { headers: supervisor });
      return { fase, estado, ms: redondear(performance.now() - inicio), bytes, trabajos: cuerpo.trabajos?.length };
    } catch (error) {
      return { fase, fallo: error.message, ms: redondear(performance.now() - inicio) };
    }
  }

  async function durante(fase, importar) {
    let trabajando = true;
    const inicio = performance.now();
    const tarea = importar().then((respuesta) => ({ ...respuesta, ms: redondear(performance.now() - inicio) }))
      .finally(() => { trabajando = false; });
    const fin = tarea.catch(() => undefined);
    const muestras = [];
    while (trabajando) {
      // Hasta cuatro lecturas en vuelo mantienen acotada la memoria para cuerpos grandes.
      if (muestras.length >= 4) await muestras.at(-4);
      if (trabajando) muestras.push(leer(fase));
      await Promise.race([fin, esperar(200)]);
    }
    lecturas.push(...await Promise.all(muestras));
    return tarea;
  }

  const id = randomUUID();
  const body = await formulario(id);
  const base = await leer('calentamiento');
  assert.equal(base.estado, 200);
  assert.equal(base.trabajos, 10 * fixture.porNoche);
  for (let i = 0; i < 12; i++) {
    lecturas.push(await leer('control'));
    await esperar(200);
  }
  const informe = await durante('preparar', () => api('/v2/importaciones', { method: 'POST', headers: supervisor, body }));
  crudo.preparar = informe;
  assert.equal(informe.estado, 201);
  assert.equal(informe.cuerpo.resumen.validas, FILAS_EXCEL);
  const recibo = await durante('aplicar', () => api(`/v2/importaciones/${id}/aplicar`, {
    method: 'POST', headers: { ...supervisor, ...JSON_HEADERS }, body: JSON.stringify({ revision: informe.cuerpo.revision }),
  }));
  crudo.aplicar = recibo;
  assert.equal(recibo.estado, 200);
  assert.equal(recibo.cuerpo.filasAplicadas, FILAS_EXCEL);
  lecturas.push(await leer('despues'));
  for (const lectura of lecturas) {
    assert.equal(lectura.estado, 200, JSON.stringify(lectura));
    assert.equal(lectura.trabajos, base.trabajos, 'El Excel usa otra fecha y el tablero conserva el rango consultado.');
  }
  crudo.resumen = {
    prepararMs: informe.ms, aplicarMs: recibo.ms, trabajos: base.trabajos, filasAplicadas: FILAS_EXCEL,
    ...Object.fromEntries(['control', 'preparar', 'aplicar', 'despues'].map((fase) => [
      fase, percentiles(lecturas.filter((m) => m.fase === fase).map((m) => m.ms)),
    ])),
  };
}
