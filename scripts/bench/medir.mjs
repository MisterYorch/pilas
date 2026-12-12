import { randomUUID } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { constants, copyFileSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { performance } from 'node:perf_hooks';
import ExcelJS from 'exceljs';
import Database from 'better-sqlite3';
import { leerIntervencion, resolverSesion } from '../../apps/api/src/rutas/registro-v2.ts';

const { values } = parseArgs({ options: {
  directorio: { type: 'string', default: '/var/tmp/COMPUFEST/BACKEND-ESCALA' },
  muestras: { type: 'string', default: '20' },
  pesadas: { type: 'string', default: '10' },
  arranques: { type: 'string', default: '5' },
  fases: { type: 'string', default: 'lecturas,conflictos,eventos,busqueda,cumplimiento,importacion' },
} });
function muestras(clave) {
  const cantidad = Number(values[clave]);
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 200) throw new Error(`--${clave} debe estar entre 1 y 200.`);
  return cantidad;
}
const ligeras = muestras('muestras');
const pesadas = muestras('pesadas');
const arranques = muestras('arranques');
const fases = new Set(values.fases.split(','));
const nombresFases = ['arranque', 'lecturas', 'conflictos', 'eventos', 'busqueda', 'cumplimiento', 'importacion'];
if ([...fases].some((fase) => !nombresFases.includes(fase))) throw new Error(`--fases admite ${nombresFases.join(', ')}.`);
const raiz = '/var/tmp/COMPUFEST/BACKEND-ESCALA';
const directorio = realpathSync(resolve(values.directorio));
if (directorio !== raiz && !directorio.startsWith(`${raiz}/`)) throw new Error(`Usa un directorio dentro de ${raiz}.`);
const manifiesto = join(directorio, 'sintetico.json');
const origen = join(directorio, 'sintetico.db');
if (![manifiesto, origen].every((archivo) => lstatSync(archivo).isFile())) {
  throw new Error('Usa una base sintética local sin enlaces simbólicos.');
}
const fixture = JSON.parse(readFileSync(manifiesto, 'utf8'));
if (fixture.sintetico !== true || fixture.formato !== 1) throw new Error('Genera primero el fixture sintético con generar.mjs.');
const temporal = mkdtempSync(join(directorio, 'medicion-'));
const base = join(temporal, 'medicion.db');
const cwd = fileURLToPath(new URL('../../apps/api/', import.meta.url));
const supervisor = { 'X-Actor-Id': 'supervisor' };
const dispositivo = '00000000-0000-4000-8300-000000000000';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const resultados = {};
const entero = (valor) => Math.round(valor * 1000) / 1000;

function percentiles(tiempos) {
  const orden = [...tiempos].sort((a, b) => a - b);
  const percentil = (q) => entero(orden[Math.ceil(orden.length * q) - 1]);
  return { n: orden.length, p50: percentil(0.5), p95: percentil(0.95), p99: percentil(0.99), muestrasMs: tiempos.map(entero) };
}
async function medir(nombre, n, operacion) {
  const tiempos = [];
  for (let i = 0; i < n; i++) {
    const inicio = performance.now();
    await operacion(i);
    tiempos.push(performance.now() - inicio);
  }
  resultados[nombre] = percentiles(tiempos);
  console.error(`${nombre}: p95 ${resultados[nombre].p95} ms (${n} muestras)`);
}

async function pedir(url, ruta, opciones, esperado = 200, binario = false) {
  const respuesta = await fetch(`${url}${ruta}`, { ...opciones, signal: AbortSignal.timeout(120_000) });
  if (respuesta.status !== esperado) throw new Error(`${ruta}: HTTP ${respuesta.status}, se esperaba ${esperado}: ${await respuesta.text()}`);
  return binario ? respuesta.arrayBuffer() : respuesta.json();
}

function rss(pid, incluirHijos = false) {
  try {
    const estado = readFileSync(`/proc/${pid}/status`, 'utf8');
    const kb = Number(/^VmRSS:\s+(\d+)/m.exec(estado)?.[1] ?? 0);
    if (!incluirHijos) return kb;
    const hijos = readFileSync(`/proc/${pid}/task/${pid}/children`, 'ascii').trim().split(/\s+/).filter(Boolean);
    return kb + hijos.reduce((total, hijo) => total + rss(Number(hijo), true), 0);
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ESRCH') throw error;
    return 0;
  }
}

let servidor;
let maxRssApi = 0;
let maxRssConHijos = 0;
let maxRssBanco = 0;
let walMaximo = 0;
function bytes(archivo) {
  return statSync(archivo, { throwIfNoEntry: false })?.size ?? 0;
}
function medirRecursos() {
  if (servidor?.pid) {
    maxRssApi = Math.max(maxRssApi, rss(servidor.pid));
    maxRssConHijos = Math.max(maxRssConHijos, rss(servidor.pid, true));
  }
  maxRssBanco = Math.max(maxRssBanco, process.memoryUsage.rss());
  walMaximo = Math.max(walMaximo, bytes(`${base}-wal`));
}
const muestreo = setInterval(medirRecursos, 50);
muestreo.unref();

async function arrancar() {
  const inicio = performance.now();
  servidor = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd,
    env: {
      ...process.env, DATABASE_PATH: base, EVIDENCIAS_DIR: join(temporal, 'evidencias'), PORT: '0', API_SEMILLA_SINTETICA: '0',
      MODELO_DIR: join(temporal, 'sin-modelo'), IMPORTACION_CONFIG_JSON: '{}',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const url = await new Promise((resolver, rechazar) => {
    let salida = '';
    const plazo = setTimeout(() => rechazar(new Error('La API no arrancó en 60 segundos.')), 60_000);
    servidor.once('error', rechazar);
    servidor.once('exit', (codigo) => rechazar(new Error(`La API terminó con código ${codigo}.`)));
    servidor.stdout.on('data', (fragmento) => {
      salida += fragmento;
      const puerto = /API local en http:\/\/localhost:(\d+)/.exec(salida)?.[1];
      if (puerto) {
        clearTimeout(plazo);
        resolver(`http://127.0.0.1:${puerto}`);
      }
    });
    servidor.once('close', () => clearTimeout(plazo));
  });
  await pedir(url, '/salud');
  medirRecursos();
  return { url, tiempo: performance.now() - inicio };
}

async function detener() {
  if (servidor && servidor.exitCode === null && !servidor.signalCode && servidor.pid) {
    const cerrado = once(servidor, 'exit');
    servidor.kill();
    await cerrado;
  }
  servidor = undefined;
}

async function excel(numero) {
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet('intervenciones');
  hoja.addRow(['numero_orden', 'empresa', 'tipo', 'fecha_inicio', 'hora_inicio', 'hora_fin', 'zona', 'descripcion']);
  for (let fila = 1; fila <= 4999; fila++) {
    hoja.addRow([`BENCH-XLSX-${numero}-${fila}`, 'Empresa sintética 1', 'prueba', '2030-01-01', '23:00', '23:30', 'BENCH-Z1', 'Importación sintética TMP-86']);
  }
  return new Blob([await libro.xlsx.writeBuffer()], { type: mime });
}

try {
  copyFileSync(origen, base, constants.COPYFILE_FICLONE);
  const validacion = new Database(base, { readonly: true, fileMustExist: true });
  try {
    const { seq } = validacion.prepare('SELECT MAX(seq) AS seq FROM eventos_v2').get();
    if (seq !== fixture.eventos) throw new Error('El registro sintético y el manifiesto no coinciden.');
  } finally {
    validacion.close();
  }
  const arranqueMs = [];
  let servicio;
  for (let i = 0; i < arranques; i++) {
    servicio = await arrancar();
    arranqueMs.push(servicio.tiempo);
    if (i + 1 < arranques) await detener();
  }
  resultados.arranque = percentiles(arranqueMs);
  const { url } = servicio;
  const sesion = await pedir(url, '/v2/sesion', { headers: supervisor });
  const headers = { ...supervisor, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos };
  const lectura = { headers };
  const rango = `desde=${fixture.nocheConsulta}&hasta=${fixture.fin}`;
  const tableroDesde = new Date(Date.parse(fixture.fin) - Math.min(10, fixture.noches) * 86_400_000).toISOString().slice(0, 10);
  const proyeccion = `/v2/intervenciones/${fixture.proyeccionConsulta}`;
  try {
    if (fases.has('lecturas')) {
      const disponibilidadProyeccion = await fetch(`${url}${proyeccion}`, lectura);
      const estadoProyeccion = disponibilidadProyeccion.status;
      await disponibilidadProyeccion.body?.cancel();
      if (estadoProyeccion === 501 || estadoProyeccion === 404) {
        const db = new Database(base, { readonly: true });
        try {
          const contexto = resolverSesion(db, new Headers(headers));
          await medir('proyeccion_por_id_adaptador', ligeras, () => leerIntervencion(db, contexto, fixture.proyeccionConsulta));
        } finally {
          db.close();
        }
      } else {
        await medir('GET_proyeccion', ligeras, () => pedir(url, proyeccion, lectura));
      }
      const rutaTrabajos = `/v2/trabajos?noche=${fixture.nocheConsulta}&rol=supervisor`;
      await medir('GET_trabajos', ligeras, async () => {
        const cola = await pedir(url, rutaTrabajos, lectura);
        if (cola.grupos.reduce((total, grupo) => total + grupo.total, 0) !== fixture.porNoche) throw new Error('La noche de trabajos no coincide con el fixture.');
      });
      const rutaTablero = `/v2/tablero?desde=${tableroDesde}&hasta=${fixture.fin}&rol=supervisor`;
      const disponibilidadTablero = await fetch(`${url}${rutaTablero}`, lectura);
      const estadoTablero = disponibilidadTablero.status;
      await disponibilidadTablero.body?.cancel();
      if (estadoTablero === 404 || estadoTablero === 501) resultados.GET_tablero = { omitido: `Ruta no disponible (HTTP ${estadoTablero}).` };
      else await medir('GET_tablero', ligeras, () => pedir(url, rutaTablero, lectura));

      const ultimaPagina = Math.max(0, fixture.eventos - 500);
      await medir('GET_feed_cursor', ligeras, () => pedir(url, `/v2/eventos?despues=${ultimaPagina}&limite=100`, lectura));
    }

    if (fases.has('conflictos')) {
      await medir('GET_conflictos', ligeras, () => pedir(url, `/v2/conflictos?${rango}`, lectura));
    }

    const publicar = (intervencionId, versionBase, tipo, datos, actor) => pedir(url, '/v2/eventos', {
      method: 'POST', headers: { ...headers, 'X-Actor-Id': actor, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: randomUUID(), dispositivoId: dispositivo, intervencionId, versionBase,
        capturadoEnDispositivo: new Date().toISOString(), tipo, datos }),
    }, 201);
    const planificar = (intervencionId, i) => publicar(intervencionId, 0, 'intervencion-planificada', {
      plan: { numeroOrden: `BENCH-POST-${i}`, empresa: 'Empresa sintética 1', zona: 'BENCH-Z1', codigoActividad: 'BENCH-A0',
        tipo: 'prueba', descripcion: 'Plan sintético TMP-86', inicio: { fecha: '2030-01-01', hora: '23:00' }, fin: { hora: '23:30' } },
    }, 'supervisor');
    if (fases.has('eventos')) {
      const objetivos = Array.from({ length: ligeras }, () => randomUUID());
      await medir('POST_eventos_planificacion', ligeras, (i) => planificar(objetivos[i], i));
      await medir('POST_eventos_checklist', ligeras, (i) => publicar(objetivos[i], 1, 'respuesta-checklist',
        { orden: 1, valor: true }, 'bench-mantenedor-0'));
    } else if (fases.has('cumplimiento')) {
      await planificar(randomUUID(), 'corte');
    }

    if (fases.has('busqueda')) {
      await medir('GET_busqueda_lexica_fria', 1, () => pedir(url, '/busqueda?q=BENCH-000001&tipo=intervencion', lectura));
      await medir('GET_busqueda_lexica_caliente', ligeras, (i) => pedir(url,
        `/busqueda?q=BENCH-${String(i + 1).padStart(6, '0')}&tipo=intervencion`, lectura));
    }

    if (fases.has('cumplimiento')) {
      await medir('GET_exportar_xlsx', pesadas, async () => {
        const xlsx = await pedir(url, `/v2/exportar?${rango}`, lectura, 200, true);
        if (new DataView(xlsx).getUint32(0) !== 0x504b0304) throw new Error('La exportación no devolvió un XLSX.');
      });
      // El corte se fija antes de los POST. Fuerza la consulta histórica aun cuando coincidan sus resultados.
      await medir('GET_indicadores_corte_historico', pesadas, () => pedir(url, `/v2/indicadores?${rango}&corte=${fixture.eventos}`, lectura));
    }

    if (fases.has('importacion')) {
      const prepararMs = [];
      const aplicarMs = [];
      for (let i = 0; i < pesadas; i++) {
        const id = randomUUID();
        const form = new FormData();
        form.set('archivo', await excel(i), 'bench-5000.xlsx');
        form.set('versionPlantilla', '1');
        form.set('id', id);
        const inicioPreparar = performance.now();
        const informe = await pedir(url, '/v2/importaciones', { method: 'POST', headers, body: form }, 201);
        prepararMs.push(performance.now() - inicioPreparar);
        if (informe.resumen.validas !== 4999) throw new Error(`Se esperaban 4999 planes aptos: ${JSON.stringify(informe.resumen)}`);
        const inicioAplicar = performance.now();
        const recibo = await pedir(url, `/v2/importaciones/${id}/aplicar`, {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: informe.revision }),
        });
        aplicarMs.push(performance.now() - inicioAplicar);
        if (recibo.filasAplicadas !== 4999) throw new Error('No se aplicaron los 4999 planes.');
        console.error(`Importación ${i + 1}/${pesadas} aplicada`);
      }
      resultados.POST_importar_preparar_5000 = percentiles(prepararMs);
      resultados.POST_importar_aplicar_5000 = percentiles(aplicarMs);
    }
  } finally {
    medirRecursos();
    await detener();
  }
  // Una nueva conexión consolida el WAL si el proceso finalizó con transacciones confirmadas pendientes de checkpoint.
  const db = new Database(base, { fileMustExist: true });
  let sqlite;
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    sqlite = db.prepare('SELECT sqlite_version()').pluck().get();
  } finally {
    db.close();
  }
  console.log(JSON.stringify({
    ref: execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim(),
    cambiosLocales: Boolean(execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8' }).trim()),
    utc: new Date().toISOString(), node: process.version, sqlite,
    synchronousSolicitado: process.env.SQLITE_SYNCHRONOUS === 'NORMAL' ? 'NORMAL' : 'FULL',
    host: { cpu: cpus()[0]?.model, cpus: cpus().length, ramBytes: totalmem() },
    fixture, fases: [...fases], transporte: 'HTTP loopback, secuencial, descarga completa', busqueda: 'léxica, sin modelo',
    milisegundos: resultados,
    bytes: { baseInicial: bytes(origen), baseFinal: bytes(base), walMaximoMuestreado: walMaximo,
      picoRssApi: maxRssApi * 1024, picoRssApiConDescendientes: maxRssConHijos * 1024, picoRssBanco: maxRssBanco },
  }, null, 2));
} finally {
  clearInterval(muestreo);
  await detener();
  rmSync(temporal, { recursive: true });
}
