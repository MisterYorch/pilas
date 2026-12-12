import { describe, expect, it } from 'vitest';
import type { ProyeccionV2 } from '../sincronizacion/contrato.js';
import { derivarAvisos, type ConflictoParaAviso, type TrabajoParaAvisos } from './index.js';

const momento = '2026-12-10T04:00:00.000Z';
const posterior = '2026-12-10T04:10:00.000Z';
const hallazgo: ProyeccionV2['hallazgos'][number] = {
  hallazgoId: 'hallazgo-sintetico', clase: 'no_conformidad', descripcion: 'Ejemplo inventado.',
  severidad: 'crítica', registradoEn: posterior, abierto: true,
  correccionEventoId: null, cierreEventoId: null, cerradoEn: null,
};

function trabajo(estado: ProyeccionV2['estado'], hallazgos: ProyeccionV2['hallazgos'] = []): TrabajoParaAvisos {
  return {
    proyeccion: {
      id: 'trabajo-sintetico', estado, hallazgos,
      planResuelto: {
        entrada: {
          empresa: 'Empresa ficticia', tipo: 'mantenimiento', descripcion: 'Trabajo inventado',
          zona: 'FIC', inicio: { fecha: '2026-12-09', hora: '23:00' }, numeroIot: 'FIC-01',
        },
        zona: { codigo: 'FIC', nombre: 'Zona ficticia', tipo: 'patio', ordenLineal: 1 },
        inicioUtc: momento, finUtc: null, supuestos: [],
      },
      custodia: ['entrega', 'recepcion', 'verificacion', 'aprobacion'].map((etapa) => ({
        tipo: etapa + '-registrada', eventoId: etapa + '-ficticia',
        actor: { id: 'operador', rol: 'operador' },
        capturadoEnDispositivo: null, sincronizadoEnServidor: posterior,
      })),
    },
  };
}

describe('avisos de Pilas, con datos inventados', () => {
  it('exige evidencia confirmada para el inicio y usa un id estable', () => {
    const pendiente = { ...trabajo('planificada'), proyeccion: { ...trabajo('planificada').proyeccion, custodia: [] } };
    expect(derivarAvisos([pendiente], [], 'supervisor')).toEqual([]);
    const iniciado = { ...pendiente, inicioCampo: momento };
    expect(derivarAvisos([iniciado], [], 'supervisor')).toMatchObject([{
      id: 'trabajo-iniciado:trabajo-sintetico', tipo: 'trabajo-iniciado', momento, estadoMascota: 'trabajando',
    }]);
    expect(derivarAvisos([iniciado], [], 'operador')).toEqual([]);
  });

  it('pide recibir, verificar y aprobar al rol responsable, según la etapa actual', () => {
    expect(derivarAvisos([trabajo('entregada')], [], 'operador')).toMatchObject([
      { tipo: 'trabajo-entregado', texto: 'Trabajo entregado. Falta recibirlo.' },
    ]);
    expect(derivarAvisos([trabajo('entregada')], [], 'supervisor')).toEqual([]);
    expect(derivarAvisos([trabajo('recibida')], [], 'supervisor')).toMatchObject([
      { tipo: 'trabajo-recibido', texto: 'Trabajo recibido. Falta verificarlo.' },
    ]);
    expect(derivarAvisos([trabajo('recibida')], [], 'operador')).toEqual([]);
    expect(derivarAvisos([trabajo('verificada')], [], 'supervisor')).toMatchObject([
      { tipo: 'trabajo-verificado', texto: 'Trabajo verificado. Falta aprobarlo.' },
    ]);
    expect(derivarAvisos([trabajo('aprobada')], [], 'mantenedor')).toMatchObject([
      { tipo: 'aprobacion', estadoMascota: 'exito' },
    ]);
  });

  it('avisa del crítico vigente sin dejar de pedir la recepción y conserva el aviso de inspección al cerrar', () => {
    const critico = trabajo('entregada', [hallazgo]);
    // Una sola fórmula en toda la app (OF-FICHA r2, TMP-121): la de la compuerta, la cadena y la inspección.
    const formula = 'Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.';
    // El crítico no bloquea la recepción (acta CUX2-L2 r2, ADR 0012): el operador la registra con el crítico a la vista.
    expect(derivarAvisos([critico], [], 'operador')).toMatchObject([
      { tipo: 'entrega-bloqueada', severidad: 'critica', momento: posterior, texto: formula },
      { tipo: 'trabajo-entregado', texto: 'Trabajo entregado. Falta recibirlo.' },
    ]);
    expect(derivarAvisos([trabajo('recibida', [hallazgo])], [], 'supervisor')).toMatchObject([
      { tipo: 'entrega-bloqueada', texto: formula },
    ]);
    expect(derivarAvisos([critico], [], 'supervisor')).toMatchObject([
      { tipo: 'entrega-bloqueada', severidad: 'critica' },
    ]);
    const anterior = { ...hallazgo, hallazgoId: 'otro-hallazgo', registradoEn: momento };
    expect(derivarAvisos([trabajo('entregada', [anterior, hallazgo])], [], 'supervisor').map(({ tipo }) => tipo))
      .toEqual(['entrega-bloqueada', 'inspeccion-con-hallazgo']);
    const corregido = trabajo('entregada', [{ ...hallazgo, abierto: false }]);
    expect(derivarAvisos([corregido], [], 'operador').map(({ tipo }) => tipo)).toEqual(['trabajo-entregado']);
    expect(derivarAvisos([corregido], [], 'supervisor')).toMatchObject([
      { tipo: 'inspeccion-con-hallazgo', id: 'inspeccion-con-hallazgo:trabajo-sintetico:hallazgo-sintetico', severidad: 'info' },
    ]);
    expect(derivarAvisos([trabajo('cancelada', [hallazgo])], [], 'supervisor')).toEqual([]);
  });

  it('avisa al operador del PCC del crítico abierto en cualquier estado activo del trabajo (P1-1 de CUX2-L2 r2)', () => {
    const formula = 'Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.';
    const sinCustodia = (estado: ProyeccionV2['estado']) => {
      const base = trabajo(estado, [hallazgo]);
      return { ...base, proyeccion: { ...base.proyeccion, custodia: [] } };
    };
    const entregado = trabajo('entregada', [hallazgo]);
    const entregadoSoloEntrega = { ...entregado, proyeccion: { ...entregado.proyeccion, custodia: entregado.proyeccion.custodia.slice(0, 1) } };
    const recibido = { ...entregado, proyeccion: { ...entregado.proyeccion, estado: 'recibida' as const, custodia: entregado.proyeccion.custodia.slice(0, 2) } };
    // Un crítico del supervisor sobre un trabajo aprobado lo devuelve a `recibida` con las cuatro firmas en la custodia.
    const reabierto = trabajo('recibida', [hallazgo]);
    for (const [caso, item] of [
      ['antes de la entrega', sinCustodia('en_curso')], ['planificado', sinCustodia('planificada')],
      ['entregado', entregadoSoloEntrega], ['tras la recepción', recibido],
      ['verificado', { ...recibido, proyeccion: { ...recibido.proyeccion, estado: 'verificada' as const } }],
      ['reabierto tras la aprobación', reabierto],
    ] as const) {
      expect(derivarAvisos([item], [], 'operador').filter(({ tipo }) => tipo === 'entrega-bloqueada'), caso).toMatchObject([
        { id: 'entrega-bloqueada:trabajo-sintetico:hallazgo-sintetico', severidad: 'critica', texto: formula, estadoMascota: 'alerta' },
      ]);
    }
    expect(derivarAvisos([trabajo('aprobada', [{ ...hallazgo, abierto: false }])], [], 'operador').map(({ tipo }) => tipo))
      .toEqual(['aprobacion']);
  });

  it('identifica la confirmación de inicio por separado de la actividad de campo previa', () => {
    const previo = { ...trabajo('planificada'), inicioCampo: momento };
    const enCurso = { ...trabajo('en_curso'), inicioConfirmado: posterior, inicioCampo: momento };
    expect(derivarAvisos([previo], [], 'supervisor')[0]?.id).toBe('trabajo-iniciado:trabajo-sintetico');
    expect(derivarAvisos([enCurso], [], 'supervisor')).toMatchObject([{
      id: 'trabajo-iniciado:trabajo-sintetico:confirmado', tipo: 'trabajo-iniciado', momento: posterior,
      texto: 'Trabajo en curso. El mantenedor registró el inicio.',
    }]);
    expect(derivarAvisos([enCurso], [], 'mantenedor')).toEqual([]);
    expect(derivarAvisos([{ ...enCurso, proyeccion: trabajo('entregada').proyeccion }], [], 'supervisor')).toEqual([]);
  });

  it('identifica conflictos sin depender del orden ni de repetir la misma decisión', () => {
    const otro = { ...trabajo('planificada').proyeccion, id: 'otro-sintetico' };
    const trabajos = [trabajo('planificada'), { proyeccion: otro }];
    const par = [otro.id, trabajos[0]!.proyeccion.id];
    const conflicto: ConflictoParaAviso = { reglaId: 'R01', intervencionIds: par, severidad: 'bloquea', momento, clave: '1:3' };
    const esperado = derivarAvisos(trabajos, [conflicto], 'operador');
    expect(esperado).toMatchObject([{ tipo: 'conflicto-nuevo', severidad: 'critica', estadoMascota: 'alerta' }]);
    expect(derivarAvisos([...trabajos].reverse(), [conflicto, { ...conflicto, intervencionIds: [...par].reverse() }], 'operador'))
      .toEqual(esperado);
    expect(derivarAvisos(trabajos, [conflicto], 'mantenedor')).toEqual([]);
  });
});
