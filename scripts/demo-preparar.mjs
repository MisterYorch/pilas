import { cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'tsx/esm/api';

const retirarTsx = register();

async function prepararRonda() {
  if (process.argv.length !== 2) throw new Error('Uso: node scripts/demo-preparar.mjs');
  const { descripcionCorreccion, prepararEscenario, rutaNoche } = await import('../fixtures/sinteticos/guion-demo/escenario.ts');
  const { diaSiguiente, noche, nombreLibro } = await import('../fixtures/sinteticos/guion-demo/libro.ts');
  const { fotosEntrega } = await import('../apps/api/test/entrega-fixture.ts');
  const padre = fileURLToPath(new URL('../datos/guion-demo/', import.meta.url));
  await mkdir(padre, { recursive: true });
  const ruta = await mkdtemp(join(padre, 'ronda-'));
  const escenario = await prepararEscenario();
  const { entorno, id, hallazgoId } = escenario;

  async function guardarEstado(nombre, abrir) {
    const directorio = join(ruta, nombre);
    const base = join(directorio, 'pilas.db');
    const evidencias = join(directorio, 'evidencias');
    await mkdir(directorio);
    await entorno.db.backup(base);
    await cp(escenario.evidenciasDir, evidencias, { recursive: true, errorOnExist: true, force: false });
    return { nombre, base, evidencias, abrir };
  }

  try {
    const conflicto = await guardarEstado('01-conflicto', `${rutaNoche}&conflicto=C-1`);
    await escenario.separarTrabajos();
    await escenario.prepararHallazgo();
    const entrega = `/entrega/${id}`;
    const bloqueado = await guardarEstado('02-critico-abierto', entrega);

    let version = (await escenario.eventos()).at(-1).version;
    const registrar = async (rol, tipo, datos) => {
      const evento = await entorno.confirmar(rol, entorno.propuesta(version, { tipo, datos }, id));
      version = evento.version;
      return evento;
    };
    const foto = await entorno.subir('mantenedor', fotosEntrega.despues, id);
    const correccion = await registrar('mantenedor', 'hallazgo-corregido', {
      hallazgoId, descripcion: descripcionCorreccion, evidencias: [foto],
    });
    await registrar('supervisor', 'hallazgo-cerrado', {
      hallazgoId, correccionEventoId: correccion.id, observacion: 'Corrección sintética comprobada.',
    });
    await registrar('mantenedor', 'entrega-registrada', { evidencias: [foto] });
    await registrar('operador', 'recepcion-registrada', {});
    version = (await escenario.responder('supervisor', version, 40)).version;
    await registrar('supervisor', 'verificacion-registrada', {});
    await registrar('supervisor', 'aprobacion-registrada', {});
    const resuelto = await guardarEstado('03-cadena-resuelta', entrega);

    const libro = join(ruta, nombreLibro);
    await writeFile(libro, escenario.libro, { flag: 'wx' });
    const manifiesto = {
      marca: 'Datos inventados · Estado preparado', id, hallazgoId, libro,
      cumplimiento: `/cumplimiento?desde=${noche}&hasta=${diaSiguiente}`,
      estados: [conflicto, bloqueado, resuelto],
    };
    const salida = join(ruta, 'ronda.json');
    await writeFile(salida, JSON.stringify(manifiesto, null, 2) + '\n', { flag: 'wx' });
    console.log(salida);
  } finally {
    entorno.cerrar();
  }
}

try {
  await prepararRonda();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  retirarTsx();
}
