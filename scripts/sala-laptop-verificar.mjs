// Verificación previa de la laptop de la final. Pensado para Windows 10 y 11; también corre en macOS y Linux.
// Uso: node scripts/sala-laptop-verificar.mjs --ip 192.168.137.1 --tls "$env:LOCALAPPDATA\PilasSalaTLS" --datos "$HOME\SalaPilas"
//      node scripts/sala-laptop-verificar.mjs --ip 192.168.137.1 --probar-telefono
import { spawn } from 'node:child_process';
import { access, mkdir, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  PREFIJO_RONDA, buscarMkcert, dentroDe, evaluarFirewall, existe, explicar, ipv4Activas, leerAntecedentes,
  prepararTls, puerto, puertoLibre, raiz, raizModelo, redHotspot,
} from './sala-laptop-comun.mjs';

const uso = `Uso:
  node scripts/sala-laptop-verificar.mjs --ip IP_DEL_HOTSPOT --tls CARPETA --datos CARPETA
      [--modelo-dir CARPETA] [--antecedentes ARCHIVO] [--web-port 15151] [--api-port 19151]
  node scripts/sala-laptop-verificar.mjs --ip IP_DEL_HOTSPOT --probar-telefono
Comprueba Node 22, dependencias, compilación, puertos, carpeta de datos, IP del hotspot, certificado,
firewall (Windows, almacén activo) y, si los indicas, el modelo y los antecedentes.
Estados: OK, AVISO, FALTA (arréglalo) y REVISA (no pude leerlo: compruébalo a mano).
--probar-telefono abre una página sencilla en el puerto web: la red queda lista cuando el teléfono la ve.`;

const resultados = [];
function anotar(estado, que, arreglo = '') {
  resultados.push(estado);
  console.log(`${estado.padEnd(6)}${que}${arreglo ? `\n      Arreglo: ${arreglo}` : ''}`);
}

function powershell(script) {
  return new Promise((resolve) => {
    let salida = '';
    let hecho = false;
    const fin = (valor) => { if (!hecho) { hecho = true; resolve(valor); } };
    const hijo = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      `[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ErrorActionPreference = 'Stop'; ${script}`],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    hijo.stdout.setEncoding('utf8').on('data', (bloque) => { salida += bloque; });
    hijo.once('error', () => fin(undefined));
    hijo.once('close', (codigo) => {
      if (codigo !== 0) return fin(undefined);
      try {
        fin(salida.trim() ? JSON.parse(salida) : undefined);
      } catch {
        fin(undefined);
      }
    });
  });
}

async function revisarNode() {
  const [mayor] = process.versions.node.split('.').map(Number);
  if (mayor === 22) anotar('OK', `Node ${process.versions.node}`);
  else anotar('FALTA', `Node ${process.versions.node}: la sala necesita Node 22`, 'winget install --id OpenJS.NodeJS.22 -e --source winget (o el MSI de Node 22), abre una terminal nueva y repite npm.cmd ci.');
}

async function revisarRepo() {
  const web = join(raiz, 'apps', 'web');
  const api = join(raiz, 'apps', 'api');
  try {
    const desdeWeb = createRequire(join(web, 'package.json'));
    desdeWeb.resolve('vite/package.json');
    desdeWeb('uqr');
    createRequire(join(api, 'package.json')).resolve('tsx');
    const Database = createRequire(join(api, 'package.json'))('better-sqlite3');
    new Database(':memory:').close();
    anotar('OK', 'Dependencias instaladas para este sistema');
  } catch (error) {
    anotar('FALTA', `Dependencias incompletas o de otro sistema (${explicar(error).split('\n')[0]})`,
      'en la carpeta Pilas ejecuta npm.cmd ci (Windows) o npm ci, con internet.');
  }
  try {
    await Promise.all(['index.html', 'sw.js'].map((archivo) => access(join(web, 'dist', archivo))));
    anotar('OK', 'Web compilada (apps/web/dist)');
  } catch {
    anotar('FALTA', 'No está compilada la web', 'ejecuta npm.cmd run build (Windows) o npm run build.');
  }
}

async function revisarPuertos(apiPort, webPort) {
  for (const [numero, host, opcion] of [[apiPort, '127.0.0.1', '--api-port'], [webPort, '0.0.0.0', '--web-port']]) {
    if (await puertoLibre(numero, host)) anotar('OK', `Puerto ${numero} libre`);
    else anotar('FALTA', `Puerto ${numero} ocupado`, `cierra la otra sala (Ctrl+C en su ventana) o usa ${opcion} con otro número.`);
  }
}

async function revisarDatos(datos) {
  const repo = await realpath(raiz);
  let base;
  try {
    if (datos === undefined) {
      base = await realpath(tmpdir());
      anotar('AVISO', `Sin --datos: la ronda irá al temporal del sistema (${base})`, 'usa --datos "$HOME\\SalaPilas" en la verificación y en el arranque.');
    } else {
      await mkdir(datos, { recursive: true });
      base = await realpath(datos);
    }
  } catch (error) {
    anotar('FALTA', `No puedo usar la carpeta de datos «${datos}» (${explicar(error)})`, 'elige una carpeta de tu perfil, por ejemplo $HOME\\SalaPilas.');
    return;
  }
  if (dentroDe(base, repo)) {
    anotar('FALTA', 'La carpeta de datos está dentro del repositorio', 'usa una carpeta fuera, por ejemplo $HOME\\SalaPilas.');
    return;
  }
  const prueba = join(base, `.prueba-sala-${process.pid}`);
  try {
    await writeFile(prueba, 'ok');
    await rm(prueba, { force: true });
  } catch (error) {
    anotar('FALTA', `No puedo escribir en ${base} (${explicar(error)})`, 'elige una carpeta de tu perfil, por ejemplo $HOME\\SalaPilas.');
    return;
  }
  const restos = (await readdir(base).catch(() => [])).filter((nombre) => nombre.startsWith(PREFIJO_RONDA));
  if (restos.length) {
    anotar('FALTA', `Hay ${restos.length} ronda(s) sin borrar en ${base}`,
      `cierra la sala si está abierta y ejecuta node scripts/sala-laptop.mjs --limpiar${datos === undefined ? '' : ` --datos "${datos}"`}`);
  } else {
    anotar('OK', `Carpeta de datos ${base}: fuera del repo, escribible y sin rondas anteriores`);
  }
}

async function revisarHistorial(modeloDir, antecedentes) {
  if (modeloDir !== undefined) {
    try {
      anotar('OK', `Modelo local completo en ${await raizModelo(modeloDir)}`);
    } catch (error) {
      anotar('FALTA', error.message, 'copia por USB la carpeta del modelo entera y repite con su ruta.');
    }
  }
  if (antecedentes !== undefined) {
    try {
      anotar('OK', `Antecedentes válidos: ${(await leerAntecedentes(antecedentes)).length}`);
    } catch (error) {
      anotar('FALTA', error.message, 'revisa el archivo privado de antecedentes (lista JSON con id y titulo).');
    }
  }
}

function revisarIp(ip) {
  if (!ip) {
    const activas = ipv4Activas().map(({ nombre, address }) => `${address} (${nombre})`).join(', ') || 'ninguna';
    anotar('FALTA', `Sin --ip. IPv4 activas: ${activas}`, 'enciende la zona con cobertura y repite con --ip 192.168.137.1 (o la que veas).');
    return false;
  }
  try {
    anotar('OK', `IP del hotspot ${ip} en la red ${redHotspot(ip)}`);
    return true;
  } catch (error) {
    anotar('FALTA', `IP ${ip} no está activa`, error.message);
    return false;
  }
}

async function revisarTls(carpeta, ip) {
  const mkcert = await buscarMkcert();
  if (!carpeta) {
    anotar('FALTA', 'Sin --tls: no puedo comprobar el certificado del teléfono', 'repite con --tls y la carpeta de la CA (SALA-LAPTOP.md, «Certificado»).');
    return;
  }
  if (!ip) {
    anotar('FALTA', 'Sin una IP activa no puedo comprobar el certificado', 'enciende la zona y repite con --ip.');
    return;
  }
  try {
    const tls = await prepararTls(carpeta, ip, { emitir: false });
    anotar('OK', `Certificado lan.pem firmado por la CA de ${tls.carpeta} y válido para ${ip}`);
    anotar('OK', `CA vigente hasta ${new Date(tls.raizCa.validTo).toISOString().slice(0, 10)}; huella ${tls.raizCa.fingerprint256.slice(0, 23)}…`);
    if (mkcert) anotar('OK', `mkcert disponible (${mkcert}) por si cambia la IP`);
    else anotar('AVISO', 'mkcert no está: solo hace falta si cambia la IP', 'winget install --id FiloSottile.mkcert -e, o copia mkcert.exe dentro de la carpeta Pilas.');
  } catch (error) {
    const clave = await existe(join(carpeta, 'rootCA-key.pem')).catch(() => false);
    const motivo = `Certificado: ${error.message.replace(/\. Repite el bloque.*$/s, '.')}`;
    if (clave && mkcert) {
      anotar('AVISO', motivo, `el lanzador lo reemite al arrancar con la misma CA usando ${mkcert}.`);
    } else {
      anotar('FALTA', motivo, !clave ? 'repite el bloque de mkcert de SALA-LAPTOP.md con la línea de CAROOT incluida.'
        : 'no hay mkcert para reemitirlo: winget install --id FiloSottile.mkcert -e, o copia mkcert.exe dentro de la carpeta Pilas.');
    }
  }
}

async function revisarFirewall(ip, webPort) {
  if (process.platform !== 'win32') {
    anotar('AVISO', 'Firewall: revisión automática solo en Windows', process.platform === 'darwin'
      ? 'Ajustes del Sistema → Red → Firewall: permite conexiones entrantes a node.'
      : `si usas ufw: sudo ufw allow in to ${ip ?? 'IP_DEL_HOTSPOT'} port ${webPort} proto tcp`);
    return;
  }
  if (!ip) {
    anotar('REVISA', 'Firewall: sin --ip no sé qué red revisar', 'repite con --ip.');
    return;
  }
  const comillas = (texto) => `'${texto.replace(/'/g, "''")}'`;
  const nodos = [process.execPath, process.execPath.replace(/^[A-Z]:\\Program Files\\/i, '%ProgramFiles%\\')].map(comillas).join(',');
  const datos = await powershell(`
    $cat = [string](Get-NetIPAddress -IPAddress ${comillas(ip)} -ErrorAction SilentlyContinue | Get-NetConnectionProfile -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty NetworkCategory)
    $perfiles = @(Get-NetFirewallProfile -PolicyStore ActiveStore | ForEach-Object { [pscustomobject]@{ Nombre = [string]$_.Name; Activo = [string]$_.Enabled; Reglas = [string]$_.AllowInboundRules } })
    $reglas = @(Get-NetFirewallRule -PolicyStore ActiveStore -Direction Inbound -Action Allow -ErrorAction SilentlyContinue | Where-Object { [string]$_.Enabled -eq 'True' -and ($_.Name -eq 'Pilas-Sala' -or $_.DisplayName -like 'Pilas sala*') } | ForEach-Object {
      $p = $_ | Get-NetFirewallPortFilter; $a = $_ | Get-NetFirewallAddressFilter; $g = $_ | Get-NetFirewallApplicationFilter
      [pscustomobject]@{ Nombre = [string]$_.Name; Perfil = [string]$_.Profile; Protocolo = [string]$p.Protocol; Puertos = @($p.LocalPort | ForEach-Object { [string]$_ }); Local = @($a.LocalAddress | ForEach-Object { [string]$_ }); Programa = [string]$g.Program } })
    $bloqueos = @(Get-NetFirewallApplicationFilter -PolicyStore ActiveStore -Program @(${nodos}) -ErrorAction SilentlyContinue | Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { [string]$_.Enabled -eq 'True' -and [string]$_.Action -eq 'Block' -and [string]$_.Direction -eq 'Inbound' } | ForEach-Object { [pscustomobject]@{ Nombre = [string]$_.Name; Visible = [string]$_.DisplayName; Perfil = [string]$_.Profile; Origen = [string]$_.PolicyStoreSourceType } })
    [pscustomobject]@{ Categoria = $cat; Perfiles = $perfiles; Reglas = $reglas; Bloqueos = $bloqueos } | ConvertTo-Json -Depth 4 -Compress`);
  if (!datos?.Perfiles) {
    anotar('REVISA', 'No pude leer el firewall activo con PowerShell',
      'abre «Firewall de Windows Defender con seguridad avanzada» → Reglas de entrada, comprueba «Pilas sala» y haz el pase del teléfono.');
    return;
  }
  for (const [estado, que, arreglo] of evaluarFirewall(datos, { ip, webPort, nodo: process.execPath })) anotar(estado, que, arreglo);
}

async function probarTelefono(ip, webPort) {
  if (!ip) throw new Error('Indica --ip IP_DEL_HOTSPOT.');
  redHotspot(ip);
  const { renderANSI } = createRequire(join(raiz, 'apps', 'web', 'package.json'))('uqr');
  const url = `http://${ip}:${webPort}/`;
  const servidor = createServer((peticion, respuesta) => {
    console.log(`Red lista: el teléfono llegó a la laptop desde ${peticion.socket.remoteAddress}.`);
    respuesta.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    respuesta.end('<!doctype html><html lang="es"><meta name="viewport" content="width=device-width"><title>Pilas</title><h1>La laptop te ve.</h1><p>Firewall y hotspot listos. Cierra esta página y vuelve a la terminal.</p>');
  });
  await new Promise((resolve, reject) => {
    servidor.once('error', (error) => reject(new Error(`No pude abrir ${url}: ${explicar(error)}`)));
    servidor.listen({ port: webPort, host: '0.0.0.0' }, resolve);
  });
  console.log(`Prueba de red abierta. En el teléfono, conectado al hotspot, abre ${url} (HTTP, sin certificado).`);
  console.log(renderANSI(url, { border: 4 }).replaceAll('\u3000', '  '));
  console.log('Ctrl+C para cerrar la prueba.');
  await new Promise((resolve) => {
    for (const senal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.once(senal, resolve);
  });
  await new Promise((resolve) => servidor.close(resolve));
}

try {
  const { values } = parseArgs({ options: {
    help: { type: 'boolean', short: 'h' }, ip: { type: 'string' }, tls: { type: 'string' },
    'probar-telefono': { type: 'boolean' }, datos: { type: 'string' },
    'modelo-dir': { type: 'string' }, antecedentes: { type: 'string' },
    'api-port': { type: 'string', default: '19151' }, 'web-port': { type: 'string', default: '15151' },
  } });
  const apiPort = puerto(values['api-port'], '--api-port');
  const webPort = puerto(values['web-port'], '--web-port');
  if (values.help) {
    console.log(uso);
  } else if (values['probar-telefono']) {
    await probarTelefono(values.ip, webPort);
  } else {
    console.log(`Verificación de la sala en ${process.platform === 'win32' ? 'Windows' : process.platform}, ${new Date().toLocaleString('es-EC')}`);
    await revisarNode();
    await revisarRepo();
    await revisarPuertos(apiPort, webPort);
    await revisarDatos(values.datos);
    await revisarHistorial(values['modelo-dir'], values.antecedentes);
    const ipActiva = revisarIp(values.ip);
    await revisarTls(values.tls, ipActiva ? values.ip : undefined);
    await revisarFirewall(ipActiva ? values.ip : undefined, webPort);
    const faltan = resultados.filter((estado) => estado === 'FALTA').length;
    const revisar = resultados.filter((estado) => estado === 'REVISA').length;
    if (faltan || revisar) {
      console.log(`\nNo está lista: ${faltan} por arreglar (FALTA) y ${revisar} por revisar a mano (REVISA). Corrígelos y vuelve a ejecutar esta verificación.`);
    } else {
      console.log(`\nPreparación completa. Último paso: el pase del teléfono.\n  node scripts/sala-laptop-verificar.mjs --ip ${values.ip} --web-port ${webPort} --probar-telefono\n  La red está lista cuando el teléfono ve «La laptop te ve.».`);
    }
    process.exitCode = faltan || revisar ? 1 : 0;
  }
} catch (error) {
  console.error(`Verificación: ${error.message}`);
  process.exitCode = 1;
}
