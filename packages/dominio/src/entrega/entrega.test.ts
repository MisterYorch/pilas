import { describe, expect, test } from 'vitest';
import { evaluarEntrega, proyectarEntrega, type EventoCadena } from './index.js';

const adjunto = 'a'.repeat(64);
const foto = 'b'.repeat(64);
const fecha = '2026-12-10T09:20:00.000Z';
function evento<T extends EventoCadena['tipo']>(
  tipo: T,
  rol: EventoCadena['actor']['rol'],
  datos: EventoCadena<T>['datos'],
  actor = rol as string,
): EventoCadena<T> {
  return { tipo, id: tipo, actor: { id: actor, rol }, capturadoEnDispositivo: fecha, sincronizadoEnServidor: fecha, datos } as EventoCadena<T>;
}

const alta = evento('intervencion-planificada', 'supervisor', { checklist: [] });
const hallazgo = evento('hallazgo-registrado', 'supervisor', {
  hallazgoId: 'H-07', descripcion: 'Se observa una fijación suelta.', severidad: 'crítica', evidencias: [adjunto],
});
const correccion = evento('hallazgo-corregido', 'mantenedor', {
  hallazgoId: 'H-07', descripcion: 'Se ajustó la fijación.', evidencias: [foto],
});
const cierre = evento('hallazgo-cerrado', 'supervisor', {
  hallazgoId: 'H-07', correccionEventoId: correccion.id,
});
const entrega = evento('entrega-registrada', 'mantenedor', { evidencias: [adjunto] });
const recepcion = evento('recepcion-registrada', 'operador', {});
const verificacion = evento('verificacion-registrada', 'supervisor', {});
const aprobacion = evento('aprobacion-registrada', 'supervisor', {});
const contexto = { evidenciasDisponibles: new Set([adjunto, foto]), incidenciasTramo: [] };
const evaluar = (eventos: EventoCadena[], propuesta: Parameters<typeof evaluarEntrega>[1]) =>
  evaluarEntrega(proyectarEntrega(eventos)!, propuesta, contexto);

describe('entrega de vía', () => {
  test('proyecta las cuatro etapas en orden de confirmación y conserva marcas de custodia', () => {
    const eventos = [alta, entrega, recepcion, verificacion, aprobacion];
    expect(eventos.map((_, i) => proyectarEntrega(eventos.slice(0, i + 1))?.estado))
      .toEqual(['planificada', 'entregada', 'recibida', 'verificada', 'aprobada']);
    expect(proyectarEntrega(eventos)?.custodia.map((paso) => paso.id)).toEqual(eventos.slice(1).map((paso) => paso.id));
    expect(proyectarEntrega(eventos)).toEqual(proyectarEntrega(eventos));
    expect(evaluar([alta], recepcion)).toContainEqual(expect.objectContaining({ codigo: 'ETAPA_INVALIDA' }));
    expect(evaluar([alta, entrega], { ...recepcion, actor: entrega.actor }))
      .toContainEqual(expect.objectContaining({ codigo: 'ROL' }));
  });

  test('R05 bloquea verificación y aprobación, no la recepción del operador, e identifica el hallazgo exacto', () => {
    for (const [eventos, propuesta] of [
      [[alta, entrega, recepcion, hallazgo], verificacion],
      [[alta, entrega, recepcion, verificacion, hallazgo], aprobacion],
    ] as const) {
      expect(evaluar([...eventos], propuesta)).toContainEqual(expect.objectContaining({ codigo: 'R05', referencia: 'H-07' }));
    }
    // Acta CUX2-L2 r2 y ADR 0012: el operador recibe con el crítico a la vista; Pilas no retiene la recepción.
    expect(evaluar([alta, hallazgo, entrega], recepcion)).toEqual([]);
    expect(evaluar([alta, entrega, hallazgo, correccion, cierre], recepcion)).toEqual([]);
  });

  test('R06 normaliza la identidad y requiere a otro supervisor tras una corrección propia', () => {
    const firma = { ...verificacion, actor: { id: '  MANTENEDOR ', rol: 'supervisor' as const } };
    expect(evaluar([alta, entrega, recepcion], firma)).toContainEqual(expect.objectContaining({ codigo: 'R06' }));
    const autor = evento('hallazgo-corregido', 'supervisor', { hallazgoId: 'H-07', descripcion: 'Ajuste.', evidencias: [foto] });
    expect(evaluar([alta, hallazgo, autor], { ...cierre, datos: { hallazgoId: 'H-07', correccionEventoId: autor.id } }))
      .toContainEqual(expect.objectContaining({ codigo: 'R06' }));
  });

  test('R07 rechaza una corrección ausente, distinta de la vigente o con evidencia no disponible', () => {
    expect(evaluar([alta, hallazgo], cierre)).toContainEqual(expect.objectContaining({ codigo: 'R07' }));
    const nueva = { ...correccion, id: 'segunda-correccion' };
    expect(evaluar([alta, hallazgo, correccion, nueva], cierre)).toContainEqual(expect.objectContaining({ codigo: 'R07' }));
    expect(evaluarEntrega(proyectarEntrega([alta, hallazgo, correccion])!, cierre, { ...contexto, evidenciasDisponibles: new Set() }))
      .toContainEqual(expect.objectContaining({ codigo: 'R07' }));
  });

  test('exige checklist propia, invalida la firma con un nuevo crítico y conserva custodia', () => {
    const plan = evento('intervencion-planificada', 'supervisor', { checklist: [{ orden: 1, critico: true }] });
    expect(evaluar([plan], entrega)).toContainEqual(expect.objectContaining({ codigo: 'CHECKLIST_INCOMPLETA' }));
    const reabierta = proyectarEntrega([alta, entrega, recepcion, verificacion, aprobacion, hallazgo]);
    expect(reabierta?.estado).toBe('recibida');
    expect(reabierta?.custodia).toHaveLength(4);
  });

  test('el mantenedor entrega y el operador recibe con un crítico vinculado abierto, que sigue impidiendo verificar', () => {
    const plan = evento('intervencion-planificada', 'supervisor', {
      checklist: [{ orden: 4, critico: true, tipoRespuesta: 'si_no' }],
    });
    const respuesta = evento('respuesta-checklist', 'mantenedor', { orden: 4, valor: false });
    const vinculado = { ...hallazgo, datos: { ...hallazgo.datos, ordenChecklist: 4 } };
    expect(evaluar([plan, respuesta], entrega)).toContainEqual(expect.objectContaining({ codigo: 'CHECKLIST_INCOMPLETA' }));
    expect(evaluar([plan, vinculado], entrega)).toContainEqual(expect.objectContaining({ codigo: 'CHECKLIST_INCOMPLETA' }));
    expect(evaluar([plan, vinculado, respuesta], entrega)).toEqual([]);
    expect(evaluar([plan, vinculado, respuesta, entrega], recepcion)).toEqual([]);
    expect(evaluar([plan, vinculado, respuesta, entrega, recepcion], verificacion)).toContainEqual(
      expect.objectContaining({ codigo: 'R05', referencia: 'H-07' }),
    );
  });

  test('bloquea por incidencias de tramo y mantiene cancelación terminal', () => {
    const proyeccion = proyectarEntrega([alta, entrega, recepcion, verificacion])!;
    const conflicto = { codigo: 'CONFLICTO_TRAMO', mensaje: 'Conflicto C-2 abierto.', referencia: 'C-2' } as const;
    expect(evaluarEntrega(proyeccion, aprobacion, { ...contexto, incidenciasTramo: [conflicto] })).toContainEqual(conflicto);
    const cancelar = evento('intervencion-cancelada', 'supervisor', { motivo: 'Reprogramar.' });
    expect(proyectarEntrega([alta, cancelar])?.estado).toBe('cancelada');
    expect(evaluar([alta, cancelar], entrega)).toContainEqual(expect.objectContaining({ codigo: 'ETAPA_INVALIDA' }));
  });
});
