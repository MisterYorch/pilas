import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { readFile } from 'node:fs/promises';
import { join, win32 } from 'node:path';
import { test } from 'node:test';
import {
  ARCHIVOS_MODELO, dentroDe, elegirModo, evaluarFirewall, explicar, leerAntecedentes, limpiarRondas, perfilDeRed,
  raiz, raizModelo, validarNoche,
} from './sala-laptop-comun.mjs';

test('dentroDe distingue subcarpetas de vecinas y de otras unidades', () => {
  assert.equal(dentroDe('/a/b/c', '/a/b'), true);
  assert.equal(dentroDe('/a/bc', '/a/b'), false);
  assert.equal(dentroDe('/x', '/a/b'), false);
});

test('dentroDe con rutas de Windows: subcarpeta, vecina, otra unidad y UNC', () => {
  const dentroWin = (ruta, carpeta) => {
    const desde = win32.relative(carpeta, ruta);
    return !win32.isAbsolute(desde) && desde.split(/[\\/]/)[0] !== '..';
  };
  // Misma regla que dentroDe, con la implementación win32 de path.
  assert.equal(dentroWin('C:\\Users\\a\\Pilas\\fixtures\\x.xlsx', 'C:\\Users\\a\\Pilas'), true);
  assert.equal(dentroWin('c:\\users\\A\\pilas\\x', 'C:\\Users\\a\\Pilas'), true);
  assert.equal(dentroWin('C:\\Users\\a\\PilasPrivado\\x.json', 'C:\\Users\\a\\Pilas'), false);
  assert.equal(dentroWin('D:\\Pilas\\x', 'C:\\Users\\a\\Pilas'), false);
  assert.equal(dentroWin('\\\\srv\\comp\\x', 'C:\\Users\\a\\Pilas'), false);
  assert.match(dentroDe.toString(), /relative\(carpeta, ruta\)/);
});

test('la copia de tamaños del modelo coincide con modelo-config.ts de la API', async () => {
  const fuente = await readFile(join(raiz, 'apps', 'api', 'src', 'rutas', 'busqueda', 'modelo-config.ts'), 'utf8');
  const enApi = [...fuente.matchAll(/nombre: '([^']+)'.*?bytes: (\d+)/g)].map(([, nombre, bytes]) => ({ nombre, bytes: Number(bytes) }));
  assert.deepEqual(ARCHIVOS_MODELO, enApi);
  assert.match(fuente, /'Xenova\/multilingual-e5-small'/);
});

test('raizModelo acepta la raíz o la carpeta del modelo y rechaza copias incompletas', async () => {
  const base = await mkdtemp(join(tmpdir(), 'sala-modelo-test-'));
  try {
    const carpeta = join(base, 'Xenova', 'multilingual-e5-small');
    await mkdir(join(carpeta, 'onnx'), { recursive: true });
    for (const { nombre, bytes } of ARCHIVOS_MODELO) {
      await writeFile(join(carpeta, nombre), Buffer.alloc(nombre.endsWith('.onnx') ? 10 : bytes));
    }
    await assert.rejects(raizModelo(base), /incompleto/);
    const onnx = ARCHIVOS_MODELO.find(({ nombre }) => nombre.endsWith('.onnx'));
    await writeFile(join(carpeta, onnx.nombre), Buffer.alloc(onnx.bytes));
    assert.equal(await raizModelo(base), base);
    assert.equal(await raizModelo(carpeta), base);
    await assert.rejects(raizModelo(join(base, 'no-existe')), /No existe/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('leerAntecedentes valida sin volcar el contenido y rechaza archivos dentro del repo', async () => {
  const base = await mkdtemp(join(tmpdir(), 'sala-antecedentes-test-'));
  const escribir = async (nombre, datos) => {
    const archivo = join(base, nombre);
    await writeFile(archivo, typeof datos === 'string' ? datos : JSON.stringify(datos));
    return archivo;
  };
  try {
    const bueno = await escribir('a.json', [
      { id: 'F-1', titulo: 'Bomba sintética sin presión', descripcion: 'Texto inventado', referencia: 'R-1' },
      { id: 'I-1', titulo: 'Incidente inventado', tipo: 'incidente' },
    ]);
    assert.deepEqual(await leerAntecedentes(bueno), [
      { tipo: 'falla', id: 'F-1', titulo: 'Bomba sintética sin presión', descripcion: 'Texto inventado', referencia: 'R-1' },
      { tipo: 'incidente', id: 'I-1', titulo: 'Incidente inventado', descripcion: null, referencia: null },
    ]);
    await assert.rejects(leerAntecedentes(await escribir('b.json', '{no')), /no es JSON válido/);
    await assert.rejects(leerAntecedentes(await escribir('c.json', [])), /al menos un antecedente/);
    await assert.rejects(leerAntecedentes(await escribir('d.json', [{ id: 'x', titulo: 'SECRETO' }, { id: 'x', titulo: 'SECRETO' }])),
      (error) => /n\.º 2 repite/.test(error.message) && !error.message.includes('SECRETO'));
    await assert.rejects(leerAntecedentes(await escribir('e.json', [{ id: 'x', titulo: 'T', tipo: 'otro' }])), /tipo no válido/);
    await assert.rejects(leerAntecedentes(await escribir('f.json', [{ id: '', titulo: 'T' }])), /n\.º 1 necesita un id/);
    await assert.rejects(leerAntecedentes(join(raiz, 'package.json')), /fuera del repositorio/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('evaluarFirewall exige la regla mínima del perfil de la red del hotspot', () => {
  const nodo = 'C:\\Program Files\\nodejs\\node.exe';
  const perfiles = ['Domain', 'Private', 'Public'].map((Nombre) => ({ Nombre, Activo: 'True', Reglas: 'True' }));
  const regla = { Nombre: 'Pilas-Sala', Protocolo: 'TCP', Puertos: ['15151'], Local: ['192.168.137.1'], Programa: nodo, Perfil: 'Public' };
  const estados = (datos) => evaluarFirewall({ Perfiles: perfiles, Reglas: [], Bloqueos: [], ...datos },
    { ip: '192.168.137.1', webPort: 15151, nodo }).map(([estado]) => estado);
  assert.equal(perfilDeRed(''), 'Public');
  assert.equal(perfilDeRed('DomainAuthenticated'), 'Domain');
  assert.deepEqual(estados({ Categoria: '', Reglas: [regla] }), ['OK', 'OK']);
  // Regla solo Pública con la red en Privada: ya no pasa por «todos los perfiles» (P2-2 de r2).
  assert.deepEqual(estados({ Categoria: 'Private', Reglas: [regla] }), ['OK', 'FALTA']);
  assert.deepEqual(estados({ Categoria: 'Private', Reglas: [{ ...regla, Perfil: 'Private, Public' }] }), ['OK', 'OK']);
  assert.deepEqual(estados({ Categoria: '', Reglas: [{ ...regla, Local: ['10.0.0.5'] }] }), ['OK', 'FALTA']);
  assert.deepEqual(estados({ Categoria: '', Reglas: [{ ...regla, Programa: 'C:\\otro\\node.exe' }] }), ['OK', 'FALTA']);
  assert.deepEqual(estados({ Categoria: '', Reglas: [{ ...regla, Programa: '%ProgramFiles%\\nodejs\\node.exe' }] }), ['OK', 'OK']);
  assert.deepEqual(estados({ Categoria: '' }), ['OK', 'FALTA']);
  const bloqueo = { Nombre: '{abc}', Visible: 'node.exe', Perfil: 'Public', Origen: 'Local' };
  assert.deepEqual(estados({ Categoria: '', Reglas: [regla], Bloqueos: [bloqueo] }), ['OK', 'OK', 'FALTA']);
  assert.deepEqual(estados({ Categoria: 'Private', Reglas: [{ ...regla, Perfil: 'Any' }], Bloqueos: [bloqueo] }), ['OK', 'OK']);
  const cerrado = perfiles.map((p) => (p.Nombre === 'Public' ? { ...p, Reglas: 'False' } : p));
  assert.deepEqual(evaluarFirewall({ Categoria: '', Perfiles: cerrado, Reglas: [regla], Bloqueos: [] },
    { ip: '192.168.137.1', webPort: 15151, nodo }).map(([e]) => e), ['OK', 'OK', 'FALTA']);
  const [, , [, , arreglo]] = evaluarFirewall({ Categoria: '', Perfiles: perfiles, Reglas: [regla], Bloqueos: [bloqueo] },
    { ip: '192.168.137.1', webPort: 15151, nodo });
  assert.match(arreglo, /Disable-NetFirewallRule -Name '\{abc\}'.*Enable-NetFirewallRule -Name '\{abc\}'/);
});

test('validarNoche acepta solo fechas reales AAAA-MM-DD', () => {
  assert.equal(validarNoche('2026-12-11'), '2026-12-11');
  for (const mala of ['2026-13-40', '10-12-2026', '2026-02-30', '', undefined]) {
    assert.throws(() => validarNoche(mala), /AAAA-MM-DD/);
  }
});

test('elegirModo: un solo modo, sintética por defecto y noche y empresa con datos del Excel', () => {
  assert.equal(elegirModo({}), 'sintetica');
  assert.equal(elegirModo({ vacia: true, noche: '2026-12-10', empresa: 'Taller' }), 'vacia');
  assert.equal(elegirModo({ lote: 'x.xlsx', noche: '2026-12-10', empresa: 'Taller' }), 'lote');
  assert.throws(() => elegirModo({ vacia: true, lote: 'x.xlsx' }), /un solo modo/);
  assert.throws(() => elegirModo({ vacia: true, sintetica: true }), /un solo modo/);
  assert.throws(() => elegirModo({ vacia: true, noche: '2026-12-10' }), /--empresa/);
  assert.throws(() => elegirModo({ lote: 'x.xlsx', empresa: 'Taller' }), /--noche/);
});

test('explicar traduce los errores de red y TLS', () => {
  assert.match(explicar({ code: 'ECONNREFUSED' }), /nadie escucha/);
  assert.match(explicar(new Error('unable to verify the first certificate')), /rootCA\.pem/);
  assert.match(explicar({ code: 'EADDRINUSE' }), /ocupado/);
  assert.equal(explicar(new Error('Mensaje propio.')), 'Mensaje propio.');
});

test('limpiarRondas borra huérfanas y viejas, y respeta la sala viva y las recientes', async () => {
  const base = await mkdtemp(join(tmpdir(), 'sala-laptop-test-'));
  try {
    const crear = async (nombre, pid) => {
      await mkdir(join(base, nombre));
      if (pid !== undefined) await writeFile(join(base, nombre, 'sala.pid'), String(pid));
    };
    await crear('pilas-sala-huerfana', 2 ** 22 + 12345);
    await crear('pilas-sala-viva', process.ppid);
    await crear('pilas-sala-reciente');
    await crear('pilas-sala-vieja');
    await crear('otra-cosa');
    const hace = new Date(Date.now() - 3600_000);
    await utimes(join(base, 'pilas-sala-vieja'), hace, hace);
    assert.equal(await limpiarRondas(base), 2);
    assert.deepEqual((await readdir(base)).sort(), ['otra-cosa', 'pilas-sala-reciente', 'pilas-sala-viva']);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
