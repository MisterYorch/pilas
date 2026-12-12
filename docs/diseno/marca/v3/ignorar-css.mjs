// Deja importar los componentes de la marca desde Node: los .css (que Vite sí entiende) se cargan vacíos.
import { register } from 'node:module';

register(
  'data:text/javascript,' +
    encodeURIComponent(
      'export async function load(url, contexto, siguiente) { if (url.endsWith(".css")) return { format: "module", source: "", shortCircuit: true }; return siguiente(url, contexto); }',
    ),
);
