import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  rmSync, statSync, statfsSync, writeFileSync,
} from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import Database from 'better-sqlite3';
import { medirFlujo, medirImportacion, medirReconexion } from './escenarios.mjs';

const RAIZ = '/var/tmp/COMPUFEST';
const RAIZ_FIXTURE = join(RAIZ, 'BACKEND-ESCALA');
const RAIZ_SALIDA = join(RAIZ, 'BACKEND-CARGA');
const MiB = 1024 ** 2;
const ESCENARIOS = ['sse-50', 'sse-200', 'sse-500', 'reconexion', 'importacion'];
const { values } = parseArgs({ options: {
  fixture: { type: 'string', default: RAIZ_FIXTURE },
  salida: { type: 'string', default: RAIZ_SALIDA },
  temporal: { type: 'string', default: RAIZ_SALIDA },
  segundos: { type: 'string', default: '20' },
  fases: { type: 'string', default: ESCENARIOS.join(',') },
} });
const fases = [...new Set(values.fases.split(','))];
const segundos = Number(values.segundos);
assert(Number.isInteger(segundos) && segundos >= 2 && segundos <= 60 && segundos % 2 === 0,
  'Usa entre 2 y 60 segundos por fase, en incrementos de dos.');
assert(fases.every((fase) => ESCENARIOS.includes(fase)), 'Fase desconocida.');

function directorio(ruta, recomendado, alternativo) {
  const absoluta = resolve(ruta);
  assert(absoluta === recomendado || absoluta.startsWith(`${recomendado}/`) || absoluta === alternativo,
    `Usa un directorio dentro de ${recomendado}${alternativo ? ` o ${alternativo}` : ''}.`);
  mkdirSync(absoluta, { recursive: true, mode: 0o700 });
  assert.equal(realpathSync(absoluta), absoluta, 'Usa directorios sin enlaces simbólicos.');
  return absoluta;
}

function directorioSalida(ruta) {
  const absoluta = resolve(ruta);
  const arboles = execFileSync('git', ['worktree', 'list', '--porcelain', '-z'], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)), encoding: 'utf8',
  }).split('\0').filter((campo) => campo.startsWith('worktree ')).map((campo) => campo.slice(9));
  assert(!arboles.some((arbol) => absoluta === arbol || absoluta.startsWith(`${arbol}/`)),
    'Usa --salida fuera de los árboles de trabajo del repositorio.');
  let existente = absoluta;
  while (!lstatSync(existente, { throwIfNoEntry: false })) existente = dirname(existente);
  assert.equal(realpathSync(existente), existente, 'Usa directorios sin enlaces simbólicos.');
  mkdirSync(absoluta, { recursive: true, mode: 0o700 });
  return absoluta;
}

function bytes(ruta) {
  return statSync(ruta, { throwIfNoEntry: false })?.size ?? 0;
}

const fuente = directorio(values.fixture, RAIZ_FIXTURE);
const salida = mkdtempSync(join(directorioSalida(values.salida), 'carga-'));
const temporal = directorio(values.temporal, RAIZ_SALIDA, '/dev/shm');
const original = join(fuente, 'sintetico.db');
const manifiesto = join(fuente, 'sintetico.json');
for (const archivo of [original, manifiesto]) assert(lstatSync(archivo).isFile(), 'Usa archivos sintéticos regulares.');
const fixture = JSON.parse(readFileSync(manifiesto, 'utf8'));
assert(fixture.sintetico === true && fixture.formato === 1 && fixture.noches === 365 &&
  fixture.porNoche === 300 && fixture.intervenciones === 109500, 'Se requiere el fixture sintético de un año (365 × 300).');
assert.equal(bytes(`${original}-wal`), 0, 'La base sintética de origen debe estar consolidada.');

const ticks = Number(execFileSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }));
const apiCwd = fileURLToPath(new URL('../../../apps/api/', import.meta.url));
const resultado = {
  ref: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: apiCwd, encoding: 'utf8' }).trim(),
  cambiosLocales: Boolean(execFileSync('git', ['status', '--porcelain'], { cwd: apiCwd, encoding: 'utf8' }).trim()),
  utc: new Date().toISOString(), node: process.version, host: { cpu: cpus()[0]?.model, cpus: cpus().length, ramBytes: totalmem() },
  fixture, bytesFixture: bytes(original), almacenamiento: execFileSync('stat', ['-f', '-c', '%T', temporal], { encoding: 'utf8' }).trim(),
  synchronous: 'FULL', fases: {},
};
console.error(`Resultados crudos en ${salida}`);

function recursosProceso(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const campos = stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/);
    const ticksCpu = campos.slice(11, 15).reduce((total, t) => total + Number(t), 0);
    const estado = readFileSync(`/proc/${pid}/status`, 'utf8');
    const rss = Number(/^VmRSS:\s+(\d+)/m.exec(estado)?.[1] ?? 0) * 1024;
    const descendientes = readFileSync(`/proc/${pid}/task/${pid}/children`, 'ascii').trim().split(/\s+/).filter(Boolean);
    const propios = { cpuMs: ticksCpu * 1000 / ticks, rss, fds: readdirSync(`/proc/${pid}/fd`).length };
    for (const hijo of descendientes.map(recursosProceso)) {
      propios.cpuMs += hijo.cpuMs;
      propios.rss += hijo.rss;
      propios.fds += hijo.fds;
    }
    return propios;
  } catch (error) {
    if (!['ENOENT', 'ESRCH'].includes(error.code)) throw error;
    return { cpuMs: 0, rss: 0, fds: 0 };
  }
}

async function arrancar(hijo) {
  const lineas = createInterface({ input: hijo.stdout });
  const plazo = setTimeout(() => hijo.kill('SIGKILL'), 90_000);
  try {
    for await (const linea of lineas) {
      const puerto = /API local en http:\/\/localhost:(\d+)/.exec(linea)?.[1];
      if (puerto) return `http://127.0.0.1:${puerto}`;
    }
    throw new Error('La API terminó antes de escuchar.');
  } finally {
    clearTimeout(plazo);
    lineas.close();
    hijo.stdout.resume();
  }
}

const crudos = (fase, contenido) => writeFileSync(join(salida, `${fase}.json.gz`),
  gzipSync(JSON.stringify(contenido)), { mode: 0o600 });
const guardarResumen = () => writeFileSync(join(salida, 'resumen.json'),
  `${JSON.stringify(resultado, null, 2)}\n`, { mode: 0o600 });

const infoDisco = statfsSync(temporal);
assert(infoDisco.bavail * infoDisco.bsize > bytes(original) + 256 * MiB,
  'La copia requiere el tamaño del fixture más 256 MiB disponibles. Elige un volumen con espacio.');
const carpeta = mkdtempSync(join(temporal, 'pilas-carga-'));
const base = join(carpeta, 'sintetico.db');
let hijo;
let db;
let muestreo;
let topeRss = false;

function muestra() {
  const api = recursosProceso(hijo.pid);
  const banco = process.memoryUsage.rss();
  if (api.rss + banco >= 1400 * MiB) {
    topeRss = true;
    hijo.kill('SIGKILL');
  }
  return { t: performance.now(), api, bancoRss: banco, wal: bytes(`${base}-wal`) };
}

function resumenRecursos(muestras) {
  const primero = muestras[0];
  const ultimo = muestras.at(-1);
  return {
    muestras: muestras.length,
    cpuApiMs: ultimo.api.cpuMs - primero.api.cpuMs,
    cpuApiPorcentajeUnNucleo: 100 * (ultimo.api.cpuMs - primero.api.cpuMs) / (ultimo.t - primero.t),
    rssApiMax: Math.max(...muestras.map((m) => m.api.rss)),
    rssTotalMax: Math.max(...muestras.map((m) => m.api.rss + m.bancoRss)),
    walMax: Math.max(...muestras.map((m) => m.wal)),
    fdsApiMax: Math.max(...muestras.map((m) => m.api.fds)),
  };
}

try {
  copyFileSync(original, base, constants.COPYFILE_FICLONE);
  const semilla = new Database(base, { fileMustExist: true });
  try {
    const total = semilla.prepare('SELECT MAX(seq) FROM eventos_v2').pluck().get();
    assert.equal(total, fixture.eventos, 'El registro sintético y el manifiesto deben coincidir.');
    resultado.sqlite = semilla.prepare('SELECT sqlite_version()').pluck().get();
  } finally {
    semilla.close();
  }

  hijo = spawn(process.execPath, ['--max-old-space-size=768', '--import', 'tsx', 'src/server.ts'], {
    cwd: apiCwd, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, PORT: '0', SQLITE_SYNCHRONOUS: 'FULL', SSE_MAX_CONEXIONES: '500',
      DATABASE_PATH: base, API_SEMILLA_SINTETICA: '0', EVIDENCIAS_DIR: join(carpeta, 'evidencias'),
      MODELO_DIR: join(carpeta, 'sin-modelo'), IMPORTACION_CONFIG_JSON: '{}', TMPDIR: carpeta },
  });
  const arranque = [muestra()];
  muestreo = setInterval(() => arranque.push(muestra()), 100);
  const url = await arrancar(hijo);
  clearInterval(muestreo);
  arranque.push(muestra());
  resultado.arranque = resumenRecursos(arranque);
  crudos('arranque', arranque);

  db = new Database(base, { fileMustExist: true });
  const roles = ['supervisor', 'mantenedor'];
  const empresa = 'empresa sintética 1';
  const actores = Array.from({ length: 500 }, (_, i) => ({
    id: `carga-sintetico-${i}`, rol: roles[i % 2], empresa: i % 2 ? empresa : null,
  }));
  const sembrar = db.prepare('INSERT INTO actores_v2 (id, rol, empresa_clave) VALUES (?, ?, ?)');
  db.transaction(() => {
    for (const actor of actores) sembrar.run(actor.id, actor.rol, actor.empresa);
  }).immediate();
  db.pragma('query_only = ON');
  const metadatos = db.prepare('SELECT clave, valor FROM meta_v2').all();
  const meta = Object.fromEntries(metadatos.map(({ clave, valor }) => [clave, valor]));
  const headers = (actor) => ({
    'X-Actor-Id': actor, 'X-Servidor-Id': meta.servidorId, 'X-Revision-Permisos': meta.revisionPermisos,
  });
  const maximo = db.prepare('SELECT CAST(MAX(seq) AS TEXT) FROM eventos_v2').pluck();
  const eventos = db.prepare(`
    SELECT CAST(e.seq AS TEXT) AS seq, e.id, i.empresa_clave AS empresa
    FROM eventos_v2 e JOIN identidades_v2 i ON e.intervencion_id = i.id
    WHERE e.seq > ? ORDER BY e.seq
  `);
  async function api(ruta, opciones) {
    const response = await fetch(new URL(ruta, url), { ...opciones, signal: AbortSignal.timeout(30_000) });
    const texto = await response.text();
    return { estado: response.status, cuerpo: JSON.parse(texto), bytes: Buffer.byteLength(texto) };
  }
  const contexto = {
    api, url, fixture, corte: () => maximo.get(), eventosDesde: (seq) => eventos.all(BigInt(seq)),
    escritores: [headers('supervisor'), headers(actores[0].id)],
    lectores: actores.map((actor) => ({ empresa: actor.empresa, headers: headers(actor.id) })),
  };
  const ejecutar = {
    'sse-50': (datos) => medirFlujo(contexto, 50, 10, segundos, datos),
    'sse-200': (datos) => medirFlujo(contexto, 200, 25, segundos, datos),
    'sse-500': (datos) => medirFlujo(contexto, 500, 50, segundos, datos),
    reconexion: (datos) => medirReconexion(contexto, datos),
    importacion: (datos) => medirImportacion(contexto, datos),
  };
  assert.equal((await api('/salud')).estado, 200);
  for (const fase of fases) {
    const datos = { recursos: [muestra()] };
    muestreo = setInterval(() => datos.recursos.push(muestra()), 100);
    try {
      await ejecutar[fase](datos);
    } catch (error) {
      datos.error = error.message;
      process.exitCode = 1;
    } finally {
      clearInterval(muestreo);
      datos.recursos.push(muestra());
      resultado.fases[fase] = { ...datos.resumen, error: datos.error, recursos: resumenRecursos(datos.recursos) };
      crudos(fase, datos);
      guardarResumen();
      console.error(`${fase}: ${JSON.stringify(resultado.fases[fase])}`);
    }
    if (topeRss || hijo.exitCode !== null || hijo.signalCode) throw new Error('La API terminó durante el banco.');
  }
} finally {
  clearInterval(muestreo);
  db?.close();
  if (hijo?.pid && hijo.exitCode === null && !hijo.signalCode) {
    const cerrado = once(hijo, 'exit');
    hijo.kill();
    await cerrado;
  }
  rmSync(carpeta, { recursive: true });
  resultado.topeRss = topeRss;
  guardarResumen();
}
