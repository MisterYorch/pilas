import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { get as getHttp } from 'node:http';
import { get as getHttps } from 'node:https';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  ARCHIVO_PID, PREFIJO_RONDA, dentroDe, elegirModo, exigirPuertoLibre, explicar, leerAntecedentes, limpiarRondas,
  prepararTls, puerto, raiz, raizModelo, redHotspot,
} from './sala-laptop-comun.mjs';

const api = join(raiz, 'apps', 'api');
const web = join(raiz, 'apps', 'web');
const resolverWeb = createRequire(join(web, 'package.json'));
const uso = `Uso:
  node scripts/sala-laptop.mjs --ip IP_DEL_HOTSPOT --tls CARPETA --vacia --noche AAAA-MM-DD --empresa "Nombre"
  node scripts/sala-laptop.mjs --ip IP_DEL_HOTSPOT --tls CARPETA --lote ARCHIVO_O_CARPETA --noche AAAA-MM-DD --empresa "Nombre"
  node scripts/sala-laptop.mjs --local [--sintetica]
  node scripts/sala-laptop.mjs --limpiar [--datos CARPETA]
Modos: --vacia (base vacía para importar en vivo), --lote (Excel ya cargado), --sintetica (datos inventados; por defecto).
Opciones: --datos CARPETA (dónde vive la ronda; por defecto el temporal del sistema), --api-port 19151, --web-port 15151.
Historial (cualquier modo): --modelo-dir CARPETA (contiene Xenova/multilingual-e5-small; solo se lee)
  --antecedentes ARCHIVO.json (privado, fuera del repo: lista de { id, titulo, descripcion, referencia, tipo }).
  Se cargan en la base de la ronda antes de «Sala lista» y se borran con ella.
API para agentes (cualquier modo): --ia enciende Más → API y MCP en /api/mcp de esta sala, con clave.
  Úsala solo con un agente en cuenta Team si la sala tiene datos reales.
CARPETA de TLS contiene rootCA.pem y rootCA-key.pem (la CA de mkcert). Si lan.pem falta o no sirve para la IP,
el lanzador lo reemite con esa misma CA. --local usa HTTP solo en esta laptop.`;

// Una ventana cerrada no debe tumbar el lanzador antes de limpiar.
for (const flujo of [process.stdout, process.stderr]) flujo.on('error', () => {});

async function buscarLibro(ruta) {
  if (!ruta) throw new Error('--lote requiere la ruta de un archivo .xlsx o de su carpeta.');
  let libro;
  try {
    libro = await realpath(ruta);
    if ((await stat(libro)).isDirectory()) libro = await realpath(join(libro, 'lote-corregido.xlsx'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(`No encuentro el lote en «${ruta}». Si es una carpeta, debe tener lote-corregido.xlsx.`, { cause: error });
    }
    throw new Error(`No puedo leer el lote «${ruta}»: ${explicar(error)}`, { cause: error });
  }
  if (!(await stat(libro)).isFile() || extname(libro).toLowerCase() !== '.xlsx') {
    throw new Error('--lote requiere un .xlsx o una carpeta con lote-corregido.xlsx.');
  }
  const repo = await realpath(raiz);
  if (dentroDe(libro, repo) && !dentroDe(libro, join(repo, 'fixtures', 'sinteticos'))) {
    throw new Error('Guarda el lote privado fuera del repositorio.');
  }
  return libro;
}

async function carpetaDeRondas(datos) {
  let base;
  if (datos === undefined) {
    base = await realpath(tmpdir());
  } else {
    if (!datos) throw new Error('--datos requiere una carpeta.');
    await mkdir(datos, { recursive: true });
    base = await realpath(datos);
  }
  if (dentroDe(base, await realpath(raiz))) {
    throw new Error(datos === undefined ? 'El directorio temporal debe estar fuera del repositorio.' : 'Pon --datos fuera del repositorio.');
  }
  return base;
}

function obtener(url, ca, signal) {
  return new Promise((resolve, reject) => {
    const get = url.startsWith('https:') ? getHttps : getHttp;
    const peticion = get(url, { ca, signal, agent: false }, (respuesta) => {
      respuesta.setEncoding('utf8');
      let texto = '';
      respuesta.on('data', (bloque) => { texto += bloque; });
      respuesta.once('end', () => resolve({ estado: respuesta.statusCode, texto }));
      respuesta.once('error', reject);
    });
    peticion.setTimeout(1000, () => peticion.destroy(new Error('Respuesta local agotada.')));
    peticion.once('error', reject);
  });
}

async function esperarRespuesta(url, comprobar, signal, ca) {
  const limite = performance.now() + 30_000;
  let detalle;
  do {
    signal.throwIfAborted();
    try {
      const { estado, texto } = await obtener(url, ca, signal);
      if (estado === 200 && comprobar(texto)) return;
      detalle = `respondió HTTP ${estado}`;
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      detalle = explicar(error);
    }
    await esperar(150, undefined, { signal });
  } while (performance.now() < limite);
  throw new Error(`No respondió ${url} en 30 s: ${detalle}`);
}

/** Mete el historial privado en la base de esta ronda. La API lo lee en cada búsqueda. */
function cargarAntecedentes(baseDatos, antecedentes) {
  const Database = createRequire(join(api, 'package.json'))('better-sqlite3');
  const db = new Database(baseDatos, { fileMustExist: true, timeout: 5000 });
  try {
    const poner = db.prepare(`
      INSERT INTO antecedentes_busqueda (tipo, id, titulo, descripcion, referencia, empresa_clave)
      VALUES (@tipo, @id, @titulo, @descripcion, @referencia, NULL)
      ON CONFLICT (tipo, id) DO UPDATE SET titulo = excluded.titulo, descripcion = excluded.descripcion,
        referencia = excluded.referencia, empresa_clave = NULL`);
    db.transaction(() => { for (const antecedente of antecedentes) poner.run(antecedente); })();
    const existe = db.prepare('SELECT 1 FROM antecedentes_busqueda WHERE tipo = ? AND id = ? AND empresa_clave IS NULL');
    if (!antecedentes.every(({ tipo, id }) => existe.get(tipo, id))) throw new Error('quedaron antecedentes sin guardar');
  } catch (error) {
    throw new Error(`No pude cargar los antecedentes en la base de la ronda: ${explicar(error)}`, { cause: error });
  } finally {
    db.close();
  }
}

/** Antes de «Sala lista»: la búsqueda responde y, con --modelo-dir, lo hace en modo semántico sin red. */
async function comprobarBusqueda(origenApi, antecedentes, modeloDir, signal) {
  const primero = antecedentes?.[0];
  const parametros = new URLSearchParams({ q: primero?.titulo ?? 'falla en el equipo', limite: '1' });
  if (primero) parametros.set('tipo', primero.tipo);
  let respuesta;
  try {
    const peticion = await fetch(`${origenApi}/busqueda?${parametros}`, {
      headers: { 'X-Actor-Id': 'supervisor' }, signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
    });
    respuesta = { estado: peticion.status, cuerpo: await peticion.json().catch(() => ({})) };
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    throw new Error(`La búsqueda local no respondió en 120 s: ${explicar(error)}`, { cause: error });
  }
  const { estado, cuerpo } = respuesta;
  if (estado !== 200) throw new Error(`La búsqueda local respondió HTTP ${estado}. Revisa --antecedentes y --modelo-dir.`);
  if (cuerpo.parcial) throw new Error('La búsqueda local quedó parcial: hay demasiados documentos. Reduce el archivo de antecedentes.');
  if (primero && !(cuerpo.resultados?.length > 0)) throw new Error('La búsqueda no encontró los antecedentes cargados.');
  const n = antecedentes ? `Historial cargado: ${antecedentes.length} antecedentes. ` : '';
  if (!modeloDir) {
    console.log(`${n}Sin --modelo-dir: búsqueda por palabras.`);
    return;
  }
  if (cuerpo.modo !== 'semantico' || (primero && !(cuerpo.resultados[0].puntaje > 0))) {
    throw new Error(`El modelo de --modelo-dir no respondió en modo semántico (respondió «${cuerpo.modo ?? 'nada'}»). Copia otra vez la carpeta del modelo.`);
  }
  console.log(`${n}Búsqueda semántica local verificada.`);
}

async function iniciar(valores) {
  const inicio = performance.now();
  const modo = elegirModo(valores);
  const apiPort = puerto(valores['api-port'], '--api-port');
  const webPort = puerto(valores['web-port'], '--web-port');
  if (apiPort === webPort) throw new Error('La API y la web requieren puertos distintos.');
  if (valores.local && (valores.ip !== undefined || valores.tls !== undefined)) {
    throw new Error('--local usa solo esta laptop. Para el hotspot usa --ip y --tls.');
  }
  if (!valores.local && valores.ip === undefined) {
    throw new Error('Indica --ip IP_DEL_HOTSPOT y --tls CARPETA para el teléfono, o --local para usar solo la laptop.');
  }
  const ip = valores.local ? '127.0.0.1' : valores.ip;
  const red = valores.local ? undefined : redHotspot(ip);
  const tls = valores.local ? undefined : await prepararTls(valores.tls, ip);
  const origen = `${tls ? 'https' : 'http'}://${ip}:${webPort}`;
  const origenApi = `http://127.0.0.1:${apiPort}`;
  const libro = modo === 'lote' ? await buscarLibro(valores.lote) : undefined;
  const modeloDir = valores['modelo-dir'] === undefined ? undefined : await raizModelo(valores['modelo-dir']);
  const antecedentes = valores.antecedentes === undefined ? undefined : await leerAntecedentes(valores.antecedentes);
  await Promise.all(['index.html', 'sw.js'].map((archivo) => access(join(web, 'dist', archivo))))
    .catch(() => { throw new Error('Falta la web compilada. Ejecuta npm ci y npm run build durante la preparación.'); });
  let vite, renderANSI;
  try {
    vite = join(dirname(resolverWeb.resolve('vite/package.json')), 'bin', 'vite.js');
    ({ renderANSI } = resolverWeb('uqr'));
  } catch {
    throw new Error('Faltan dependencias. Ejecuta npm ci durante la preparación.');
  }
  const host = red ? '0.0.0.0' : ip;
  await exigirPuertoLibre(apiPort, '127.0.0.1', '--api-port');
  await exigirPuertoLibre(webPort, host, '--web-port');

  const base = await carpetaDeRondas(valores.datos);
  if (process.platform !== 'win32') process.umask(0o077);
  const restos = await limpiarRondas(base);
  if (restos) console.log(`Borré ${restos} ronda(s) anterior(es) que quedaron sin cerrar.`);
  const ronda = await mkdtemp(join(base, PREFIJO_RONDA));
  await writeFile(join(ronda, ARCHIVO_PID), String(process.pid));
  const temporalHijos = join(ronda, 'tmp');
  await mkdir(temporalHijos);
  const control = new AbortController();
  const signal = control.signal;
  const procesos = [];
  const entorno = Object.fromEntries(Object.entries(process.env).filter(([nombre]) =>
    /^(path|pathext|systemroot|systemdrive|windir|comspec|home|userprofile|localappdata|appdata)$/i.test(nombre)));
  // Todo lo que los procesos hijos escriban en su temporal queda dentro de la ronda y se borra con ella.
  Object.assign(entorno, { TMPDIR: temporalHijos, TEMP: temporalHijos, TMP: temporalHijos });
  let salidaSolicitada = false;
  const codigos = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129, SIGBREAK: 131 };
  const cerrar = (senal) => {
    if (salidaSolicitada) return;
    salidaSolicitada = true;
    process.exitCode = codigos[senal] ?? 1;
    control.abort(new Error('Sala detenida.'));
  };
  for (const senal of Object.keys(codigos)) process.on(senal, cerrar);

  function ejecutar(nombre, args, cwd, extras, { servicio = false, privado = false } = {}) {
    signal.throwIfAborted();
    const hijo = spawn(process.execPath, args, {
      cwd, env: { ...entorno, ...extras }, windowsHide: true, signal,
      stdio: ['ignore', 'pipe', privado ? 'pipe' : 'inherit'],
    });
    // Las direcciones localhost que imprimen la API y Vite no sirven al teléfono: solo vale la línea «Abre …».
    if (servicio) {
      hijo.stdout.setEncoding('utf8').on('data', (bloque) => {
        const visible = bloque.split('\n').filter((linea) => !/localhost|127\.0\.0\.1/.test(linea)).join('\n');
        if (visible.trim()) process.stdout.write(visible);
      });
    }
    let salida = '';
    let errores = '';
    let fallo;
    const proceso = { hijo, activo: true };
    if (!servicio) hijo.stdout.setEncoding('utf8').on('data', (bloque) => { salida += bloque; });
    hijo.stderr?.setEncoding('utf8').on('data', (bloque) => { errores += bloque; });
    hijo.once('error', (error) => { fallo = error; });
    proceso.fin = new Promise((resolve) => hijo.once('close', (codigo) => {
      proceso.activo = false;
      const error = fallo ?? new Error(`${nombre} terminó${codigo === null ? '.' : ` con código ${codigo}.`}`);
      // En Windows, Ctrl+C llega a la vez a los hijos: espera un momento a que la señal propia gane.
      if (servicio && !signal.aborted) setTimeout(() => { if (!signal.aborted) control.abort(error); }, 400);
      resolve({ error, codigo, salida, errores });
    }));
    procesos.push(proceso);
    return proceso.fin;
  }

  try {
    let baseDatos = join(ronda, 'pilas.db');
    let evidencias = join(ronda, 'evidencias');
    let noche = valores.noche;
    if (modo === 'sintetica') {
      const args = [join(raiz, 'scripts', 'demo-sintetica.mjs'), '--salida', ronda];
      if (noche !== undefined) args.push('--ahora', `${noche}T21:00:00-05:00`);
      const resultado = await ejecutar('Demo sintética', args, raiz);
      if (resultado.codigo !== 0) throw resultado.error;
      ({ base: baseDatos, evidencias, noche } = JSON.parse(await readFile(resultado.salida.trim(), 'utf8')));
    } else {
      await mkdir(evidencias);
    }

    const instancia = randomUUID();
    ejecutar('API', ['--import', 'tsx', 'src/server.ts'], api, {
      PORT: String(apiPort), DATABASE_PATH: baseDatos, EVIDENCIAS_DIR: evidencias,
      PILAS_API_INSTANCIA: instancia, PILAS_SESION_SIMULADA: '1', API_SEMILLA_SINTETICA: '0',
      MODELO_DIR: modeloDir ?? join(ronda, 'sin-modelo'), HF_HUB_OFFLINE: '1',
      PILAS_NOCHE_DEMO: noche ?? '', PILAS_EMPRESA_MANTENEDOR: valores.empresa ?? '',
      IMPORTACION_CONFIG_JSON: process.env.IMPORTACION_CONFIG_JSON ?? '',
      // --ia enciende la API para agentes (MCP con clave) en modo ensayo: la clave pertenece al rol simulado.
      PILAS_IA_ENSAYO: valores.ia ? '1' : '',
    }, { servicio: true });
    const esApi = (texto) => JSON.parse(texto).instancia === instancia;
    await esperarRespuesta(`${origenApi}/salud`, esApi, signal);
    if (libro) {
      const carga = await ejecutar('Carga del lote', [join(raiz, 'scripts', 'cargar.mjs'), libro], raiz,
        { PORT: String(apiPort) }, { privado: true });
      if (carga.codigo !== 0) {
        throw new Error(`Falló la carga del lote: ${carga.errores.trim() || 'sin detalle'}. Comprueba el formato y las filas del libro.`);
      }
      let cifras = '';
      try {
        const recibo = JSON.parse(carga.salida.trim().split('\n').at(-1));
        cifras = ` ${recibo.filasAplicadas} filas nuevas, ${recibo.filasSinCambio} sin cambio, ${recibo.filasInvalidas} con error.`;
      } catch { /* el recibo es opcional para el arranque */ }
      console.log(`Lote aplicado.${cifras}`);
    }
    if (antecedentes) cargarAntecedentes(baseDatos, antecedentes);
    if (antecedentes || modeloDir) await comprobarBusqueda(origenApi, antecedentes, modeloDir, signal);

    ejecutar('Web', [vite, 'preview', '--host', host, '--port', String(webPort), '--strictPort', '--logLevel', 'warn'], web, {
      API_PORT: String(apiPort), PILAS_DEMO_ORIGEN: origen,
      ...(red && { PILAS_DEMO_RED: red, TLS_CERT: tls.cert, TLS_KEY: tls.key }),
    }, { servicio: true });
    await esperarRespuesta(`${origen}/api/salud`, esApi, signal, tls?.ca);
    await esperarRespuesta(`${origen}/`, (texto) => texto.includes('<html'), signal, tls?.ca);
    console.log(`Sala lista en ${((performance.now() - inicio) / 1000).toFixed(2)} s.`);
    const explicacion = {
      vacia: 'Base vacía: en la laptop, Supervisor → Importar → lote-con-error.xlsx, luego lote-corregido.xlsx → Aplicar.',
      lote: 'Lote ya cargado: no lo importes otra vez (saldría «Sin cambios»).',
      sintetica: 'Datos inventados (demo sintética).',
    };
    console.log(explicacion[modo]);
    console.log(`Abre ${origen}/${red ? ' en la laptop y el teléfono.' : ' en la laptop.'}`);
    // Espacios ASCII en lugar del espacio ancho de uqr: la consola clásica de Windows no lo dibuja bien.
    if (red) console.log(renderANSI(`${origen}/`, { border: 4 }).replaceAll('\u3000', '  '));
    console.log('Ctrl+C para detener. Al detener se borra la base de esta ronda.');
    if (!signal.aborted) await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
    signal.throwIfAborted();
  } catch (error) {
    if (!salidaSolicitada) {
      throw new Error(explicar(signal.reason ?? error), { cause: error });
    }
  } finally {
    for (const proceso of procesos.toReversed()) {
      if (proceso.activo) proceso.hijo.kill('SIGTERM');
    }
    const terminados = Promise.all(procesos.map(({ fin }) => fin));
    await Promise.race([terminados, esperar(3000, undefined, { ref: false })]);
    for (const proceso of procesos) {
      if (proceso.activo) proceso.hijo.kill('SIGKILL');
    }
    await terminados;
    await rm(ronda, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    for (const senal of Object.keys(codigos)) process.off(senal, cerrar);
  }
}

try {
  const { values } = parseArgs({ options: {
    help: { type: 'boolean', short: 'h' }, local: { type: 'boolean' }, ip: { type: 'string' },
    tls: { type: 'string' }, lote: { type: 'string' }, sintetica: { type: 'boolean' }, vacia: { type: 'boolean' },
    noche: { type: 'string' }, empresa: { type: 'string' }, datos: { type: 'string' }, limpiar: { type: 'boolean' },
    'modelo-dir': { type: 'string' }, antecedentes: { type: 'string' }, ia: { type: 'boolean' },
    'api-port': { type: 'string', default: '19151' }, 'web-port': { type: 'string', default: '15151' },
  } });
  if (values.help) {
    console.log(uso);
  } else if (values.limpiar) {
    const borradas = await limpiarRondas(await carpetaDeRondas(values.datos), { ahora: Infinity });
    console.log(`Rondas borradas: ${borradas}. Las de una sala abierta se conservan.`);
  } else {
    await iniciar(values);
  }
} catch (error) {
  const texto = error?.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' || error?.code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE'
    ? `Opción no válida. ${error.message.split('.')[0]}.\n${uso}` : error.message;
  console.error(`Sala: ${texto}`);
  process.exitCode = 1;
}
