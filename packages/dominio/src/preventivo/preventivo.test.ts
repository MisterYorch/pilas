import { describe, expect, test } from 'vitest';
import {
  proyectarPreventivo, sumarMeses, pasoDeRecurrencia, type ActividadPlan, type IntervencionRealizada,
} from './index.js';

// Datos inventados: un sistema de bombeo de prueba.
const empresa = 'Empresa Ficticia';
const sistema = 'Bombeo de prueba';
const actividad = (codigo: string, periodicidadDias: number | null, extra: Partial<ActividadPlan> = {}): ActividadPlan => ({
  codigo, empresa, sistema, descripcion: `Actividad ${codigo}`, periodicidadDias, ...extra,
});
const validada = (codigoActividad: string, fecha: string, estado = 'aprobada', referencia = `IOT-${codigoActividad}`): IntervencionRealizada => ({
  codigoActividad, empresa, fecha, estado, referencia,
});
const todas = (proyeccion: ReturnType<typeof proyectarPreventivo>) => proyeccion.semanas.flatMap(({ fechas }) => fechas);

describe('pasos y meses de calendario', () => {
  test('P1-4: sin unidad de calendario se conservan los días', () => {
    expect(pasoDeRecurrencia(90)).toEqual({ unidad: 'dia', cantidad: 90 });
    expect(pasoDeRecurrencia(7)).toEqual({ unidad: 'dia', cantidad: 7 });
  });

  test.each([['Mensual', 30, 1], ['Trimestral', 90, 3], ['Semestral', 180, 6], ['Anual', 365, 12]] as const)(
    '%s declara meses de calendario', (texto, dias, cantidad) => {
      expect(pasoDeRecurrencia(dias, texto)).toEqual({ unidad: 'mes', cantidad });
    },
  );

  test('el fin de mes se ajusta al último día y cruza de año', () => {
    expect(sumarMeses('2027-01-31', 1)).toBe('2027-02-28');
    expect(sumarMeses('2028-01-31', 1)).toBe('2028-02-29');
    expect(sumarMeses('2026-12-15', 1)).toBe('2027-01-15');
    expect(sumarMeses('2026-11-30', 3)).toBe('2027-02-28');
    expect(sumarMeses('2026-03-10', -4)).toBe('2025-11-10');
  });
});

describe('proyectarPreventivo', () => {
  test('P1-4: desde el 31 de enero un mes y 30 días llegan a fechas distintas', () => {
    const actividades = [
      actividad('DIAS', 30, { periodicidadTexto: 'Cada 30 días' }),
      actividad('MES', 30, { periodicidadTexto: 'Mensual' }),
    ];
    const hechas = actividades.map(({ codigo }) => validada(codigo, '2027-01-31'));
    expect(todas(proyectarPreventivo(actividades, hechas, '2027-02-27', 1))
      .map(({ codigoActividad, fecha }) => [codigoActividad, fecha])).toEqual([
      ['MES', '2027-02-28'], ['DIAS', '2027-03-02'],
    ]);
  });

  test('mensual desde la última intervención validada, con cruce de año', () => {
    const proyeccion = proyectarPreventivo([actividad('BOM-M', 30, { periodicidadTexto: 'Mensual' })],
      [validada('BOM-M', '2026-11-20')], '2026-12-10', 10);
    expect(proyeccion.hasta).toBe('2027-02-18');
    expect(todas(proyeccion).map(({ fecha }) => fecha)).toEqual(['2026-12-20', '2027-01-20']);
    const [primera] = todas(proyeccion);
    expect(primera).toMatchObject({
      origen: 'ultima-intervencion', ancla: '2026-11-20', anclaReferencia: 'IOT-BOM-M', vencida: false, diasVencida: 0,
      paso: { unidad: 'mes', cantidad: 1 }, fechaPrevista: '2026-12-20', cuentaDesde: '2026-11-20',
    });
    expect(proyeccion.semanas[1]!.fechas.map(({ fecha }) => fecha)).toEqual(['2026-12-20']);
    expect(proyeccion.semanas[5]!.fechas.map(({ fecha }) => fecha)).toEqual(['2027-01-20']);
  });

  test('trimestral y semestral cuentan desde la última validada; el día del mes no deriva', () => {
    const proyeccion = proyectarPreventivo(
      [actividad('BOM-T', 90, { periodicidadTexto: 'Trimestral' }), actividad('BOM-S', 180, { periodicidadTexto: 'Semestral' })],
      [validada('BOM-T', '2026-11-30'), validada('BOM-S', '2026-06-15')],
      '2026-12-01', 26,
    );
    expect(proyeccion.hasta).toBe('2027-06-01');
    const porCodigo = (codigo: string) => todas(proyeccion).filter(({ codigoActividad }) => codigoActividad === codigo).map(({ fecha }) => fecha);
    expect(porCodigo('BOM-T')).toEqual(['2027-02-28', '2027-05-30']);
    expect(porCodigo('BOM-S')).toEqual(['2026-12-15']);
    expect(todas(proyeccion).every(({ vencida }) => !vencida)).toBe(true);
  });

  test('anual con cruce de año y sin intervención: ancla en el inicio del plan', () => {
    const proyeccion = proyectarPreventivo([actividad('BOM-A', 365)], [], '2026-12-28', 2, { inicioPlan: '2026-12-31' });
    expect(todas(proyeccion)).toEqual([expect.objectContaining({
      fecha: '2026-12-31', origen: 'plan', ancla: '2026-12-31', anclaReferencia: null, vencida: false,
    })]);
    const siguienteAnio = proyectarPreventivo([actividad('BOM-A', 365, { periodicidadTexto: 'Anual' })],
      [validada('BOM-A', '2026-01-05')], '2026-12-28', 2);
    expect(todas(siguienteAnio).map(({ fecha, vencida }) => [fecha, vencida])).toEqual([['2027-01-05', false]]);
    expect(siguienteAnio.semanas[1]!.fechas).toHaveLength(1);
  });

  test('sin inicio de plan ni intervención, la primera fecha es desde', () => {
    const proyeccion = proyectarPreventivo([actividad('BOM-M', 30)], [], '2026-12-10', 1);
    expect(todas(proyeccion)).toEqual([expect.objectContaining({ fecha: '2026-12-10', origen: 'plan', ancla: '2026-12-10', vencida: false })]);
  });

  test('P1-3: consultar una vencida dos días seguidos conserva las fechas futuras de su cadencia', () => {
    const actividades = [actividad('BOM-M', 30, { periodicidadTexto: 'Mensual' })];
    const historial = [validada('BOM-M', '2026-08-05')];
    for (const [desde, diasVencida] of [['2026-12-10', 96], ['2026-12-11', 97]] as const) {
      const [vencida, ...futuras] = todas(proyectarPreventivo(actividades, historial, desde, 10));
      expect(vencida).toMatchObject({ fecha: desde, fechaPrevista: '2026-09-05', vencida: true, diasVencida });
      expect(futuras.map(({ fecha, fechaPrevista, vencida, cuentaDesde }) => [fecha, fechaPrevista, vencida, cuentaDesde])).toEqual([
        ['2027-01-05', '2027-01-05', false, '2026-08-05'],
        ['2027-02-05', '2027-02-05', false, '2026-08-05'],
      ]);
    }
  });

  test('P1-1: sin ejecución validada, un inicio del plan dentro del período es la primera sugerencia', () => {
    const [fila] = todas(proyectarPreventivo([actividad('BOM-T', 90)], [], '2026-12-10', 2, { inicioPlan: '2026-12-15' }));
    expect(fila).toMatchObject({
      origen: 'plan', fecha: '2026-12-15', fechaPrevista: '2026-12-15', primeraFecha: true, vencida: false, diasVencida: 0, ciclosPendientes: 0,
    });
  });

  test('solo cuentan las validadas de la misma actividad y empresa; gana la más reciente', () => {
    const proyeccion = proyectarPreventivo([actividad('BOM-M', 30, { periodicidadTexto: 'Mensual' })], [
      validada('BOM-M', '2026-11-25', 'entregada'),
      validada('BOM-M', '2026-11-28', 'cancelada'),
      validada('BOM-M', '2026-10-01', 'verificada', 'IOT-VIEJA'),
      validada('BOM-M', '2026-11-10', 'aprobada', 'IOT-NUEVA'),
      { codigoActividad: 'BOM-M', empresa: 'Otra Empresa', fecha: '2026-12-01', estado: 'aprobada' },
      { codigoActividad: ' bom-m ', empresa: 'empresa ficticia', fecha: '2026-11-05', estado: 'aprobada' },
    ], '2026-12-01', 2);
    expect(todas(proyeccion)).toEqual([expect.objectContaining({ fecha: '2026-12-10', ancla: '2026-11-10', anclaReferencia: 'IOT-NUEVA' })]);
  });

  test('sin periodicidad numérica no inventa fechas y devuelve el texto original', () => {
    const proyeccion = proyectarPreventivo([
      actividad('BOM-X', null, { periodicidadTexto: 'Según horas de marcha' }),
      actividad('BOM-Y', null, { periodicidadTexto: 'mensual' }),
      actividad('BOM-Z', null),
    ], [validada('BOM-X', '2026-11-01')], '2026-12-10', 4);
    expect(todas(proyeccion)).toEqual([]);
    expect(proyeccion.sinPeriodicidad).toEqual([
      expect.objectContaining({ codigoActividad: 'BOM-X', periodicidadTexto: 'Según horas de marcha' }),
      expect.objectContaining({ codigoActividad: 'BOM-Y', periodicidadTexto: 'mensual' }),
      expect.objectContaining({ codigoActividad: 'BOM-Z', periodicidadTexto: null }),
    ]);
  });

  test('turno nocturno: empieza a las 23:00 y cruza la medianoche con su duración', () => {
    const [noche] = todas(proyectarPreventivo([actividad('BOM-N', 30, { turno: 'nocturno', duracionMin: 240 })], [], '2026-12-31', 1));
    expect(noche).toMatchObject({
      fecha: '2026-12-31', turno: 'nocturno', inicio: '2026-12-31T23:00', fin: '2027-01-01T03:00',
      cruzaMedianoche: true, excedeApertura: false, duracionMin: 240,
    });
    const [larga] = todas(proyectarPreventivo([actividad('BOM-L', 30, { turno: 'nocturno', duracionMin: 420 })], [], '2026-12-10', 1));
    expect(larga).toMatchObject({ fin: '2026-12-11T06:00', excedeApertura: true });
    const [sinDuracion] = todas(proyectarPreventivo([actividad('BOM-D', 30, { turno: 'nocturno' })], [], '2026-12-10', 1));
    expect(sinDuracion).toMatchObject({ inicio: '2026-12-10T23:00', fin: null, cruzaMedianoche: false });
    const [diurna] = todas(proyectarPreventivo([actividad('BOM-E', 30, { turno: 'diurno', duracionMin: 60 })], [], '2026-12-10', 1));
    expect(diurna).toMatchObject({ turno: 'diurno', inicio: null, fin: null, duracionMin: 60 });
  });

  test('ordena por fecha, vencidas primero, y agrupa por semanas desde el día pedido', () => {
    const proyeccion = proyectarPreventivo([
      actividad('BOM-B', 30, { periodicidadTexto: 'Mensual' }), actividad('BOM-A', 7), actividad('BOM-V', 30),
    ], [validada('BOM-B', '2026-11-12'), validada('BOM-V', '2026-10-01'), validada('BOM-A', '2026-12-05')], '2026-12-10', 2);
    expect(proyeccion.semanas.map(({ numero, inicio, fin }) => [numero, inicio, fin])).toEqual([
      [1, '2026-12-10', '2026-12-16'], [2, '2026-12-17', '2026-12-23'],
    ]);
    expect(proyeccion.semanas[0]!.fechas.map(({ codigoActividad, fecha, vencida }) => [codigoActividad, fecha, vencida])).toEqual([
      ['BOM-V', '2026-12-10', true], ['BOM-A', '2026-12-12', false], ['BOM-B', '2026-12-12', false],
    ]);
    expect(proyeccion.semanas[1]!.fechas.map(({ codigoActividad, fecha }) => [codigoActividad, fecha])).toEqual([['BOM-A', '2026-12-19']]);
  });

  test('ignora actividades repetidas y valida los parámetros', () => {
    expect(todas(proyectarPreventivo([actividad('BOM-M', 30), actividad('bom-m', 7)], [], '2026-12-10', 1))).toHaveLength(1);
    expect(() => proyectarPreventivo([], [], '2026-02-30', 1)).toThrow(RangeError);
    expect(() => proyectarPreventivo([], [], '2026-12-10', 0)).toThrow(RangeError);
    expect(() => proyectarPreventivo([], [], '2026-12-10', 27)).toThrow(RangeError);
    expect(() => proyectarPreventivo([], [], '2026-12-10', 1, { inicioPlan: 'ayer' })).toThrow(RangeError);
  });
});

// TMP-153 r3 · Datos inventados. Capturas con desfase de Guayaquil.
const capturada = (codigoActividad: string, capturadoEn: string, referencia = `IOT-${codigoActividad}`) =>
  ({ codigoActividad, empresa, capturadoEn, estado: 'aprobada', referencia }) as IntervencionRealizada;

describe('r3 · P1-A: el ancla nocturna es la noche de servicio', () => {
  test('12 ciclos mensuales seguidos, entregando después de medianoche, no corren ni un día', () => {
    const actividades = [actividad('BOM-N', 30, { periodicidadTexto: 'Mensual', turno: 'nocturno', duracionMin: 110 })];
    // Noche del sáb 7-nov-2026: de 23:20 a 01:10 del 8-nov.
    const historial = [capturada('BOM-N', '2026-11-08T01:10:00-05:00')];
    const noches: string[] = [];
    let desde = '2026-11-09';
    for (let ciclo = 0; ciclo < 12; ciclo += 1) {
      const [siguiente] = todas(proyectarPreventivo(actividades, historial, desde, 6));
      expect(siguiente, `ciclo ${ciclo + 1}`).toMatchObject({ origen: 'ultima-intervencion', vencida: false });
      noches.push(siguiente!.fecha);
      // Se trabaja la noche sugerida y la entrega se captura a las 00:50 del día siguiente.
      const manana = new Date(Date.parse(`${siguiente!.fecha}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      historial.push(capturada('BOM-N', `${manana}T00:50:00-05:00`));
      desde = new Date(Date.parse(`${manana}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    }
    expect(noches).toEqual([
      '2026-12-07', '2027-01-07', '2027-02-07', '2027-03-07', '2027-04-07', '2027-05-07',
      '2027-06-07', '2027-07-07', '2027-08-07', '2027-09-07', '2027-10-07', '2027-11-07',
    ]);
  });

  test('una captura antes de medianoche o pasada la apertura sigue siendo la misma noche', () => {
    const nocturna = [actividad('BOM-N', 30, { periodicidadTexto: 'Mensual', turno: 'nocturno' })];
    for (const captura of ['2026-11-07T23:20:00-05:00', '2026-11-08T06:10:00-05:00', '2026-11-08T09:10:00+03:00']) {
      expect(todas(proyectarPreventivo(nocturna, [capturada('BOM-N', captura)], '2026-12-01', 2))[0], captura)
        .toMatchObject({ ancla: '2026-11-07', fecha: '2026-12-07' });
    }
  });

  test('una diurna ancla en su día civil, aunque se capture por la mañana', () => {
    const diurna = [actividad('BOM-D', 30, { periodicidadTexto: 'Mensual', turno: 'diurno' })];
    expect(todas(proyectarPreventivo(diurna, [capturada('BOM-D', '2026-11-08T09:15:00-05:00')], '2026-12-01', 2))[0])
      .toMatchObject({ ancla: '2026-11-08', fecha: '2026-12-08' });
  });

  test('sin turno declarado, lo capturado antes de la apertura pertenece a la noche anterior', () => {
    const sinTurno = [actividad('BOM-T', 30, { periodicidadTexto: 'Mensual' })];
    expect(todas(proyectarPreventivo(sinTurno, [capturada('BOM-T', '2026-11-08T01:10:00-05:00')], '2026-12-01', 2))[0])
      .toMatchObject({ ancla: '2026-11-07' });
    expect(todas(proyectarPreventivo(sinTurno, [capturada('BOM-T', '2026-11-08T10:00:00-05:00')], '2026-12-01', 2))[0])
      .toMatchObject({ ancla: '2026-11-08' });
  });

  test('P3-2: en un empate de día gana la captura más tardía, sin importar el orden ni el desfase', () => {
    const nocturna = [actividad('BOM-N', 30, { periodicidadTexto: 'Mensual', turno: 'nocturno' })];
    const temprana = capturada('BOM-N', '2026-11-07T23:30:00-05:00', 'IOT-TEMPRANA');
    const tardia = capturada('BOM-N', '2026-11-07T20:00:00-10:00', 'IOT-TARDIA');
    for (const historial of [[temprana, tardia], [tardia, temprana]]) {
      expect(todas(proyectarPreventivo(nocturna, historial, '2026-12-01', 2))[0]).toMatchObject({ anclaReferencia: 'IOT-TARDIA' });
    }
  });
});

describe('r3 · P1-B: los ciclos no hechos se marcan y nada se sugiere en el pasado', () => {
  test('plan iniciado el 1-oct, sin ejecución, consultado el 10-dic', () => {
    const proyeccion = proyectarPreventivo([actividad('BOM-M', 30, { periodicidadTexto: 'Mensual' })], [], '2026-12-10', 6,
      { inicioPlan: '2026-10-01' });
    expect(todas(proyeccion).map(({ fecha, fechaPrevista, vencida, ciclosPendientes, primeraFecha }) =>
      [fecha, fechaPrevista, vencida, ciclosPendientes, primeraFecha])).toEqual([
      ['2026-12-10', '2026-10-01', true, 3, false],
      ['2027-01-01', '2027-01-01', false, 0, false],
    ]);
  });

  test('alta el 10-dic y consulta el 11-dic: ninguna fila cae antes de su semana', () => {
    const proyeccion = proyectarPreventivo([actividad('BOM-T', 90, { periodicidadTexto: 'Trimestral' })], [], '2026-12-11', 4,
      { inicioPlan: '2026-12-10' });
    for (const semana of proyeccion.semanas) {
      for (const fila of semana.fechas) expect(fila.fecha >= semana.inicio && fila.fecha <= semana.fin).toBe(true);
    }
    expect(todas(proyeccion)).toEqual([expect.objectContaining({
      fecha: '2026-12-11', fechaPrevista: '2026-12-10', vencida: true, diasVencida: 1, ciclosPendientes: 1, origen: 'plan',
    })]);
  });

  test('con ejecución validada también cuenta los ciclos que faltan', () => {
    const [vencida] = todas(proyectarPreventivo([actividad('BOM-M', 30, { periodicidadTexto: 'Mensual' })],
      [validada('BOM-M', '2026-08-05')], '2026-12-10', 2));
    expect(vencida).toMatchObject({ fechaPrevista: '2026-09-05', vencida: true, ciclosPendientes: 4 });
  });

  test('P3-1: una fecha cercana o coincidente con la reprogramación se distingue como condicional', () => {
    const actividades = [actividad('BOM-M', 30, { periodicidadTexto: 'Mensual' })];
    const historial = [validada('BOM-M', '2026-08-05')];
    for (const desde of ['2026-12-04', '2026-12-05']) {
      expect(todas(proyectarPreventivo(actividades, historial, desde, 6)), desde).toEqual([
        expect.objectContaining({ fecha: desde, fechaPrevista: '2026-09-05', vencida: true }),
        expect.objectContaining({ fecha: '2026-12-05', vencida: false, condicionadaAReprogramacion: true }),
        expect.objectContaining({ fecha: '2027-01-05', vencida: false, condicionadaAReprogramacion: true }),
      ]);
    }
  });
});

describe('r3 · P2-1: otras formas de escribir el mes', () => {
  test.each([
    ['Cada mes', 30, 1], ['cada mes', 31, 1], ['1 mes', 30, 1], ['Mensualmente', 30, 1], ['MENSUAL', 30, 1],
    ['Cada 3 meses', 90, 3], ['3 meses', 90, 3], ['Trimestralmente', 90, 3], ['trimestralmente', 91, 3],
    ['Bimestralmente', 60, 2], ['Cada 6 meses', 180, 6], ['Semestralmente', 180, 6],
    ['Cada año', 365, 12], ['Cada Año', 365, 12], ['cada ano', 365, 12], ['Anualmente', 365, 12], ['1 vez al año', 365, 12],
    ['Una vez al año', 365, 12], ['Cada 2 años', 730, 24], ['3M', 90, 3],
  ] as const)('«%s» cuenta meses de calendario', (texto, dias, cantidad) => {
    expect(pasoDeRecurrencia(dias, texto)).toEqual({ unidad: 'mes', cantidad });
  });

  test('«cada N días», semanas y textos sin unidad siguen en días', () => {
    expect(pasoDeRecurrencia(30, 'Cada 30 días')).toEqual({ unidad: 'dia', cantidad: 30 });
    expect(pasoDeRecurrencia(30, 'cada 30 dias')).toEqual({ unidad: 'dia', cantidad: 30 });
    expect(pasoDeRecurrencia(7, 'Semanal')).toEqual({ unidad: 'dia', cantidad: 7 });
    expect(pasoDeRecurrencia(90, 'Según horas de marcha')).toEqual({ unidad: 'dia', cantidad: 90 });
    // «N veces al año/mes» no es un mes de calendario: se conservan los días declarados.
    expect(pasoDeRecurrencia(180, '2 veces al año')).toEqual({ unidad: 'dia', cantidad: 180 });
    expect(pasoDeRecurrencia(15, 'Dos veces al mes')).toEqual({ unidad: 'dia', cantidad: 15 });
  });

  test('«Cada 3 meses» desde el 15-nov cae el 15-feb y no el 13-feb', () => {
    const [fila] = todas(proyectarPreventivo([actividad('BOM-T', 90, { periodicidadTexto: 'Cada 3 meses' })],
      [validada('BOM-T', '2026-11-15')], '2027-02-01', 4));
    expect(fila).toMatchObject({ fecha: '2027-02-15' });
  });
});

describe('r4 · regresiones del dictamen', () => {
  test('P1-2: el 5-ene aparece en el tramo común a las consultas del 21 y del 22-dic', () => {
    const actividades = [actividad('BOM-M', 30, { periodicidadTexto: 'Mensual' })];
    const historial = [validada('BOM-M', '2026-08-05')];
    const consultas = ['2026-12-21', '2026-12-22'].map((desde) => proyectarPreventivo(actividades, historial, desde, 12));
    for (const consulta of consultas) {
      const cadencia = todas(consulta).filter(({ fecha, vencida }) =>
        !vencida && fecha >= '2026-12-22' && fecha < consultas[0]!.hasta);
      expect(cadencia.map(({ fecha }) => fecha), consulta.desde).toEqual(['2027-01-05', '2027-02-05', '2027-03-05']);
    }
  });

  test.each([
    ['Cada trimestre', 90, 3, '2027-02-15'],
    ['Cada 2 trimestres', 180, 6, '2027-05-15'],
    ['Cada semestre', 180, 6, '2027-05-15'],
    ['Cada 2 semestres', 365, 12, '2027-11-15'],
  ] as const)('P2-1: %s proyecta en meses de calendario', (periodicidadTexto, dias, cantidad, fecha) => {
    const [primera] = todas(proyectarPreventivo([actividad('BOM', dias, { periodicidadTexto })],
      [validada('BOM', '2026-11-15')], fecha, 1));
    expect(primera).toMatchObject({ fecha, fechaPrevista: fecha, paso: { unidad: 'mes', cantidad }, vencida: false });
  });

  test('P2-1: el intervalo explícito en días prevalece ante una unidad de calendario', () => {
    expect(pasoDeRecurrencia(90, 'Cada 30 días durante el trimestre')).toEqual({ unidad: 'dia', cantidad: 30 });
  });
});
