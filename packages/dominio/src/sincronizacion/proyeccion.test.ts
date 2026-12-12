import { expect, test } from 'vitest';
import { type EventoConfirmadoV2 } from './contrato.js';
import { reducirEventoV2 } from './proyeccion.js';

const alta: EventoConfirmadoV2 = {
  id: 'd9d54f70-2414-4904-a562-c115a6764951',
  intervencionId: '91cddb96-54ae-4cde-aa12-85e2ef74097a',
  esquema: 2, version: 1, seq: '12', tipo: 'intervencion-planificada',
  dispositivoId: null, capturadoEnDispositivo: null, sincronizadoEnServidor: '2026-12-09T00:00:00.000Z',
  actor: { id: 'supervisor', rol: 'supervisor' }, revisionPermisos: '1', avisos: [], importacionId: null,
  datos: {
    planResuelto: {
      entrada: {
        numeroOrden: 'S-1', empresa: 'Empresa Ficticia', tipo: 'inspeccion', descripcion: 'Inspección sintética',
        zona: 'S-1', inicio: { fecha: '2026-12-09' },
      },
      zona: { codigo: 'S-1', nombre: 'Zona sintética', tipo: 'estacion', ordenLineal: 1 },
      inicioUtc: null, finUtc: null, supuestos: ['Hora no consta.'],
    },
    checklist: [], versionCatalogo: 1,
  },
};

test('reconstruye de forma determinista, conserva la hora desconocida y exige la versión previa', () => {
  const cancelacion: EventoConfirmadoV2 = {
    ...alta, id: '0fbd03d6-1f8a-44ec-9d3d-5d265576d8ca', seq: '18', version: 2,
    tipo: 'intervencion-cancelada', datos: { motivo: 'Cancelación de prueba' },
    sincronizadoEnServidor: '2026-12-08T00:00:00.000Z',
  };
  const planificada = reducirEventoV2(undefined, alta);
  const primera = reducirEventoV2(planificada, cancelacion);
  expect(primera).toEqual(reducirEventoV2(reducirEventoV2(undefined, alta), cancelacion));
  expect(primera).toMatchObject({ estado: 'cancelada', version: 2, ultimoSeq: '18', planResuelto: { inicioUtc: null } });
  expect(planificada.estado).toBe('planificada');
  expect(() => reducirEventoV2(undefined, cancelacion)).toThrow('Falta un evento anterior');
});

test('el inicio avanza la versión y cambia la fase sin firmar una entrega', () => {
  const planificada = reducirEventoV2(undefined, alta);
  const inicio: EventoConfirmadoV2 = {
    ...alta, id: '0fbd03d6-1f8a-44ec-9d3f-5d265576d8ca',
    tipo: 'intervencion-iniciada', datos: {}, seq: '13', version: 2,
    actor: { id: 'mantenedor', rol: 'mantenedor' },
  };
  const enCurso = reducirEventoV2(planificada, inicio);
  expect(enCurso).toEqual({ ...planificada, estado: 'en_curso', version: 2, ultimoSeq: '13' });
  expect(planificada.estado).toBe('planificada');
  expect(reducirEventoV2(enCurso, {
    ...inicio, tipo: 'entrega-registrada', seq: '14', version: 3,
  })).toMatchObject({ estado: 'entregada', custodia: [{ tipo: 'entrega-registrada' }] });
});
