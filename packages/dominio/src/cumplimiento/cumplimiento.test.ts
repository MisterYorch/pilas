import { expect, test } from 'vitest';
import { evaluarCumplimiento, type IntervencionEnCorte } from './index.js';

const rango = { desde: '2026-12-09T05:00:00.000Z', hasta: '2026-12-11T05:00:00.000Z' };
const plan = {
  empresa: 'Empresa Ficticia', sistema: 'Sistema A', inicioUtc: rango.desde,
  referencia: 'ORD-01', descripcion: 'Revisión sintética',
  estado: 'planificada', motivoCancelacion: null, hallazgos: [],
} satisfies Omit<IntervencionEnCorte, 'id'>;

const conforme = {
  id: '0001', clase: 'no_conformidad', severidad: 'mayor', descripcion: 'Caso sintético',
  registradoEn: '2026-12-10T00:10:00.000Z', cerradoEn: null, evidencias: ['foto-a', 'foto-b', 'foto-a'],
} as const;

test('usa los límites semiabiertos, agrupa claves normalizadas y explica el denominador', () => {
  const intervenciones: IntervencionEnCorte[] = [
    { ...plan, id: '01', estado: 'aprobada' },
    { ...plan, id: '02', empresa: ' empresa ficticia ', sistema: 'sistema a', estado: 'recibida' },
    { ...plan, id: '03', estado: 'cancelada', motivoCancelacion: 'Cancelación sintética', hallazgos: [conforme] },
    { ...plan, id: '04', inicioUtc: null },
    { ...plan, id: '05', inicioUtc: rango.hasta, estado: 'aprobada', hallazgos: [conforme] },
    { ...plan, id: '06', inicioUtc: '2026-12-09T04:59:59.999Z', estado: 'aprobada' },
  ];
  const informe = evaluarCumplimiento({ corteSeq: '9007199254740993', intervenciones }, rango);
  expect(informe.trabajos.map(({ intervencionId, estado }) => [intervencionId, estado])).toEqual([
    ['01', 'aprobado'], ['02', 'pendiente'], ['03', 'cancelado'], ['04', 'sin_hora'],
  ]);
  expect(informe.cumplimiento).toEqual([{
    empresa: 'Empresa Ficticia', sistema: 'Sistema A', programadas: 3,
    denominador: 2, numerador: 1, excluidas: 1, proporcion: 0.5,
    versionCriterio: 'plan-aprobado-v1', corteSeq: '9007199254740993',
  }]);
  expect(informe.exclusiones).toEqual([
    { intervencionId: '03', empresa: 'Empresa Ficticia', sistema: 'Sistema A', inicioUtc: rango.desde, codigo: 'CANCELADA', motivo: 'Cancelación sintética' },
    { intervencionId: '04', empresa: 'Empresa Ficticia', sistema: 'Sistema A', inicioUtc: null, codigo: 'INICIO_INDETERMINADO', motivo: 'Hora no consta.' },
  ]);
  expect(informe.metadatos.inicioIndeterminado).toBe(1);
  expect(informe.hallazgos).toEqual([expect.objectContaining({ intervencionId: '03', hallazgoId: '0001', evidenciaCantidad: 2, estado: 'abierto' })]);
  expect(informe.noConformidades).toEqual(informe.hallazgos);
  expect(evaluarCumplimiento({ corteSeq: '9007199254740993', intervenciones: intervenciones.toReversed() }, rango)).toEqual(informe);
});

test('sin sistema se conserva como grupo y un denominador cero deja el ratio vacío', () => {
  const informe = evaluarCumplimiento({ corteSeq: '1', intervenciones: [
    { ...plan, id: '01', sistema: null, estado: 'cancelada', motivoCancelacion: 'Dato sintético' },
  ] }, rango);
  expect(informe.cumplimiento).toMatchObject([{ sistema: 'Sin sistema', numerador: 0, denominador: 0, proporcion: null }]);
});
