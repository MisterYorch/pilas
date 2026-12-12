// Piezas comunes del lanzador de sala (sala-laptop.mjs) y de su verificación previa.
// Solo Node 22, sin paquetes nuevos. Todos los mensajes al propietario van en español.
import { spawn } from 'node:child_process';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { constants } from 'node:fs';
import { access, readFile, readdir, realpath, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const raiz = fileURLToPath(new URL('../', import.meta.url));
export const PREFIJO_RONDA = 'pilas-sala-';
export const ARCHIVO_PID = 'sala.pid';

export function dentroDe(ruta, carpeta) {
  const desde = relative(carpeta, ruta);
  return !isAbsolute(desde) && desde.split(/[\\/]/)[0] !== '..';
}

export async function existe(ruta) {
  try {
    await access(ruta, constants.R_OK);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}

export function puerto(valor, opcion) {
  const numero = Number(valor);
  if (!/^\d+$/.test(String(valor)) || numero < 1 || numero > 65535) {
    throw new Error(`${opcion} requiere un puerto entre 1 y 65535.`);
  }
  return numero;
}

export function validarNoche(noche) {
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(noche ?? '') ? new Date(`${noche}T12:00:00Z`) : undefined;
  if (!fecha || Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== noche) {
    throw new Error(`--noche requiere una fecha real con el formato AAAA-MM-DD, por ejemplo 2026-12-11. Recibí «${noche ?? ''}».`);
  }
  return noche;
}

/** Modo de datos de la ronda: vacia (importar en vivo), lote (Excel precargado) o sintetica. */
export function elegirModo(valores) {
  const pedidos = ['vacia', 'lote', 'sintetica'].filter((modo) => valores[modo] !== undefined && valores[modo] !== false);
  if (pedidos.length > 1) throw new Error('Elige un solo modo: --vacia, --lote o --sintetica.');
  const modo = pedidos[0] ?? 'sintetica';
  if (modo !== 'sintetica') {
    if (valores.noche === undefined || !valores.empresa?.trim()) {
      throw new Error(`Con --${modo} indica la noche y la empresa del Excel: --noche AAAA-MM-DD --empresa "Nombre".`);
    }
  }
  if (valores.noche !== undefined) validarNoche(valores.noche);
  return modo;
}

export function ipv4Activas() {
  return Object.entries(networkInterfaces()).flatMap(([nombre, entradas]) =>
    (entradas ?? []).filter(({ family, internal }) => family === 'IPv4' && !internal)
      .map((entrada) => ({ nombre, ...entrada })));
}

export function redHotspot(ip) {
  const interfaces = ipv4Activas();
  const interfaz = interfaces.find((entrada) => entrada.address === ip);
  const prefijoPrivado = ip?.startsWith('10.') ? 8 : ip?.startsWith('192.168.') ? 16
    : /^172\.(1[6-9]|2\d|3[01])\./.test(ip ?? '') ? 12 : Infinity;
  if (!interfaz?.cidr || Number(interfaz.cidr.split('/')[1]) < prefijoPrivado) {
    const opciones = interfaces.map(({ nombre, address }) => `${address} (${nombre})`);
    throw new Error(`Enciende el hotspot e indica su IPv4 privada con --ip. En Windows suele ser 192.168.137.1. IPv4 activas: ${opciones.join(', ') || 'ninguna'}.`);
  }
  return interfaz.cidr;
}

/** Traduce los errores técnicos más comunes a una causa y un arreglo en español. */
export function explicar(error) {
  const codigo = error?.code ?? error?.cause?.code;
  const texto = String(error?.message ?? error ?? '');
  const causas = {
    ECONNREFUSED: 'nadie escucha todavía en ese puerto',
    ECONNRESET: 'la conexión se cortó',
    EADDRINUSE: 'el puerto ya está ocupado por otro programa (¿otra sala abierta?)',
    EACCES: 'el sistema no da permiso para usar ese puerto o archivo',
    EADDRNOTAVAIL: 'esa IP ya no está en ninguna interfaz (¿se apagó el hotspot?)',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'lan.pem no está firmado por rootCA.pem de la carpeta TLS',
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'lan.pem no está firmado por rootCA.pem de la carpeta TLS',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'lan.pem no viene de la CA de la carpeta TLS',
    SELF_SIGNED_CERT_IN_CHAIN: 'la CA de la carpeta TLS no coincide con la que firmó lan.pem',
    CERT_HAS_EXPIRED: 'el certificado caducó o el reloj de la laptop está mal',
    CERT_NOT_YET_VALID: 'el reloj de la laptop va atrasado respecto al certificado',
    ERR_TLS_CERT_ALTNAME_INVALID: 'el certificado no incluye esta IP',
  };
  if (causas[codigo]) return `${causas[codigo]}. Detalle técnico: ${codigo}.`;
  if (/unable to verify the first certificate/i.test(texto)) return `${causas.UNABLE_TO_VERIFY_LEAF_SIGNATURE}. Detalle técnico: ${texto}`;
  if (/Respuesta local agotada/.test(texto)) return 'no respondió a tiempo.';
  return texto;
}

export function puertoLibre(port, host) {
  return new Promise((resolve, reject) => {
    const servidor = createServer();
    servidor.unref();
    servidor.once('error', (error) => {
      if (error.code === 'EADDRINUSE') resolve(false);
      else reject(new Error(`No pude probar el puerto ${port} en ${host}: ${explicar(error)}`));
    });
    servidor.listen({ port, host, exclusive: true }, () => servidor.close(() => resolve(true)));
  });
}

export async function exigirPuertoLibre(port, host, opcion) {
  if (!(await puertoLibre(port, host))) {
    throw new Error(`El puerto ${port} está ocupado. Cierra la otra sala (Ctrl+C en su ventana) o elige otro con ${opcion}.`);
  }
}

function procesoVivo(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * Borra las rondas que quedaron de un cierre brusco (ventana cerrada, apagón).
 * Respeta las rondas de una sala que sigue viva y las recientes sin marca de proceso.
 */
export async function limpiarRondas(base, { ahora = Date.now() } = {}) {
  let borradas = 0;
  for (const nombre of await readdir(base).catch(() => [])) {
    if (!nombre.startsWith(PREFIJO_RONDA)) continue;
    const ronda = join(base, nombre);
    const pid = Number((await readFile(join(ronda, ARCHIVO_PID), 'utf8').catch(() => '')).trim());
    if (Number.isInteger(pid) && pid > 0) {
      if (pid !== process.pid && procesoVivo(pid)) continue;
    } else {
      const { mtimeMs } = await stat(ronda).catch(() => ({ mtimeMs: ahora }));
      if (ahora - mtimeMs < 10 * 60_000) continue;
    }
    await rm(ronda, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    borradas += 1;
  }
  return borradas;
}

/** Lugares donde buscar mkcert, en orden: $env:PILAS_MKCERT, el mkcert.exe copiado en la carpeta del repo y el PATH. */
export function candidatosMkcert() {
  return [process.env.PILAS_MKCERT, join(raiz, process.platform === 'win32' ? 'mkcert.exe' : 'mkcert'), 'mkcert']
    .filter(Boolean);
}

/** Devuelve el primer mkcert que responde a -version, o undefined. Un solo resultado por proceso lanzado. */
export async function buscarMkcert() {
  for (const binario of candidatosMkcert()) {
    if (isAbsolute(binario) && !(await existe(binario))) continue;
    const responde = await new Promise((resolve) => {
      let hecho = false;
      const fin = (valor) => { if (!hecho) { hecho = true; resolve(valor); } };
      try {
        const hijo = spawn(binario, ['-version'], { windowsHide: true, stdio: 'ignore' });
        hijo.once('error', () => fin(false));
        hijo.once('close', (codigo) => fin(codigo === 0));
      } catch {
        fin(false);
      }
    });
    if (responde) return binario;
  }
  return undefined;
}

async function ejecutarMkcert(args, caroot) {
  const binario = await buscarMkcert();
  if (!binario) {
    throw new Error('No encuentro mkcert. Instálalo con winget o copia mkcert.exe dentro de la carpeta Pilas (SALA-LAPTOP.md, parte 1) y abre una terminal nueva.');
  }
  return new Promise((resolve, reject) => {
    let salida = '';
    const hijo = spawn(binario, args, {
      env: { ...process.env, CAROOT: caroot }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    hijo.stdout.setEncoding('utf8').on('data', (bloque) => { salida += bloque; });
    hijo.stderr.setEncoding('utf8').on('data', (bloque) => { salida += bloque; });
    hijo.once('error', reject);
    hijo.once('close', (codigo) => (codigo === 0 ? resolve(salida)
      : reject(new Error(`mkcert terminó con código ${codigo}. Su salida: ${salida.trim().split('\n').at(-1)}`))));
  });
}

// Copia de apps/api/src/rutas/busqueda/modelo-config.ts (la prueba del lanzador comprueba que coinciden).
export const MODELO_ID = 'Xenova/multilingual-e5-small';
export const ARCHIVOS_MODELO = [
  { nombre: 'config.json', bytes: 658 },
  { nombre: 'tokenizer_config.json', bytes: 443 },
  { nombre: 'tokenizer.json', bytes: 17082730 },
  { nombre: 'onnx/model_quantized.onnx', bytes: 118308185 },
];
export const MAX_ANTECEDENTES = 4000;

/**
 * Raíz local del modelo para MODELO_DIR: la carpeta que contiene Xenova/multilingual-e5-small.
 * Acepta esa raíz o la propia carpeta multilingual-e5-small. Solo lee.
 */
export async function raizModelo(ruta) {
  if (!ruta) throw new Error('--modelo-dir requiere una carpeta.');
  let carpeta;
  try {
    carpeta = await realpath(ruta);
  } catch {
    throw new Error(`No existe la carpeta del modelo «${ruta}». Copia la carpeta del modelo y repite con su ruta.`);
  }
  const candidatas = [carpeta];
  if (basename(carpeta) === basename(MODELO_ID) && basename(dirname(carpeta)) === dirname(MODELO_ID)) {
    candidatas.unshift(dirname(dirname(carpeta)));
  }
  let problema;
  for (const candidata of candidatas) {
    problema = undefined;
    for (const { nombre, bytes } of ARCHIVOS_MODELO) {
      const archivo = join(candidata, ...MODELO_ID.split('/'), ...nombre.split('/'));
      const datos = await stat(archivo).catch(() => undefined);
      if (!datos?.isFile()) { problema = `falta ${join(...MODELO_ID.split('/'), ...nombre.split('/'))}`; break; }
      if (datos.size !== bytes) { problema = `${join(...nombre.split('/'))} está incompleto (${datos.size} de ${bytes} bytes)`; break; }
    }
    if (!problema) return candidata;
  }
  throw new Error(`El modelo de «${ruta}» no sirve: ${problema}. Copia otra vez la carpeta ${MODELO_ID.replace('/', ' → ')} entera.`);
}

/**
 * Lee el archivo privado de antecedentes: lista JSON de { id, titulo, descripcion?, referencia?, tipo? }.
 * Los errores citan la posición, nunca el contenido, para no volcar datos privados en la terminal.
 */
export async function leerAntecedentes(ruta) {
  if (!ruta) throw new Error('--antecedentes requiere la ruta de un archivo .json.');
  let archivo;
  try {
    archivo = await realpath(ruta);
  } catch {
    throw new Error(`No encuentro el archivo de antecedentes «${ruta}».`);
  }
  if (!(await stat(archivo)).isFile()) throw new Error('--antecedentes requiere un archivo .json, no una carpeta.');
  const repo = await realpath(raiz);
  if (dentroDe(archivo, repo) && !dentroDe(archivo, join(repo, 'fixtures', 'sinteticos'))) {
    throw new Error('Guarda el archivo de antecedentes privado fuera del repositorio.');
  }
  let lista;
  try {
    lista = JSON.parse((await readFile(archivo, 'utf8')).replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('El archivo de antecedentes no es JSON válido.');
  }
  if (!Array.isArray(lista) || !lista.length) throw new Error('El archivo de antecedentes debe ser una lista JSON con al menos un antecedente.');
  if (lista.length > MAX_ANTECEDENTES) throw new Error(`Hay ${lista.length} antecedentes; el máximo para la búsqueda local es ${MAX_ANTECEDENTES}.`);
  const vistos = new Set();
  const texto = (valor, max) => typeof valor === 'string' && valor.trim().length >= 1 && valor.trim().length <= max;
  const opcional = (valor) => valor === undefined || valor === null || typeof valor === 'string';
  return lista.map((entrada, i) => {
    const n = i + 1;
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) throw new Error(`El antecedente n.º ${n} no es un objeto.`);
    const tipo = entrada.tipo ?? 'falla';
    if (tipo !== 'falla' && tipo !== 'incidente') throw new Error(`El antecedente n.º ${n} tiene un tipo no válido (usa falla o incidente).`);
    if (!texto(entrada.id, 200)) throw new Error(`El antecedente n.º ${n} necesita un id de 1 a 200 caracteres.`);
    if (!texto(entrada.titulo, 500)) throw new Error(`El antecedente n.º ${n} necesita un titulo de 1 a 500 caracteres.`);
    if (!opcional(entrada.descripcion) || !opcional(entrada.referencia)) {
      throw new Error(`El antecedente n.º ${n} tiene descripcion o referencia que no son texto.`);
    }
    const clave = `${tipo}:${entrada.id}`;
    if (vistos.has(clave)) throw new Error(`El antecedente n.º ${n} repite un id anterior.`);
    vistos.add(clave);
    return {
      tipo, id: entrada.id, titulo: entrada.titulo,
      descripcion: entrada.descripcion || null, referencia: entrada.referencia || null,
    };
  });
}

/** Revisa la hoja lan.pem contra la CA de la carpeta. Devuelve el problema en español o null. */
export async function problemaHoja(carpeta, ip, raizCa, ahora = new Date()) {
  const cert = join(carpeta, 'lan.pem');
  const key = join(carpeta, 'lan-key.pem');
  if (!(await existe(cert)) || !(await existe(key))) return 'faltan lan.pem o lan-key.pem en la carpeta TLS';
  let hoja;
  try {
    hoja = new X509Certificate(await readFile(cert));
  } catch {
    return 'lan.pem no es un certificado válido';
  }
  if (!hoja.checkIssued(raizCa) || !hoja.verify(raizCa.publicKey)) {
    return 'lan.pem no está firmado por rootCA.pem de esa carpeta (se emitió con otra CA)';
  }
  try {
    if (!hoja.checkPrivateKey(createPrivateKey(await readFile(key)))) return 'lan-key.pem no corresponde a lan.pem';
  } catch {
    return 'lan-key.pem no es una clave privada válida';
  }
  if (!hoja.checkIP(ip)) return `lan.pem no incluye la IP ${ip} (la IP del hotspot cambió)`;
  if (new Date(hoja.validFrom) > ahora) return 'el reloj de la laptop va atrasado respecto a lan.pem';
  if (new Date(hoja.validTo).getTime() < ahora.getTime() + 24 * 3600_000) return 'lan.pem caduca en menos de un día';
  return null;
}

/**
 * Prepara TLS con una sola CA: la de la carpeta. Reutiliza lan.pem si sirve para la IP.
 * Si no sirve y la clave de la CA está en la carpeta, reemite lan.pem con esa misma CA,
 * así el teléfono no necesita instalar nada nuevo.
 */
export async function prepararTls(carpeta, ip, { emitir = true, avisar = console.log } = {}) {
  if (!carpeta) throw new Error('Para el teléfono indica --tls CARPETA (la carpeta de la CA). Consulta SALA-LAPTOP.md.');
  let raizTls;
  try {
    raizTls = await realpath(carpeta);
  } catch {
    throw new Error(`No existe la carpeta TLS «${carpeta}». Crea la CA una vez con el bloque de mkcert de SALA-LAPTOP.md.`);
  }
  if (dentroDe(raizTls, await realpath(raiz))) throw new Error('Guarda la carpeta TLS fuera del repositorio.');
  const rutaCa = join(raizTls, 'rootCA.pem');
  if (!(await existe(rutaCa))) {
    throw new Error(`Falta rootCA.pem en ${raizTls}. Es la CA que va instalada en el teléfono. Crea la CA con el bloque de mkcert de SALA-LAPTOP.md y vuelve a instalarla en el teléfono.`);
  }
  const ca = await readFile(rutaCa);
  let raizCa;
  try {
    raizCa = new X509Certificate(ca);
  } catch {
    throw new Error('rootCA.pem no es un certificado válido. Repite el bloque de mkcert de SALA-LAPTOP.md.');
  }
  if (!raizCa.ca) throw new Error('rootCA.pem no es una CA. Usa el rootCA.pem que creó mkcert.');
  if (new Date(raizCa.validTo) < new Date()) throw new Error('La CA (rootCA.pem) caducó o el reloj de la laptop está mal.');
  let problema = await problemaHoja(raizTls, ip, raizCa);
  if (problema && emitir) {
    if (!(await existe(join(raizTls, 'rootCA-key.pem')))) {
      throw new Error(`${problema}. No puedo reemitirlo: falta rootCA-key.pem en ${raizTls}. Usa la carpeta donde creaste la CA.`);
    }
    avisar(`Certificado: ${problema}. Lo reemito con la misma CA; el teléfono no necesita nada nuevo.`);
    await ejecutarMkcert(['-cert-file', join(raizTls, 'lan.pem'), '-key-file', join(raizTls, 'lan-key.pem'), ip], raizTls);
    if (!(await readFile(rutaCa)).equals(ca)) {
      throw new Error('mkcert cambió rootCA.pem. Vuelve a instalar la CA en el teléfono antes de seguir.');
    }
    problema = await problemaHoja(raizTls, ip, raizCa);
  }
  if (problema) throw new Error(`${problema}. Repite el bloque de mkcert de SALA-LAPTOP.md, con la línea de CAROOT incluida.`);
  return { carpeta: raizTls, ca, cert: join(raizTls, 'lan.pem'), key: join(raizTls, 'lan-key.pem'), raizCa };
}

/** Perfil de firewall que Windows aplica a la red del hotspot. Sin perfil de conexión, Windows la trata como Pública. */
export function perfilDeRed(categoria) {
  return { Private: 'Private', DomainAuthenticated: 'Domain' }[categoria] ?? 'Public';
}

const comoLista = (valor) => (valor === undefined || valor === null ? [] : Array.isArray(valor) ? valor : [valor]);
const cubrePerfil = (perfilRegla, perfil) => /^any$/i.test(perfilRegla ?? '')
  || String(perfilRegla ?? '').split(/,\s*/).some((p) => p.toLowerCase() === perfil.toLowerCase());

/**
 * Evalúa lo que PowerShell leyó del almacén activo del firewall (ActiveStore) para la red del hotspot.
 * Devuelve [estado, qué, arreglo]. Solo la regla mínima cuenta: TCP, puerto web, IP del hotspot y node.exe.
 */
export function evaluarFirewall(datos, { ip, webPort, nodo }) {
  const perfil = perfilDeRed(datos.Categoria);
  const salida = [];
  const comando = `$ip = "${ip}"; New-NetFirewallRule -Name Pilas-Sala -DisplayName "Pilas sala" -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${webPort} -LocalAddress $ip -RemoteAddress LocalSubnet -Program (Get-Command node).Source -Profile ${perfil}`;
  salida.push(['OK', `La red del hotspot usa el perfil ${perfil}${datos.Categoria ? '' : ' (sin perfil de conexión: Windows la trata como Pública)'}`]);
  const estadoPerfil = comoLista(datos.Perfiles).find((p) => String(p.Nombre).toLowerCase() === perfil.toLowerCase());
  const programaValido = (programa) => !programa || /^any$/i.test(programa)
    || programa.toLowerCase().replace('%programfiles%', 'c:\\program files') === nodo.toLowerCase();
  const reglas = comoLista(datos.Reglas);
  const valida = reglas.find((regla) => regla.Protocolo === 'TCP'
    && comoLista(regla.Puertos).some((p) => p === String(webPort) || /^any$/i.test(p))
    && comoLista(regla.Local).some((a) => a === ip || /^any$/i.test(a))
    && cubrePerfil(regla.Perfil, perfil) && programaValido(regla.Programa));
  if (estadoPerfil?.Activo === 'False') {
    salida.push(['AVISO', `El firewall está apagado en el perfil ${perfil}: no hace falta regla`]);
  } else if (valida) {
    salida.push(['OK', `Regla «${valida.Nombre}» abre TCP ${webPort} en ${ip} para node.exe en el perfil ${perfil}`]);
  } else if (reglas.length) {
    const r = reglas[0];
    salida.push(['FALTA', `La regla «${r.Nombre}» no cubre TCP ${webPort}, la IP ${ip}, node.exe y el perfil ${perfil} a la vez`,
      `en PowerShell como administrador: Remove-NetFirewallRule -Name '${r.Nombre}'; ${comando}`]);
  } else {
    salida.push(['FALTA', `No hay regla de entrada para TCP ${webPort} en la red del hotspot`, `en PowerShell como administrador: ${comando}`]);
  }
  for (const bloqueo of comoLista(datos.Bloqueos).filter((b) => cubrePerfil(b.Perfil, perfil))) {
    salida.push(/GroupPolicy|Mdm/i.test(bloqueo.Origen ?? '')
      ? ['FALTA', `Una política del equipo bloquea node.exe («${bloqueo.Visible}»)`, 'no se puede quitar desde aquí: usa el Plan B --local o otra laptop.']
      : ['FALTA', `La regla «${bloqueo.Visible}» (Name ${bloqueo.Nombre}) bloquea node.exe en el perfil ${perfil}`,
        `anótala y desactiva solo esa: Disable-NetFirewallRule -Name '${bloqueo.Nombre}'. Al terminar: Enable-NetFirewallRule -Name '${bloqueo.Nombre}'`]);
  }
  if (estadoPerfil?.Activo === 'True' && estadoPerfil.Reglas === 'False') {
    salida.push(['FALTA', `El perfil ${perfil} bloquea toda entrada, incluso la regla de la sala`,
      `Set-NetFirewallProfile -Name ${perfil} -AllowInboundRules True. Al terminar: Set-NetFirewallProfile -Name ${perfil} -AllowInboundRules False (si lo impone una política, usa el Plan B --local).`]);
  }
  return salida;
}
