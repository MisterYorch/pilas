// Falla si algún archivo rastreado de la app o del sistema de diseño contiene emojis (regla del propietario, DESIGN.md).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const raices = ['apps/', 'packages/', 'docs/diseno/', 'fixtures/'];
const extensiones = /\.(tsx?|jsx?|mjs|css|html|json|md|svg)$/;
// ©, ® y ™ son texto legal, no emojis.
const emoji = /(?![\u00A9\u00AE\u2122])\p{Extended_Pictographic}/u;

const archivos = execFileSync('git', ['ls-files', ...raices], { encoding: 'utf8' })
  .split('\n')
  .filter((ruta) => ruta && extensiones.test(ruta) && !ruta.includes('node_modules'));

const hallazgos = [];
for (const ruta of archivos) {
  readFileSync(ruta, 'utf8').split('\n').forEach((linea, i) => {
    if (emoji.test(linea)) hallazgos.push(`${ruta}:${i + 1}`);
  });
}

if (hallazgos.length > 0) {
  console.error(`Emojis prohibidos (DESIGN.md) en:\n${hallazgos.join('\n')}`);
  process.exit(1);
}
console.log(`Sin emojis: OK (${archivos.length} archivos)`);
