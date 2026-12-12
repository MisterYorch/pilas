import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import type { ConflictoNoche, ReglaAplicada, TrabajoNoche, Zona } from '@compufest/dominio';
import { identidadesDeEmpresas } from '../src/pantallas/noche/empresas.js';
import {
  agregarOcupacion, ALTO_CARRIL, ALTO_VACIO, altoCarrilPara, arribaDe, colocarTrabajos, crearEscala, marcasDeHora, rectangulosDeConflicto, tituloNoche,
  ventanaVisible,
} from '../src/pantallas/noche/geometria.js';
import {
  chipTrabajoSinConflictos, encabezadoPendientes, estadoDe, franjaDe, pendientesDeRegla, reglasPorConfirmar, textoConfianza, textoRegla, tituloDe,
} from '../src/pantallas/noche/textos.js';

const zona = (codigo: string, ordenLineal: number): Zona => ({ codigo, nombre: codigo, tipo: 'estacion', ordenLineal });
const trabajo = (id: string, zonaCodigo: string, inicio: string, fin: string, via: TrabajoNoche['via']): TrabajoNoche => ({
  id, orden: id, empresa: 'Empresa Prueba', tipo: 'inspeccion', descripcion: 'Sintético', zona: zonaCodigo, via,
  inicio, fin, inicioConsta: true, finConsta: true, confianza: 'alta', requiereCorteTraccion: false, requiereEnergia: false, categoriaRiesgo: null, conflictosOcultos: 0,
});

test('los trabajos que se cruzan en la misma vía van a subcarriles distintos; vía 1 arriba y vía 2 abajo', () => {
  const [fila, vacia] = colocarTrabajos([zona('Z1', 1), zona('Z2', 2)], [
    trabajo('b', 'Z1', '2026-12-10T23:10', '2026-12-10T23:40', '1'),
    trabajo('a', 'Z1', '2026-12-10T23:00', '2026-12-10T23:30', '1'),
    trabajo('c', 'Z1', '2026-12-10T23:30', '2026-12-10T23:50', '1'),
    trabajo('d', 'Z1', '2026-12-10T23:00', '2026-12-10T23:50', '2'),
    trabajo('e', 'Z1', '2026-12-10T23:00', '2026-12-10T23:50', null),
  ]);
  const carril = Object.fromEntries(fila!.colocaciones.map(({ trabajo: { id }, carril: valor }) => [id, valor]));
  expect(carril).toEqual({ a: 0, b: 1, c: 0, e: 2, d: 3 });
  expect(fila!.alto).toBe(4 * ALTO_CARRIL + 6);
  expect(vacia).toMatchObject({ carriles: 0, alto: ALTO_VACIO, arriba: fila!.alto });
});

test('la escala marca el cambio de fecha en la medianoche y el recuadro cubre los trabajos del choque', () => {
  const escala = crearEscala('2026-12-10T22:00', '2026-12-11T06:00');
  const marcas = marcasDeHora(escala);
  expect(marcas).toHaveLength(9);
  expect(marcas[2]).toMatchObject({ rotulo: '00:00', fecha: 'vie 11' });
  const filas = colocarTrabajos([zona('Z1', 1)], [
    trabajo('a', 'Z1', '2026-12-10T23:00', '2026-12-10T23:30', '1'),
    trabajo('b', 'Z1', '2026-12-10T23:10', '2026-12-10T23:40', '1'),
  ]);
  const [rectangulo] = rectangulosDeConflicto([{
    codigo: 'C-1', clave: 'k', trabajos: ['a', 'b'], ordenes: ['a', 'b'], zonas: ['Z1'], reglas: [], severidad: 'bloquea',
    decision: 'conflicto', frase: '', desde: '2026-12-10T23:10', hasta: '2026-12-10T23:30', desdeConsta: true, hastaConsta: true, minutos: 20, confianza: 'alta', pendientes: [],
  }], filas, escala);
  expect(rectangulo!.izquierda).toBeCloseTo((70 / 480) * 100);
  expect(rectangulo!.ancho).toBeCloseTo((20 / 480) * 100);
  expect(rectangulo!.abajo - rectangulo!.arriba).toBe(2 * ALTO_CARRIL);
});

test('la vista agregada cuenta trabajos por zona y franja de 15 minutos', () => {
  const escala = crearEscala('2026-12-10T22:00', '2026-12-11T06:00');
  const franjas = agregarOcupacion([
    trabajo('a', 'Z1', '2026-12-10T23:00', '2026-12-10T23:20', '1'),
    trabajo('b', 'Z1', '2026-12-10T23:05', '2026-12-10T23:10', '2'),
  ], escala);
  expect(franjas.map(({ cantidad }) => cantidad)).toEqual([2, 1]);
});

test('la ventana virtual dibuja solo las filas visibles con margen', () => {
  expect(ventanaVisible(3000, 0, 560, 48)).toEqual({ desde: 0, hasta: 20 });
  expect(ventanaVisible(3000, 48 * 1000, 560, 48)).toEqual({ desde: 992, hasta: 1020 });
  expect(ventanaVisible(10, 0, 560, 48)).toEqual({ desde: 0, hasta: 10 });
});

test('cada empresa recibe una placa única de dos letras y una forma, no solo un color', () => {
  const identidades = identidadesDeEmpresas(['Empresa Energía', 'Empresa Vía', 'Empresa Señales', 'Empresa Señalización', 'CAF', 'Alstom']);
  const siglas = [...identidades.values()].map(({ sigla }) => sigla);
  expect(new Set(siglas).size).toBe(siglas.length);
  expect(siglas.every((sigla) => sigla.length === 2)).toBe(true);
  expect(identidades.get('CAF')?.sigla).toBe('CA');
  expect(identidades.get('Empresa Energía')?.sigla).toBe('EN');
  expect([identidades.get('Empresa Señales')?.sigla, identidades.get('Empresa Señalización')?.sigla]).toEqual(['SE', 'SN']);
  expect(new Set([...identidades.values()].map(({ forma }) => forma)).size).toBe(6);
  expect(tituloNoche('2026-12-10')).toBe('Noche del jue 10 al vie 11 dic');
});

const conflicto = (parcial: Partial<ConflictoNoche>): ConflictoNoche => ({
  codigo: 'C-1', clave: 'k', trabajos: ['a', 'b'], ordenes: ['a', 'b'], zonas: ['Z1'], reglas: [], severidad: 'alerta',
  decision: 'conflicto', frase: 'Frase.', desde: '2026-12-10T23:00', hasta: '2026-12-10T23:40', desdeConsta: true, hastaConsta: true,
  minutos: 40, confianza: 'alta', pendientes: [], ...parcial,
});
const regla = (parcial: Partial<ReglaAplicada>): ReglaAplicada => ({
  reglaId: 'R01', tipo: 'proximidad', severidad: 'alerta', decision: 'conflicto', explicacion: 'Motor.', explicacionCatalogo: 'Catálogo.',
  parametros: {}, confianza: 'alta', pendientes: [], ...parcial,
});

test('P1-5: un rótulo que no cabe en su bloque va fuera y su subcarril le reserva el sitio', () => {
  // 1 152 px para 8 h: 2,4 px por minuto. Un trabajo de 35 min mide 84 px; «IOT-S-004» necesita más.
  const escala = crearEscala('2026-12-10T22:00', '2026-12-11T06:00');
  const medidas = { msPorPx: (escala.hasta - escala.desde) / 1152, pxPorCaracter: 9 };
  const [fila] = colocarTrabajos([zona('Z1', 1)], [
    { ...trabajo('a', 'Z1', '2026-12-10T23:00', '2026-12-10T23:35', '1'), orden: 'IOT-S-004' },
    { ...trabajo('b', 'Z1', '2026-12-10T23:36', '2026-12-10T23:56', '1'), orden: 'IOT-S-005' },
    { ...trabajo('c', 'Z1', '2026-12-11T01:00', '2026-12-11T03:00', '1'), orden: 'IOT-S-006' },
  ], { medidas });
  const porId = Object.fromEntries(fila!.colocaciones.map((colocacion) => [colocacion.trabajo.id, colocacion]));
  expect(porId.a!.rotuloFuera).toBe(true);
  expect(porId.c!.rotuloFuera).toBe(false);
  // b empieza antes de que acabe el rótulo de a: va a otro subcarril aunque los intervalos no se crucen.
  expect(porId.b!.carril).not.toBe(porId.a!.carril);
  expect(porId.c!.carril).toBe(porId.a!.carril);
});

test('P2-4: en Modo Túnel el carril sube para que la caja del trabajo mida 56 px', () => {
  const [fila] = colocarTrabajos([zona('Z1', 1)], [trabajo('a', 'Z1', '2026-12-10T23:00', '2026-12-10T23:30', '1')], { altoCarril: altoCarrilPara(56) });
  expect(altoCarrilPara(44)).toBe(ALTO_CARRIL);
  expect(altoCarrilPara(56) - 4).toBeGreaterThanOrEqual(56);
  expect(fila!.alto).toBe(altoCarrilPara(56) + 6);
  expect(arribaDe(fila!, 1)).toBe(fila!.arriba + 3 + altoCarrilPara(56));
});

test('P1-4: confianza visible por tarjeta y horas supuestas marcadas donde se leen', () => {
  expect(textoConfianza(conflicto({ confianza: 'media' }))).toBe('Confianza del cruce media');
  expect(franjaDe(conflicto({}))).toBe('23:00–23:40');
  expect(franjaDe(conflicto({ desdeConsta: false }))).toBe('23:00 (supuesta)–23:40');
  expect(franjaDe(conflicto({ hastaConsta: false }))).toBe('23:00–23:40 (supuesta)');
});

test('TMP-77 el título de R01 presenta como potencial el cruce de horas supuestas', () => {
  const base = { desdeConsta: false, reglas: [regla({ decision: 'indeterminado' })] };
  expect(tituloDe(conflicto(base))).toBe('Cruce potencial en la misma zona');
  expect(tituloDe(conflicto({ ...base, zonas: ['Z1', 'Z2'] }))).toBe('Cruce potencial en zonas contiguas');
});

test('P1-4: una regla por confirmar no afirma horas y enumera lo que falta', () => {
  const r04 = regla({
    reglaId: 'R04', tipo: 'invade-apertura', decision: 'indeterminado', severidad: 'bloquea', confianza: 'baja',
    explicacion: 'La hora de fin de IOT-S-037 no consta; no se puede comprobar que termine antes de la apertura de las 05:30.',
    explicacionCatalogo: 'IOT-S-037 termina a hora no consta, después del límite de restitución 05:30.',
    pendientes: ['la hora de inicio de IOT-S-037', 'la hora de fin de IOT-S-037'],
  });
  expect(textoRegla(r04)).toBe(r04.explicacion);
  expect(textoRegla(r04)).not.toMatch(/termina a hora no consta/);
  expect(pendientesDeRegla(r04)).toBe('Falta: la hora de inicio de IOT-S-037 · la hora de fin de IOT-S-037.');
  const r01 = regla({});
  expect(textoRegla(r01)).toBe('Catálogo.');
  expect(pendientesDeRegla(r01)).toBeUndefined();
  expect(encabezadoPendientes(1)).toBe('Falta un dato:');
  expect(encabezadoPendientes(2)).toBe('Faltan 2 datos:');
});

test('P1-3: la tarjeta mixta muestra la alerta confirmada y señala la regla pendiente', () => {
  const mixta = conflicto({
    severidad: 'alerta', decision: 'conflicto',
    reglas: [regla({}), regla({ reglaId: 'R02', tipo: 'traccion-energia', severidad: 'bloquea', decision: 'indeterminado', confianza: 'baja', pendientes: ['si b requiere energía'] })],
  });
  expect(estadoDe(mixta)).toMatchObject({ texto: 'No bloquea · revisar', tono: 'alerta' });
  expect(reglasPorConfirmar(mixta)).toBe('1 regla por confirmar');
  expect(reglasPorConfirmar(conflicto({ reglas: [regla({})] }))).toBeUndefined();
  expect(reglasPorConfirmar(conflicto({ decision: 'indeterminado', reglas: [regla({ decision: 'indeterminado' })] }))).toBeUndefined();
});

test('P1-4: el detalle de un trabajo distingue «sin conflictos» de «ocultos por el filtro»', () => {
  const base = trabajo('a', 'Z1', '2026-12-10T23:00', '2026-12-10T23:30', '1');
  expect(chipTrabajoSinConflictos({ ...base, conflictosOcultos: 1 })).toBe('Sin conflictos visibles con este filtro');
  expect(chipTrabajoSinConflictos(base)).toBe('Sin conflictos en esta noche');
});

test('una respuesta con forma de noche incompleta o de una versión anterior no se acepta como noche', async () => {
  const { esNoche } = await import('../src/pantallas/noche/datos.js');
  const zonaPrueba = { codigo: 'Z-1', nombre: 'Zona Prueba', tipo: 'estacion', ordenLineal: 1 };
  const completa = {
    fecha: '2026-12-10', noches: ['2026-12-10'], ventana: { cierre: '23:00', apertura: '05:30' }, cierre: '2026-12-10T23:00', apertura: '2026-12-11T05:30',
    ejeDesde: '2026-12-10T22:00', ejeHasta: '2026-12-11T06:00', zonas: [zonaPrueba], empresas: [], versionCatalogo: 1,
    trabajos: [{ id: 'a', conflictosOcultos: 0 }], conflictos: [{ codigo: 'C-1', reglas: [], desdeConsta: true, hastaConsta: true }],
    resumen: { trabajos: 1 }, origenVentana: 'configuracion', corteSeq: '1', generadoEn: '2026-12-10T22:00:00.000Z', sintetico: true,
  };
  expect(esNoche(completa)).toBe(true);
  // Forma reducida que otras pantallas simulan para /api/noche: sin noches, eje ni resumen.
  expect(esNoche({ fecha: '2026-12-09', apertura: '2026-12-10T05:30', zonas: [], trabajos: [], conflictos: [] })).toBe(false);
  // Copia guardada antes de TMP-51: conflictos sin extremos que constan y trabajos sin choques ocultos.
  expect(esNoche({ ...completa, conflictos: [{ codigo: 'C-1', reglas: [] }] })).toBe(false);
  expect(esNoche({ ...completa, trabajos: [{ id: 'a' }] })).toBe(false);
});


test('Línea respalda solo la respuesta que coincide con la empresa de la sesión', async () => {
  const { leerNoche } = await import('../src/pantallas/noche/datos.js');
  const consulta = 'fecha=2026-12-10';
  const signal = new AbortController().signal;
  const propia = trabajo('propia', 'Z1', '2026-12-10T23:00', '2026-12-10T23:30', '1');
  const ajena = { ...propia, id: 'ajena', empresa: 'Otra Empresa' };
  const noche = {
    fecha: '2026-12-10', noches: ['2026-12-10'], cierre: '2026-12-10T23:00', apertura: '2026-12-11T05:30',
    ejeDesde: '2026-12-10T22:00', ejeHasta: '2026-12-11T06:00', zonas: [zona('Z1', 1)],
    resumen: { trabajos: 2 }, empresas: [propia.empresa, ajena.empresa], trabajos: [propia, ajena], conflictos: [],
  };
  let caso: 'mixta' | 'propia' | 'sin-red' | 'caida' = 'mixta';
  vi.stubGlobal('fetch', vi.fn(async (entrada: RequestInfo | URL) => {
    if (caso === 'sin-red') throw new TypeError('Sin red');
    if (String(entrada) === '/api/v2/sesion') return Response.json({
      servidorId: 'servidor-sintetico-noche', revisionPermisos: 'r1',
      actor: { id: 'mantenedor', rol: 'mantenedor', empresa: 'empresa prueba' },
    });
    if (caso === 'caida') return new Response(null, { status: 503 });
    return Response.json(caso === 'propia' ? { ...noche, empresas: [propia.empresa], trabajos: [propia] } : noche);
  }));
  try {
    expect(await leerNoche(consulta, 'mantenedor', signal)).toMatchObject({ estado: 'error' });
    caso = 'sin-red';
    expect(await leerNoche(consulta, 'mantenedor', signal)).toMatchObject({ estado: 'error' });
    caso = 'propia';
    expect(await leerNoche(consulta, 'mantenedor', signal)).toMatchObject({ estado: 'lista', origen: 'servidor' });
    caso = 'caida';
    expect(await leerNoche(consulta, 'mantenedor', signal)).toMatchObject({ estado: 'lista', origen: 'dispositivo', noche: { trabajos: [propia] } });
  } finally {
    vi.unstubAllGlobals();
  }
});
