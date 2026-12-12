import { execFileSync } from 'node:child_process';
import { datosProhibidos } from './data-guard.mjs';

const files = execFileSync('git', ['ls-files', '-z']).toString().split('\0').filter(Boolean);
const bad = datosProhibidos(files);
if(bad.length){console.error(`Datos fuera de fixtures/sinteticos: ${bad.join(', ')}`);process.exit(1)}
console.log('Guarda de datos: OK');
