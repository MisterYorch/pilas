import { fork } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { LibroInvalido, type HojaExcel } from '@compufest/dominio/importacion';
import type { DiagnosticosPdf } from '@compufest/dominio/importacion/protocolo';

interface Lectura extends DiagnosticosPdf {
  hojas: HojaExcel[];
}
type Resultado = Lectura | ({ codigo: LibroInvalido['codigo']; mensaje: string }
  & Pick<DiagnosticosPdf, 'paginasPdfOmitidas' | 'totalPaginasPdfOmitidas'>);
const tiempoMaximo = 10_000;
const lector = new URL('./lector.mjs', import.meta.url);
const carpetasLectura = [
  new URL('./', lector), new URL('../../../../../node_modules', lector), new URL('../../../../../packages/dominio', lector),
].map((url) => `--allow-fs-read=${fileURLToPath(url)}`);

// Se transpila una vez el módulo local. El proceso de lectura arranca sin un compilador.
const fuente = readFileSync(new URL(import.meta.resolve('@compufest/dominio/importacion/lector')), 'utf8');
const { outputText: codigo } = ts.transpileModule(fuente, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});

export function leerFueraDelServidor(bytes: ArrayBuffer, formato: 'pdf' | 'xlsx'): Promise<Lectura> {
  return new Promise((resolve, reject) => {
    const proceso = fork(lector, {
      execArgv: ['--permission', '--max-old-space-size=192', ...carpetasLectura,
        ...(formato === 'pdf' ? ['--disallow-code-generation-from-strings', '--no-expose-wasm'] : [])],
      env: {},
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    let fallo: Error | undefined;
    let resultado: Resultado | undefined;
    const abortar = (error: Error) => {
      if (fallo) return;
      fallo = error;
      proceso.kill('SIGKILL');
    };
    const temporizador = setTimeout(() => {
      abortar(new LibroInvalido('LIMITE_EXCEDIDO', 'El archivo tardó más de 10 segundos. Divide el archivo en lotes menores.'));
    }, tiempoMaximo);
    proceso.once('close', (codigo, senal) => {
      clearTimeout(temporizador);
      if (fallo) reject(fallo);
      else if (senal === 'SIGABRT') {
        reject(new LibroInvalido('LIMITE_EXCEDIDO', 'El archivo supera la memoria del lector. Divide el archivo en lotes menores.'));
      } else if (codigo !== 0 || !resultado) {
        reject(new Error('El lector terminó antes de producir el informe.'));
      } else if ('hojas' in resultado) resolve(resultado);
      else reject(new LibroInvalido(resultado.codigo, resultado.mensaje, resultado.paginasPdfOmitidas, resultado.totalPaginasPdfOmitidas));
    });
    proceso.on('error', abortar);
    proceso.once('message', (mensaje: Resultado) => {
      resultado = mensaje;
    });
    proceso.send({ datos: Buffer.from(bytes), codigo, formato }, (error) => {
      if (error) abortar(error);
    });
  });
}
