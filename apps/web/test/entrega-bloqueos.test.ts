import { describe, expect, it } from 'vitest';
import { agruparCriticos, mensajeBloqueo, enumerarPuntos } from '../src/pantallas/entrega/bloqueos.js';

// FICHA-FIX r2 (TMP-96, P2-2 y P2-3 del dictamen): concordancia de los puntos y fórmula única del bloqueo crítico.
describe('textos de bloqueo de la entrega', () => {
  it('concuerda los puntos pendientes de la lista de chequeo', () => {
    expect(enumerarPuntos(['1'])).toBe('el punto 1');
    expect(enumerarPuntos(['1', '3'])).toBe('los puntos 1 y 3');
    expect(enumerarPuntos(['1', '2', '4'])).toBe('los puntos 1, 2 y 4');
    expect(enumerarPuntos([])).toBe('los puntos pendientes');
    const numeros = new Map<string, number>();
    expect(mensajeBloqueo({ codigo: 'CHECKLIST_INCOMPLETA', mensaje: 'Completa los puntos 1 de tu lista de chequeo.' }, numeros))
      .toBe('Responde el punto 1 de tu lista de chequeo.');
    expect(mensajeBloqueo({ codigo: 'CHECKLIST_INCOMPLETA', mensaje: 'Completa los puntos 2, 5 de tu lista de chequeo.' }, numeros))
      .toBe('Responde los puntos 2 y 5 de tu lista de chequeo.');
  });

  // FICHA-ADJ r3 (P2-4): la fórmula acordada, sin número; el número queda en el enlace al hallazgo.
  it('explica qué impide un hallazgo crítico y a quién se avisa, sin mostrar su identificador', () => {
    const numeros = new Map([['h-uuid-1', 1]]);
    const texto = mensajeBloqueo({ codigo: 'R05', mensaje: 'Hallazgo crítico h-uuid-1 abierto.', referencia: 'h-uuid-1' }, numeros);
    expect(texto).toBe('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.');
    expect(texto).not.toContain('h-uuid-1');
  });

  // FICHA-ADJ r3 (P2-4): varios críticos de la misma intervención dan un solo motivo (un enlace por hallazgo).
  it('agrupa los críticos por intervención y deja los demás motivos como están', () => {
    const critico = (referencia: string, intervencionId?: string) =>
      ({ codigo: 'R05', mensaje: `Hallazgo crítico ${referencia} abierto.`, referencia, intervencionId }) as const;
    const otro = { codigo: 'CHECKLIST_INCOMPLETA', mensaje: 'Completa los puntos 2 de tu lista de chequeo.' } as const;
    const grupos = agruparCriticos([critico('h-1'), otro, critico('h-2'), critico('h-9', 'vecina')]);
    expect(grupos.map((grupo) => grupo.map(({ codigo, referencia }) => `${codigo}:${referencia ?? ''}`))).toEqual([
      ['R05:h-1', 'R05:h-2'], ['CHECKLIST_INCOMPLETA:'], ['R05:h-9'],
    ]);
    expect(agruparCriticos([])).toEqual([]);
  });
});
