import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { register } from 'tsx/esm/api';
import { marca, trabajos } from '../fixtures/sinteticos/tablero-demo/trabajos.mjs';
import {
  actividadesPreventivas, empresaPreventiva, fuentePreventiva, historialPreventivo, sistemaPreventivo, zonaPreventiva,
} from '../fixtures/sinteticos/plan-preventivo/actividades.mjs';

const retirarTsx = register();
const supervisor = 'supervisor';
const mantenedor = 'mantenedor';
const operador = 'operador';
const fotoAntes = new URL('../apps/api/test/entrega/antes.jpg', import.meta.url);
const fotoDespues = new URL('../apps/api/test/entrega/despues.jpg', import.meta.url);
const jsonHeaders = { 'Content-Type': 'application/json' };

async function confirmado(respuesta, accion) {
  const cuerpo = await respuesta.text();
  if (!respuesta.ok) throw new Error(`${accion}: HTTP ${respuesta.status} ${cuerpo}`);
  return JSON.parse(cuerpo);
}

async function conectar(app) {
  const sesiones = await Promise.all([supervisor, mantenedor, operador].map(async (rol) => {
    const { servidorId, revisionPermisos } = await confirmado(await app.request('/v2/sesion', {
      headers: { 'X-Actor-Id': rol },
    }), `Abrir sesión de ${rol}`);
    return [rol, { 'X-Actor-Id': rol, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos }];
  }));
  const sesionesPorRol = new Map(sesiones);
  return (rol, ruta, init = {}) => app.request(ruta, {
    ...init, headers: { ...sesionesPorRol.get(rol), ...init.headers },
  });
}

async function cargarGuion(pedir, noche, { LibroExcel, generarLibro, bomba, nombreLibro }, mimeExcel, columnas) {
  const libro = new LibroExcel();
  await libro.xlsx.load(await generarLibro());
  const archivoZonas = new URL('../fixtures/sinteticos/zonas.json', import.meta.url);
  const { zonas } = JSON.parse(await readFile(archivoZonas, 'utf8'));
  const hojaZonas = libro.getWorksheet('zonas');
  const ultimoOrden = Math.max(...zonas.map(({ ordenLineal }) => ordenLineal));
  for (const fila of [2, 3]) {
    const celda = hojaZonas.getRow(fila).getCell(columnas.zonas.indexOf('orden_lineal') + 1);
    celda.value += ultimoOrden;
  }
  for (const zona of zonas) {
    const fila = {
      codigo: zona.codigo, nombre: zona.nombre, tipo: zona.tipo, orden_lineal: zona.ordenLineal,
      estacion_padre: zona.estacionPadre, adyacentes: zona.adyacentes?.join(','),
    };
    hojaZonas.addRow(columnas.zonas.map((columna) => fila[columna]));
  }
  // TMP-153: el plan preventivo de bombeo viaja en la hoja actividades del mismo libro.
  const hojaActividades = libro.getWorksheet('actividades');
  for (const fila of actividadesPreventivas) hojaActividades.addRow(columnas.actividades.map((columna) => fila[columna]));
  const hojaPlanes = libro.getWorksheet('intervenciones');
  const columnaDescripcion = columnas.intervenciones.indexOf('descripcion') + 1;
  hojaPlanes.eachRow((fila, indice) => {
    if (indice === 1) return;
    const descripcion = fila.getCell(columnaDescripcion);
    descripcion.value = `${descripcion.value} · ${marca}`;
    for (const campo of ['fecha_inicio', 'fecha_fin']) {
      fila.getCell(columnas.intervenciones.indexOf(campo) + 1).value = noche;
    }
  });
  const formulario = new FormData();
  formulario.set('archivo', new Blob([new Uint8Array(await libro.xlsx.writeBuffer())], { type: mimeExcel }), nombreLibro);
  formulario.set('id', randomUUID());
  formulario.set('versionPlantilla', '1');
  const informe = await confirmado(await pedir(supervisor, '/v2/importaciones', { method: 'POST', body: formulario }), 'Preparar libro del guion');
  const recibo = await confirmado(await pedir(supervisor, `/v2/importaciones/${informe.id}/aplicar`, {
    method: 'POST', headers: jsonHeaders, body: JSON.stringify({ revision: informe.revision }),
  }), 'Aplicar libro del guion');
  if (recibo.filasInvalidas) throw new Error(`El libro del guion contiene ${recibo.filasInvalidas} filas inválidas.`);
  const { trabajos: importados } = await confirmado(await pedir(supervisor, `/v2/tablero?desde=${noche}`), 'Leer guion');
  const orden = importados.find(({ referencia }) => referencia === bomba.iot);
  if (importados.length !== 2 || !orden) throw new Error('La importación debe conservar los dos trabajos del guion.');
  const { planResuelto, checklist } = await confirmado(await pedir(supervisor, `/v2/intervenciones/${orden.id}`), 'Leer actividad de la bomba');
  const codigoActividadBomba = planResuelto.entrada.codigoActividad;
  if (!codigoActividadBomba || !checklist.length) throw new Error('La bomba del guion debe tener una actividad con lista de chequeo.');
  return {
    guion: { id: orden.id, abrir: `/noche?noche=${noche}&cierre=22:00&apertura=05:00&confianza=alta&conflicto=C-1` },
    codigoActividadBomba,
  };
}

function registro(pedir, ahora) {
  const dispositivoId = randomUUID();
  const capturadoEnDispositivo = ahora.toISOString();
  return (intervencionId) => {
    let versionBase = 0;
    return async (rol, tipo, datos = {}) => {
      const metadatos = { id: randomUUID(), dispositivoId, capturadoEnDispositivo, versionBase, tipo };
      const propuesta = tipo === 'comentario-agregado'
        ? { ...metadatos, payload: { intervencionId, ...datos } }
        : { ...metadatos, intervencionId, datos };
      const { evento } = await confirmado(await pedir(rol, '/v2/eventos', {
        method: 'POST', headers: jsonHeaders, body: JSON.stringify(propuesta),
      }), tipo);
      // Un comentario avanza el registro, pero deja intacta la versión operativa.
      if (tipo !== 'comentario-agregado') versionBase = evento.version;
    };
  };
}

async function subirFoto(pedir, id, foto) {
  const bytes = await readFile(foto);
  const sha = createHash('sha256').update(bytes).digest('hex');
  await confirmado(await pedir(mantenedor, `/v2/intervenciones/${id}/evidencias/${sha}`, {
    method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: bytes,
  }), 'Guardar foto sintética');
  return sha;
}

const cadena = [
  [mantenedor, 'intervencion-iniciada', 'en_curso'],
  [mantenedor, 'entrega-registrada', 'entregada'],
  [operador, 'recepcion-registrada', 'recibida'],
  [supervisor, 'verificacion-registrada', 'verificada'],
  [supervisor, 'aprobacion-registrada', 'aprobada'],
];

async function avanzar(pedir, registrar, id, estado, critico) {
  if (estado === 'planificada') return;
  if (estado === 'cancelada') {
    await registrar(supervisor, 'intervencion-cancelada', { motivo: 'El repuesto de prueba sigue pendiente. Se programará otra visita.' });
    return;
  }
  for (const [rol, tipo, etapa] of cadena) {
    const datos = etapa === 'entregada' ? { evidencias: [await subirFoto(pedir, id, fotoDespues)] } : {};
    await registrar(rol, tipo, datos);
    if (estado === etapa) break;
  }
  if (!critico) return;
  await registrar(mantenedor, 'hallazgo-registrado', {
    hallazgoId: randomUUID(), clase: 'no_conformidad', severidad: 'crítica',
    descripcion: 'La válvula de prueba no retiene el retorno al parar la bomba.',
    evidencias: [await subirFoto(pedir, id, fotoAntes)],
  });
  await registrar(mantenedor, 'comentario-agregado', { texto: 'Dejé la foto de la válvula y anoté la prueba de retorno.' });
  await registrar(operador, 'comentario-agregado', { texto: 'Queda pendiente la recepción hasta comprobar la corrección.' });
  await registrar(supervisor, 'comentario-agregado', { texto: 'Repetir la prueba con la válvula de reemplazo antes de cerrar el hallazgo.' });
}

function planDe(trabajo, fecha, indice, sumarDias) {
  const [inicio, fin] = trabajo.franja;
  const fechaDe = (hora) => hora < '12:00' ? sumarDias(fecha, 1) : fecha;
  const folio = `FIC-${fecha.slice(5).replace('-', '')}-${String(indice + 1).padStart(2, '0')}`;
  return {
    numeroIot: `IOT-${folio}`, numeroOrden: `ORD-${folio}`,
    empresa: trabajo.empresa, sistema: trabajo.sistema, tipo: trabajo.tipo, zona: trabajo.zona,
    descripcion: `${trabajo.descripcion} · ${marca}`,
    inicio: { fecha: fechaDe(inicio), hora: inicio }, fin: { fecha: fechaDe(fin), hora: fin },
    via: trabajo.via ?? '1', confianza: 'alta', categoriaRiesgo: trabajo.critico ? 'alta' : 'media',
    requiereCorteTraccion: trabajo.requiereCorteTraccion ?? false,
    requiereEnergia: trabajo.requiereEnergia === null ? null : false,
    fuente: { documento: `${marca} · Plan de Pilas` },
  };
}

async function sembrar(pedir, ahora, noche, sumarDias, codigoActividadBomba) {
  const paraTrabajo = registro(pedir, ahora);
  const avances = [];
  for (const desplazamiento of [-1, 0, 1]) {
    const fecha = sumarDias(noche, desplazamiento);
    for (const [indice, trabajo] of trabajos.entries()) {
      const id = randomUUID();
      const registrar = paraTrabajo(id);
      const plan = planDe(trabajo, fecha, indice, sumarDias);
      const critico = desplazamiento === 0 && trabajo.critico;
      if (critico) plan.codigoActividad = codigoActividadBomba;
      await registrar(supervisor, 'intervencion-planificada', { plan });
      if (desplazamiento === 1) continue;
      const estado = desplazamiento === -1 && ['en_curso', 'entregada', 'recibida', 'verificada'].includes(trabajo.estado)
        ? 'aprobada' : trabajo.estado;
      avances.push({ registrar, id, estado, critico });
    }
  }
  for (const { registrar, id, estado, critico } of avances) {
    await avanzar(pedir, registrar, id, estado, critico);
  }
}

async function prepararSesion(directorio) {
  const { generarCuentasDemo } = await import('../apps/api/src/rutas/cuentas-demo.ts');
  const { credenciales, entorno } = generarCuentasDemo();
  const entornoSesion = join(directorio, 'sesion.env');
  const contenido = Object.entries(entorno).map(([clave, valor]) => `${clave}='${valor}'`).join('\n');
  await writeFile(entornoSesion, contenido + '\n', { flag: 'wx', mode: 0o600 });
  return { credenciales, entornoSesion };
}

// Con --reusar, las cuentas viven en <salida>/acceso y sobreviven a cada arranque: el navegador
// recuerda la contraseña y quien presenta no tiene que volver a copiarla.
async function sesionReutilizable(padre) {
  const directorio = join(padre, 'acceso');
  await mkdir(directorio, { recursive: true, mode: 0o700 });
  const entornoSesion = join(directorio, 'sesion.env');
  const archivoCredenciales = join(directorio, 'credenciales.json');
  const existente = await readFile(entornoSesion, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (existente === undefined) {
    const nueva = await prepararSesion(directorio);
    await writeFile(archivoCredenciales, JSON.stringify(nueva.credenciales, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    return nueva;
  }
  const [{ leerConfiguracionSesion }, { credencialesCoinciden }] = await Promise.all([
    import('../apps/api/src/rutas/sesion.ts'),
    import('../apps/api/src/rutas/cuentas-demo.ts'),
  ]);
  const credenciales = JSON.parse(await readFile(archivoCredenciales, 'utf8').catch(() => 'null'));
  const configuracion = leerConfiguracionSesion(parseEnv(existente));
  if (!Array.isArray(credenciales) || !configuracion || !credencialesCoinciden(credenciales, configuracion.cuentas)) {
    throw new Error(`Las cuentas guardadas en ${directorio} no coinciden. Borra esa carpeta para generar otras.`);
  }
  return { credenciales, entornoSesion };
}

// TMP-153: ejecuciones pasadas y validadas del plan preventivo, para anclar sus próximas fechas.
async function sembrarPreventivo(pedir, noche, sumarDias) {
  for (const [codigo, dias] of historialPreventivo) {
    const actividad = actividadesPreventivas.find((fila) => fila.codigo === codigo);
    const fecha = sumarDias(noche, -dias);
    const id = randomUUID();
    // La diurna se trabaja de día, con servicio; las nocturnas, de 23:30 a 01:00 del día siguiente.
    const diurna = actividad.turno === 'diurno';
    const inicio = { fecha, hora: diurna ? '09:00' : '23:30' };
    const fin = diurna ? { fecha, hora: '11:00' } : { fecha: sumarDias(fecha, 1), hora: '01:00' };
    const registrar = registro(pedir, new Date(`${fin.fecha}T${fin.hora}:00-05:00`))(id);
    await registrar(supervisor, 'intervencion-planificada', { plan: {
      numeroIot: `IOT-${codigo}`, numeroOrden: `ORD-${codigo}`, empresa: empresaPreventiva, sistema: sistemaPreventivo,
      tipo: 'mantenimiento', zona: zonaPreventiva, codigoActividad: codigo, descripcion: `${actividad.descripcion} · ${marca}`,
      inicio, fin,
      via: '1', confianza: 'alta', categoriaRiesgo: 'media', requiereCorteTraccion: false, requiereEnergia: false,
      fuente: { documento: fuentePreventiva },
    } });
    await avanzar(pedir, registrar, id, 'aprobada', false);
  }
}

async function preparar() {
  const { values } = parseArgs({
    options: {
      salida: { type: 'string' }, ahora: { type: 'string' }, 'solo-sesion': { type: 'boolean' }, reusar: { type: 'boolean' },
    },
  });
  if (values.reusar && !values.salida) throw new Error('--reusar requiere --salida en un directorio privado.');
  if (values['solo-sesion'] && !values.salida) throw new Error('--solo-sesion requiere --salida en un directorio privado.');
  const salida = resolve(values.salida ?? tmpdir());
  await mkdir(salida, { recursive: true, mode: 0o700 });
  const padre = await realpath(salida);
  const repo = await realpath(fileURLToPath(new URL('..', import.meta.url)));
  if (padre === repo || padre.startsWith(repo + sep)) {
    throw new Error('El manifiesto de demo requiere una salida privada fuera del repositorio.');
  }
  if (values['solo-sesion']) {
    const directorio = await mkdtemp(join(padre, 'acceso-'));
    try {
      const ruta = join(directorio, 'ronda.json');
      const acceso = values.reusar ? await sesionReutilizable(padre) : await prepararSesion(directorio);
      await writeFile(ruta, JSON.stringify(acceso, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      return ruta;
    } catch (error) {
      await rm(directorio, { recursive: true, force: true });
      throw error;
    }
  }
  if (values.ahora !== undefined && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(values.ahora)) {
    throw new Error('--ahora requiere una fecha y hora ISO con zona.');
  }
  const ahora = values.ahora === undefined ? new Date() : new Date(values.ahora);
  if (!Number.isFinite(+ahora)) throw new Error('--ahora no es un instante válido.');

  const [
    { createApp }, { openDatabase }, { mimeExcel }, { columnas }, { nocheActual, sumarDias }, libroGuion,
  ] = await Promise.all([
    import('../apps/api/src/app.ts'),
    import('../apps/api/src/database.ts'),
    import('../apps/api/src/rutas/importar.ts'),
    import('../packages/dominio/src/importacion/libro.ts'),
    import('../packages/dominio/src/conflictos/tiempo.ts'),
    import('../fixtures/sinteticos/guion-demo/libro.ts'),
  ]);
  const noche = nocheActual(ahora);
  const directorio = await mkdtemp(join(padre, 'pilas-ronda-'));
  const base = join(directorio, 'pilas.db');
  const evidencias = join(directorio, 'evidencias');
  try {
    await mkdir(evidencias);
    process.env.EVIDENCIAS_DIR = evidencias;
    // La siembra usa una API local en este proceso. El servidor se inicia por separado.
    for (const tipo of ['EVENTOS', 'EVIDENCIAS', 'IMPORTACIONES']) {
      process.env[`API_TASA_${tipo}_ACTOR`] = '1000000';
      process.env[`API_TASA_${tipo}_INSTALACION`] = '1000000';
    }
    const db = openDatabase(base);
    try {
      const pedir = await conectar(createApp(db, { configuracionSesion: null }));
      const { guion, codigoActividadBomba } = await cargarGuion(pedir, noche, libroGuion, mimeExcel, columnas);
      await sembrar(pedir, ahora, noche, sumarDias, codigoActividadBomba);
      await sembrarPreventivo(pedir, noche, sumarDias);
      const acceso = values.reusar ? await sesionReutilizable(padre) : await prepararSesion(directorio);
      const manifiesto = { marca, noche, base, evidencias, guion, ...acceso };
      const ruta = join(directorio, 'ronda.json');
      await writeFile(ruta, JSON.stringify(manifiesto, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      return ruta;
    } finally {
      db.close();
    }
  } catch (error) {
    await rm(directorio, { recursive: true, force: true });
    throw error;
  }
}

try {
  console.log(await preparar());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  retirarTsx();
}
