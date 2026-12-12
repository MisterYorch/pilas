import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  componerNoche, conY, crearVentana, elegirNoche, evaluarConflictos, evaluarDecisiones, IntervencionSchema, ZonaSchema,
  type IntervencionConId, type Zona,
} from '../index.js';

// Fixture sintético (TMP-30): 2 eventos heredados del esqueleto, 60 intervenciones inventadas en 7 noches y 30 zonas.
const fixture = JSON.parse(readFileSync(new URL('../../../../fixtures/sinteticos/intervenciones.json', import.meta.url), 'utf8')) as {
  eventos: Array<{ id: string; tipo: string; payload: unknown }>;
};
const catalogo = JSON.parse(readFileSync(new URL('../../../../fixtures/sinteticos/zonas.json', import.meta.url), 'utf8')) as { zonas: unknown[] };
const zonas: Zona[] = catalogo.zonas.map((zona) => ZonaSchema.parse(zona));
const fuente: IntervencionConId[] = fixture.eventos
  .filter((evento) => evento.tipo === 'intervencion-programada')
  .map((evento) => ({ id: evento.id, intervencion: IntervencionSchema.parse(evento.payload) }));

test('la noche del 10 dibuja 12 trabajos de 5 empresas y explica cada choque en una frase', () => {
  const noche = componerNoche(fuente, { fecha: '2026-12-10', zonas });
  assert.equal(noche.resumen.trabajos, 12);
  assert.equal(noche.resumen.empresas, 5);
  assert.equal(noche.zonas.length, 30);
  assert.deepEqual([noche.cierre, noche.apertura], ['2026-12-10T23:00', '2026-12-11T05:30']);
  assert.deepEqual([noche.ejeDesde, noche.ejeHasta], ['2026-12-10T22:00', '2026-12-11T06:00']);
  assert.deepEqual(noche.conflictos.map(({ codigo, ordenes, reglas }) => [codigo, ordenes, reglas.map((regla) => regla.reglaId)]), [
    ['C-1', ['IOT-S-001', 'IOT-S-002'], ['R02', 'R01']],
    ['C-2', ['IOT-S-003', 'IOT-S-004'], ['R01']],
  ]);
  assert.equal(noche.conflictos[0]!.frase, 'IOT-S-001 pide corte de tracción mientras IOT-S-002 necesita energía en Interestación N-R durante 25 min (23:30–23:55).');
  assert.equal(noche.conflictos[1]!.frase, 'IOT-S-003 e IOT-S-004 coinciden 25 min en Estación Río (00:45–01:10), ambas vías.');
  assert.equal(noche.conflictos[0]!.minutos, 25);
  assert.equal(noche.resumen.bloquean, 2);
  assert.match(noche.conflictos[0]!.reglas[0]!.fuente ?? '', /EPMMQ/);
  const sinCatalogo = componerNoche(fuente, { fecha: '2026-12-10' });
  assert.deepEqual(sinCatalogo.zonas.map((zona) => zona.codigo), ['EST-N', 'INT-N-R', 'EST-R', 'EST-A', 'EST-L', 'EST-F', 'EST-B', 'EST-C', 'EST-LM', 'PAT-01']);
});

test('la apertura sale de la configuración: a las 05:00 aparece la invasión R04', () => {
  const conApertura0530 = componerNoche(fuente, { fecha: '2026-12-10', zonas });
  assert.equal(conApertura0530.conflictos.some((conflicto) => conflicto.reglas[0]!.reglaId === 'R04'), false);
  const conApertura0500 = componerNoche(fuente, { fecha: '2026-12-10', zonas, ventana: crearVentana('23:00', '05:00') });
  const invasion = conApertura0500.conflictos.find((conflicto) => conflicto.reglas[0]!.reglaId === 'R04');
  assert.equal(invasion?.frase, 'IOT-S-005 termina a las 05:10 en Estación Lago, después del límite para la apertura de las 05:00.');
  assert.deepEqual([invasion?.desde, invasion?.hasta], ['2026-12-11T05:00', '2026-12-11T05:10']);
});

test('dos intervalos que se tocan no chocan; un solape real sí', () => {
  const noche = componerNoche(fuente, { fecha: '2026-12-11', zonas });
  assert.deepEqual(noche.conflictos.map((conflicto) => conflicto.ordenes), [['IOT-S-013', 'IOT-S-014']]);
  assert.equal(noche.conflictos[0]!.frase, 'IOT-S-013 e IOT-S-014 coinciden 15 min en Estación Faro (23:30–23:45), vía 2.');
});

test('la adyacencia declarada produce una alerta R01 entre tramos contiguos', () => {
  const [conflicto] = componerNoche(fuente, { fecha: '2026-12-13', zonas }).conflictos;
  assert.equal(conflicto?.severidad, 'alerta');
  assert.equal(conflicto?.frase, 'IOT-S-029 en Estación Brisa e IOT-S-030 en Pozo P-03, zona contigua, coinciden 15 min (00:30–00:45), vía 1.');
});

test('la hora que no consta queda por verificar y se oculta con confianza alta, sin desaparecer del resumen', () => {
  const porDefecto = componerNoche(fuente, { fecha: '2026-12-14', zonas });
  assert.equal(porDefecto.conflictos.length, 0);
  assert.equal(porDefecto.resumen.ocultosPorConfianza, 1);
  assert.equal(porDefecto.resumen.horaNoConsta, 1);
  const todos = componerNoche(fuente, { fecha: '2026-12-14', zonas, filtros: { confianza: 'baja' } });
  const [pendiente] = todos.conflictos;
  assert.equal(pendiente?.decision, 'indeterminado');
  assert.equal(pendiente?.confianza, 'baja');
  assert.deepEqual(pendiente?.pendientes, ['la hora de inicio de IOT-S-037', 'la hora de fin de IOT-S-037']);
  const trabajo = todos.trabajos.find((candidato) => candidato.orden === 'IOT-S-037');
  assert.deepEqual([trabajo?.inicioConsta, trabajo?.finConsta, trabajo?.inicio, trabajo?.fin], [false, false, '2026-12-14T23:00', '2026-12-15T05:30']);
});

test('TMP-77 R01 distingue zona igual y contigua sin afirmar solape si faltan horas', () => {
  const fecha = '2026-11-18';
  const estacion = { codigo: 'Z-FIC', nombre: 'Estación Faro Ficticia', tipo: 'estacion', ordenLineal: 1, adyacentes: ['T-FIC'] };
  const tramo = { codigo: 'T-FIC', nombre: 'Tramo Isla Ficticio', tipo: 'interestacion', ordenLineal: 2 };
  const base = { empresa: 'Empresa sintética', tipo: 'prueba', inicio: { fecha }, fin: { fecha }, descripcion: 'Ensayo ficticio', confianza: 'alta' };
  const a = IntervencionSchema.parse({ ...base, numeroOrden: 'SINT-A', zona: estacion });
  for (const [b, relacion] of [
    [IntervencionSchema.parse({ ...base, numeroOrden: 'SINT-D', zona: estacion, via: '2' }), /misma zona/],
    [IntervencionSchema.parse({ ...base, numeroOrden: 'SINT-B', zona: tramo, via: '2' }), /zonas contiguas/],
  ] as const) {
    const [cruce] = componerNoche([a, b].map((intervencion) => ({ id: intervencion.numeroOrden!, intervencion })), {
      fecha, filtros: { confianza: 'baja' },
    }).conflictos;
    assert.equal(cruce?.decision, 'indeterminado');
    const r01 = cruce!.reglas.find(({ reglaId }) => reglaId === 'R01')!;
    for (const mensaje of [cruce!.frase, r01.explicacion, r01.explicacionCatalogo]) {
      assert.match(mensaje, /cruce potencial/i);
      assert.match(mensaje, relacion);
      assert.match(mensaje, /la hora de inicio de SINT-A/);
      assert.match(mensaje, new RegExp(`la hora de fin de ${b.numeroOrden}`));
      assert.match(mensaje, /la vía de SINT-A/);
      assert.doesNotMatch(mensaje, /coinciden|390|minutos|\bmin\b/);
    }
    assert.equal(cruce!.desdeConsta, false);
    assert.equal(cruce!.hastaConsta, false);
    assert.equal(evaluarDecisiones([{ ...a, via: '2' }, b])[0]?.conflicto.decision, 'indeterminado');
  }
});

test('filtrar por empresa no borra el choque con otra empresa: la contraparte sigue visible', () => {
  const noche = componerNoche(fuente, { fecha: '2026-12-10', zonas, filtros: { empresas: ['Empresa Energía'] } });
  assert.deepEqual(noche.conflictos.map((conflicto) => conflicto.codigo), ['C-1']);
  assert.ok(noche.trabajos.some((trabajo) => trabajo.orden === 'IOT-S-002' && trabajo.empresa === 'Empresa Señales'));
  assert.equal(noche.trabajos.some((trabajo) => trabajo.orden === 'IOT-S-003'), false);
  const porZona = componerNoche(fuente, { fecha: '2026-12-10', zonas, filtros: { zonas: ['EST-R'] } });
  assert.deepEqual(porZona.conflictos.map((conflicto) => conflicto.codigo), ['C-2']);
});

test('elige la noche de hoy, la siguiente con trabajos o la última', () => {
  const noches = ['2026-12-10', '2026-12-11', '2026-12-16'];
  assert.equal(elegirNoche(noches, '2026-12-11'), '2026-12-11');
  assert.equal(elegirNoche(noches, '2026-12-12'), '2026-12-16');
  assert.equal(elegirNoche(noches, '2026-12-20'), '2026-12-16');
  assert.equal(elegirNoche([], '2026-12-20'), undefined);
});

test('la conjunción usa «e» ante IOT e Interestación y «y» ante el resto', () => {
  assert.deepEqual(['IOT-S-002', 'Interestación A-B', 'hielo', 'Estación Río', 'ambas'].map(conY), ['e', 'e', 'y', 'y', 'y']);
});

test('la ventana debe cruzar la medianoche', () => {
  assert.throws(() => crearVentana('05:00', '23:00'), RangeError);
  assert.throws(() => crearVentana('23:00', '5:30'), RangeError);
});

test('R02 queda por verificar si no consta el corte frente a un trabajo que pide energía', () => {
  const zona = { codigo: 'INT-X-Y', nombre: 'Interestación X-Y', tipo: 'interestacion' as const, ordenLineal: 1 };
  const base = { empresa: 'Empresa Prueba', tipo: 'prueba' as const, zona, via: '1' as const, descripcion: 'Sintético', fin: { hora: '23:30' } };
  const conflictos = evaluarDecisiones([
    IntervencionSchema.parse({ ...base, numeroIot: 'SINT-ENERGIA', inicio: { fecha: '2026-12-10', hora: '23:00' }, requiereEnergia: true }),
    IntervencionSchema.parse({ ...base, numeroIot: 'SINT-DUDA', inicio: { fecha: '2026-12-10', hora: '23:10' }, requiereCorteTraccion: null }),
  ]).map(({ conflicto }) => conflicto);
  const r02 = conflictos.find((conflicto) => conflicto.reglaId === 'R02');
  assert.equal(r02?.decision, 'indeterminado');
  assert.match(r02?.explicacion ?? '', /no consta si SINT-DUDA requiere corte de tracción/);
});

test('3 000 intervenciones en una sola noche (caso extremo, más de 60 000 choques) se componen en el servidor en menos de 2,5 s', () => {
  const masivas: IntervencionConId[] = [];
  for (let posicion = 0; posicion < 3000; posicion++) {
    const zona = zonas[posicion % zonas.length]!;
    const minuto = (posicion * 7) % 360;
    const inicio = 23 * 60 + minuto;
    const fin = inicio + 20 + (posicion % 40);
    const hora = (total: number) => `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    const fecha = (total: number) => (total >= 24 * 60 ? '2026-12-11' : '2026-12-10');
    masivas.push({
      id: `masiva-${posicion}`,
      intervencion: IntervencionSchema.parse({
        numeroIot: `SINT-${posicion}`, empresa: `Empresa ${posicion % 5}`, tipo: 'mantenimiento', descripcion: 'Carga sintética',
        inicio: { fecha: fecha(inicio), hora: hora(inicio) }, fin: { fecha: fecha(fin), hora: hora(fin) },
        zona, via: posicion % 3 === 0 ? 'ambas' : String(1 + (posicion % 2)),
        requiereCorteTraccion: posicion % 11 === 0, requiereEnergia: posicion % 13 === 0,
      }),
    });
  }
  const inicio = performance.now();
  const noche = componerNoche(masivas, { fecha: '2026-12-10', zonas, filtros: { confianza: 'baja' } });
  const duracion = performance.now() - inicio;
  assert.equal(noche.resumen.trabajos, 3000);
  assert.ok(noche.conflictos.length > 50_000, `se esperaban muchos choques, hubo ${noche.conflictos.length}`);
  assert.ok(duracion < 2500, `componer 3 000 trabajos tardó ${Math.round(duracion)} ms`);
});

// TMP-51 · cierres del dictamen NO-GO de C-NOCHE. Casos sintéticos.
const sintetica = (extra: Record<string, unknown>) => IntervencionSchema.parse({
  empresa: 'Empresa Prueba', tipo: 'prueba', descripcion: 'Sintético', via: '1',
  zona: { codigo: 'EST-P', nombre: 'Estación Prueba', tipo: 'estacion', ordenLineal: 1 }, ...extra,
});

test('P1-2 · evaluarConflictos conserva la semántica de pares de aprobación y Entrega: R04 no aparece por tener un vecino', () => {
  const tarde = sintetica({ numeroIot: 'SINT-TARDE', inicio: { fecha: '2026-12-11', hora: '04:30' }, fin: { fecha: '2026-12-11', hora: '05:45' } });
  const otraVia = sintetica({ numeroIot: 'SINT-VIA2', via: '2', inicio: { fecha: '2026-12-11', hora: '04:00' }, fin: { fecha: '2026-12-11', hora: '05:00' } });
  assert.deepEqual(evaluarConflictos([tarde]), []);
  assert.deepEqual(evaluarConflictos([tarde, otraVia]), []);
  // La vista de la noche sí evalúa R04, una vez y solo en el trabajo que invade la apertura.
  const r04 = evaluarDecisiones([tarde, otraVia]).filter(({ conflicto }) => conflicto.reglaId === 'R04');
  assert.deepEqual(r04.map(({ indices }) => indices), [[0]]);
});

test('P1-3 · un par mixto (R01 alerta confirmada y R02 por confirmar) no se cuenta como bloqueo confirmado', () => {
  const contigua = { codigo: 'EST-Q', nombre: 'Estación Q', tipo: 'estacion', ordenLineal: 2 };
  const fuenteMixta: IntervencionConId[] = [
    { id: 'corte', intervencion: sintetica({ numeroIot: 'SINT-CORTE', inicio: { fecha: '2026-12-10', hora: '23:30' }, fin: { hora: '23:55' }, requiereCorteTraccion: true }) },
    { id: 'duda', intervencion: sintetica({ numeroIot: 'SINT-DUDA', zona: contigua, inicio: { fecha: '2026-12-10', hora: '23:30' }, fin: { hora: '23:55' }, requiereEnergia: null }) },
  ];
  const noche = componerNoche(fuenteMixta, { fecha: '2026-12-10' });
  const [mixto] = noche.conflictos;
  assert.equal(noche.conflictos.length, 1);
  assert.deepEqual([mixto?.decision, mixto?.severidad, mixto?.confianza], ['conflicto', 'alerta', 'alta']);
  assert.deepEqual(mixto?.reglas.map(({ reglaId, decision, confianza, pendientes }) => [reglaId, decision, confianza, pendientes]), [
    ['R01', 'conflicto', 'alta', []],
    ['R02', 'indeterminado', 'baja', ['si SINT-DUDA requiere energía']],
  ]);
  assert.deepEqual(mixto?.pendientes, ['si SINT-DUDA requiere energía']);
  assert.match(mixto?.frase ?? '', /coinciden 25 min/);
  assert.match(mixto?.frase ?? '', /Por confirmar el corte de tracción frente a energía: falta saber si SINT-DUDA requiere energía\.$/);
  assert.equal(noche.resumen.bloquean, 0);
  assert.equal(noche.resumen.porVerificar, 1);

  const pendientes = componerNoche(fuenteMixta, { fecha: '2026-12-10', filtros: { soloPendientes: true } });
  assert.deepEqual(pendientes.conflictos, noche.conflictos);
  assert.equal(pendientes.resumen.porConfirmar, 1);
});

test('TMP-77 r2 P3-1 · pendientes incluye conflictos por debajo del umbral y excluye los confirmados', () => {
  const pendientes = componerNoche(fuente, { fecha: '2026-12-14', zonas, filtros: { confianza: 'alta', soloPendientes: true } });
  assert.deepEqual(pendientes.conflictos.map(({ decision, confianza }) => [decision, confianza]), [['indeterminado', 'baja']]);
  assert.equal(pendientes.resumen.porConfirmar, 1);
  assert.equal(pendientes.resumen.ocultosPorConfianza, 0);

  const confirmados = componerNoche(fuente, { fecha: '2026-12-10', zonas, filtros: { soloPendientes: true } });
  assert.deepEqual(confirmados.conflictos, []);
});

test('P1-4 · el R04 por confirmar no afirma horas: enumera ambos extremos que faltan y el trabajo sabe que su choque está oculto', () => {
  const porDefecto = componerNoche(fuente, { fecha: '2026-12-14', zonas });
  assert.equal(porDefecto.trabajos.find((trabajo) => trabajo.orden === 'IOT-S-037')?.conflictosOcultos, 1);
  assert.ok(porDefecto.trabajos.filter((trabajo) => trabajo.orden !== 'IOT-S-037').every((trabajo) => trabajo.conflictosOcultos === 0));
  const [pendiente] = componerNoche(fuente, { fecha: '2026-12-14', zonas, filtros: { confianza: 'baja' } }).conflictos;
  const r04 = pendiente?.reglas.find((regla) => regla.reglaId === 'R04');
  assert.ok(r04);
  for (const texto of [r04.explicacion, r04.explicacionCatalogo, pendiente!.frase]) {
    assert.doesNotMatch(texto, /termina a|después del límite/);
  }
  assert.match(r04.explicacionCatalogo, /^No constan la hora de inicio ni la de fin de IOT-S-037; no se puede comprobar que termine antes del límite de restitución 05:30/);
  assert.deepEqual(r04.pendientes, ['la hora de inicio de IOT-S-037', 'la hora de fin de IOT-S-037']);
  assert.deepEqual([pendiente?.desdeConsta, pendiente?.hastaConsta], [false, false]);
});

test('P1-4 · un R02 con el inicio supuesto por la ventana marca la hora y la duración como estimadas', () => {
  const tramo = { codigo: 'INT-P-Q', nombre: 'Interestación P-Q', tipo: 'interestacion', ordenLineal: 1 };
  const [choque] = componerNoche([
    { id: 'corte', intervencion: sintetica({ numeroIot: 'SINT-CORTE', zona: tramo, inicio: { fecha: '2026-12-10' }, fin: { fecha: '2026-12-10', hora: '23:40' }, requiereCorteTraccion: true }) },
    { id: 'energia', intervencion: sintetica({ numeroIot: 'SINT-ENERGIA', zona: tramo, inicio: { fecha: '2026-12-10', hora: '23:00' }, fin: { hora: '23:50' }, requiereEnergia: true }) },
  ], { fecha: '2026-12-10', filtros: { confianza: 'media' } }).conflictos;
  assert.equal(choque?.decision, 'conflicto');
  assert.equal(choque?.confianza, 'media');
  assert.deepEqual([choque?.desdeConsta, choque?.hastaConsta], [false, true]);
  assert.equal(choque?.frase, 'SINT-CORTE pide corte de tracción mientras SINT-ENERGIA necesita energía en Interestación P-Q durante unos 40 min estimados (23:00 supuesta–23:40). Hora supuesta con la ventana nocturna: falta la hora de inicio de SINT-CORTE.');
  assert.deepEqual(choque?.reglas.map(({ reglaId, confianza, decision }) => [reglaId, confianza, decision]), [
    ['R02', 'media', 'conflicto'], ['R01', 'baja', 'indeterminado'],
  ]);
});

test('P1-3 · un R04 confirmado solo depende de la hora de fin: el inicio supuesto no le baja la confianza ni lo oculta', () => {
  const noche = componerNoche([
    { id: 'tarde', intervencion: sintetica({ numeroIot: 'SINT-TARDE', inicio: { fecha: '2026-12-10' }, fin: { fecha: '2026-12-11', hora: '05:50' } }) },
  ], { fecha: '2026-12-10' });
  const [invasion] = noche.conflictos;
  assert.equal(noche.resumen.ocultosPorConfianza, 0);
  assert.deepEqual([invasion?.decision, invasion?.severidad, invasion?.confianza, invasion?.desdeConsta, invasion?.hastaConsta], ['conflicto', 'bloquea', 'alta', true, true]);
  assert.deepEqual(invasion?.pendientes, []);
  assert.deepEqual(invasion?.reglas.map(({ reglaId, confianza, pendientes }) => [reglaId, confianza, pendientes]), [['R04', 'alta', []]]);
});
