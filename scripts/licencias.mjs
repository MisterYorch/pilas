import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('../', import.meta.url));
const leerJson = (ruta) => JSON.parse(readFileSync(ruta, 'utf8'));
const espacios = ['apps/web', 'apps/api', 'packages/dominio'].map((ruta) => ({
  ruta,
  nombre: leerJson(join(raiz, ruta, 'package.json')).name,
}));
const internos = new Set(espacios.map(({ nombre }) => nombre));
const paquetes = new Map();

function arbolProduccion(espacio) {
  const argumentos = ['ls', '--offline', '--all', '--omit=dev', '--long', '--json', '--workspace', espacio];
  const npm = process.env.npm_execpath;
  const salida = execFileSync(npm ? process.execPath : 'npm', npm ? [npm, ...argumentos] : argumentos, {
    cwd: raiz,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    shell: !npm && process.platform === 'win32',
  });
  return JSON.parse(salida).dependencies;
}

function registrar(nodo, espacio, directa) {
  for (const dependencia of Object.values(nodo.dependencies ?? {})) {
    // npm deja sin ruta los opcionales ausentes en la plataforma local.
    if (!dependencia.path) continue;

    const { name, version, license } = leerJson(join(dependencia.path, 'package.json'));
    if (!internos.has(name)) {
      const clave = `${name}@${version}`;
      const licencia = typeof license === 'string' ? license : '';
      const paquete = paquetes.get(clave) ?? { name, version, licencia, usos: new Map() };
      if (paquete.licencia !== licencia) {
        throw new Error(`Declaraciones de licencia distintas para ${clave}`);
      }
      paquete.usos.set(espacio, directa || paquete.usos.get(espacio) === true);
      paquetes.set(clave, paquete);
    }
    registrar(dependencia, espacio, false);
  }
}

function licenciaVisible(licencia) {
  if (!licencia.trim() || /^(UNLICENSED|UNKNOWN|NONE|NOASSERTION)$/i.test(licencia.trim())) {
    return '**Revisar: sin licencia declarada**';
  }
  const valor = licencia.replaceAll('|', '\\|').replace(/\s+/g, ' ').trim();
  if (/\b(?:GPL|AGPL|LGPL)\b|^SEE LICENSE IN\b/i.test(licencia)) return `${valor} · **Revisar**`;
  return valor;
}

for (const { ruta, nombre } of espacios) {
  const raizEspacio = arbolProduccion(ruta)?.[nombre];
  if (!raizEspacio) throw new Error(`Falta ${ruta} en el árbol de npm. Ejecuta npm ci desde la raíz.`);
  registrar(raizEspacio, ruta, true);
}

const filas = [
  '| Paquete | Versión | Licencia declarada | Workspaces | URL |',
  '| --- | --- | --- | --- | --- |',
];
for (const { name, version, licencia, usos } of [...paquetes.values()].sort((a, b) =>
  a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en', { numeric: true }))) {
  const alcance = espacios.map(({ ruta }) => ruta).filter((ruta) => usos.has(ruta))
    .map((ruta) => (usos.get(ruta) ? `**${ruta}**` : ruta)).join(', ');
  filas.push(`| \`${name}\` | ${version} | ${licenciaVisible(licencia)} | ${alcance} | [npm](https://www.npmjs.com/package/${name}/v/${version}) |`);
}
console.log(filas.join('\n'));
