import { describe, expect, it, vi } from 'vitest';
import { ejecutarOrden, identificadoresConsulta, interpretarPregunta, reconocerOrden, sugerirOrdenes } from './index.js';
import type { FuentesAsistente, Lectura, NocheAsistente } from './index.js';

const noche: NocheAsistente = {
  fecha: '2026-12-09', apertura: '2026-12-10T05:30', corteSeq: '9',
  zonas: [{ codigo: 'Z-1', nombre: 'Zona Ámbar' }],
  trabajos: [{ id: 'ABC-1', orden: 'OT-1', descripcion: 'Revisar bomba', zona: 'Z-1', inicioConsta: true }],
  conflictos: [{ codigo: 'C-1', confianza: 'baja', frase: 'La hora no consta.', zonas: ['Z-1'] }],
};
const lectura = <T>(dato: T): Lectura<T> => ({ dato, origen: 'servidor' });
const fuentes = (): FuentesAsistente => ({
  noche: vi.fn<FuentesAsistente['noche']>(async () => lectura(noche)),
  indicadores: vi.fn<FuentesAsistente['indicadores']>(async () => lectura({
    metadatos: { corteSeq: '7' },
    hallazgos: [
      { hallazgoId: 'H-1', intervencionId: 'ABC-1', severidad: 'crítica', estado: 'abierto' },
      { hallazgoId: 'H-2', intervencionId: 'OT-2', severidad: 'crítica', estado: 'abierto' },
      { hallazgoId: 'H-3', intervencionId: 'ABC-1', severidad: 'crítica', estado: 'cerrado' },
    ],
  })),
  entrega: vi.fn<FuentesAsistente['entrega']>(async (id) => lectura({
    id, liberada: false, proyeccion: { estado: 'verificada' },
    bloqueosAprobacion: [{ codigo: 'R05', mensaje: 'Hay un crítico abierto.' }], bloqueosProximaEtapa: [],
  })),
  buscar: vi.fn<FuentesAsistente['buscar']>(async () => lectura({ modo: 'lexico', resultados: [] })),
  exportar: vi.fn<FuentesAsistente['exportar']>(async () => undefined),
  ahora: () => Date.parse('2026-12-10T10:00:00Z'),
});

describe('reconocedor de órdenes', () => {
  it.each([
    ['  ¿Qué miro esta noche? ', { tipo: 'parte' }],
    ['conflictos de esta noche', { tipo: 'choques' }],
    ['¡Buscar   Bomba Ámbar!', { tipo: 'buscar', texto: 'Bomba Ámbar' }],
    ['¿Estado de la zona Zona Ámbar?', { tipo: 'via', texto: 'Zona Ámbar' }],
    ['qué falta para aprobar OT-7-A', { tipo: 'aprobar', texto: 'OT-7-A' }],
    ['Descarga el cumplimiento', { tipo: 'exportar' }],
  ])('reconoce %s', (texto, orden) => expect(reconocerOrden(texto)).toEqual(orden));
  it.each(['busca', 'no exporta el cumplimiento', 'buscador de válvulas', 'aprobar OT-1', 'otra cosa'])(
    'rechaza %s', (texto) => expect(reconocerOrden(texto)).toBeNull(),
  );
  it('sugiere por prefijo o sinónimo y ofrece ejemplos para una entrada desconocida', () => {
    expect(sugerirOrdenes('CONFL').map(({ tipo }) => tipo)).toEqual(['choques']);
    expect(sugerirOrdenes('buscar bomba').map(({ tipo }) => tipo)).toEqual(['buscar']);
    expect(sugerirOrdenes('inventa')).toHaveLength(6);
  });

  it('preserva la intención conocida y convierte una pregunta libre en una búsqueda acotada', () => {
    expect(interpretarPregunta('¿Qué miro esta noche?')).toEqual({ tipo: 'parte' });
    expect(interpretarPregunta(' ¿Cuál es la falla del motor? ')).toEqual({ tipo: 'consulta', texto: '¿Cuál es la falla del motor?' });
    expect(interpretarPregunta('   ')).toBeNull();
    expect(interpretarPregunta('a'.repeat(301))).toBeNull();
  });

  it('prioriza sugerencias por pantalla y omite órdenes restringidas por rol', () => {
    expect(sugerirOrdenes('', { rol: 'supervisor', pantalla: 'cumplimiento' })[0]?.tipo).toBe('exportar');
    expect(sugerirOrdenes('', { rol: 'operador', pantalla: 'entrega' })[0]?.tipo).toBe('via');
    expect(sugerirOrdenes('exporta', { rol: 'mantenedor', pantalla: 'inspeccion' })
      .some(({ tipo }) => tipo === 'exportar')).toBe(false);
  });

  it('reconoce códigos completos sin convertir una fecha en identificador ni equiparar sus tildes', () => {
    expect(identificadoresConsulta('¿Qué pasó con OT-7-A y 112-209 el 2026-12-09?')).toEqual(['ot-7-a', '112-209']);
    expect(identificadoresConsulta('OT-Á-1 OT-A-1')).toEqual(['ot-á-1', 'ot-a-1']);
  });
});

describe('pasos del asistente', () => {
  it('cita solo resultados semánticos que superan el umbral', async () => {
    const f = fuentes();
    vi.mocked(f.buscar).mockResolvedValue(lectura({
      modo: 'semantico', resultados: [
        { id: 'intervencion:A-1', tipo: 'intervencion', titulo: 'Ensayo del motor', intervencionId: 'A-1', referencia: 'OT-1', puntaje: 0.90 },
        { id: 'checklist:C-1', tipo: 'checklist', titulo: 'Verificar el caudal', referencia: 'Punto 2', puntaje: 0.88 },
        { id: 'falla:F-1', tipo: 'falla', titulo: 'La válvula se abrió', puntaje: 0.63 },
      ],
    }));
    const resultado = await ejecutarOrden({ tipo: 'consulta', texto: '¿Qué pasa con la bomba?' }, f);
    expect(f.buscar).toHaveBeenCalledWith('¿Qué pasa con la bomba?', 'indice');
    expect(resultado.pasos.map(({ estado }) => estado)).toEqual(['hecho', 'hecho']);
    expect(resultado.respuesta).toMatchObject({ criterio: 'Parecido por significado', lineas: [
      { texto: 'Ensayo del motor', referencia: 'Intervención · OT-1', enlaces: [{ pantalla: 'entrega', id: 'A-1' }] },
      { texto: 'Verificar el caudal', referencia: 'Punto de checklist · Punto 2', ficha: { id: 'checklist:C-1' } },
    ] });
  });

  it.each(['semantico', 'lexico'] as const)('se abstiene si solo hay identificadores distintos en modo %s', async (modo) => {
    const f = fuentes();
    vi.mocked(f.buscar).mockResolvedValue(lectura({ modo, resultados: [
      { id: 'intervencion:IOT-S-002', titulo: 'Orden vecina', referencia: 'ORD-S-002', puntaje: 0.94 },
      { id: 'intervencion:IOT-S-070', titulo: 'ORD-S-007 figura en el texto', referencia: 'ORD-S-0070', puntaje: 0.92 },
      { id: 'intervencion:IOT-S-071', titulo: 'Orden con otro prefijo', referencia: 'X-ORD-S-007', puntaje: 0.91 },
    ] }));

    const resultado = await ejecutarOrden({ tipo: 'consulta', texto: '¿Qué pasa con ORD-S-007?' }, f);
    expect(resultado.respuesta).toMatchObject({
      titulo: 'No encontré coincidencias suficientes', lineas: [{ enlaces: [] }],
    });
  });

  it.each(['semantico', 'lexico'] as const)('cita solo la orden exacta en modo %s aunque el índice sitúe otra primero', async (modo) => {
    const f = fuentes();
    vi.mocked(f.buscar).mockResolvedValue(lectura({ modo, resultados: [
      { id: 'intervencion:IOT-S-002', titulo: 'Orden vecina', referencia: 'ORD-S-002', puntaje: 0.94 },
      { id: 'intervencion:IOT-S-007', tipo: 'intervencion', titulo: 'Inspección registrada',
        referencia: 'IOT-S-007 · ORD-S-007', intervencionId: 'IOT-S-007', puntaje: 0.25 },
    ] }));

    const resultado = await ejecutarOrden({ tipo: 'consulta', texto: '¿Qué pasa con ord-s-007?' }, f);
    expect(resultado.respuesta).toMatchObject({ criterio: 'Identificador exacto', lineas: [
      { texto: 'Inspección registrada', enlaces: [{ pantalla: 'entrega', id: 'IOT-S-007' }] },
    ] });
  });

  it('vincula el hallazgo por su ID y deja la regla en una ficha del catálogo', async () => {
    const f = fuentes();
    vi.mocked(f.buscar).mockResolvedValue(lectura({ modo: 'lexico', resultados: [
      { id: 'hallazgo:IOT-S-001:18fecbaf-f104-4e94-8abe-7fa6d79e0001', tipo: 'hallazgo', titulo: 'Abrazadera floja',
        hallazgoId: '18fecbaf-f104-4e94-8abe-7fa6d79e0001', intervencionId: 'IOT-S-001', referencia: 'Observación de inspección', puntaje: 1 },
      { id: 'regla:R05', tipo: 'regla', titulo: 'hallazgo critico abierto',
        referencia: 'R05 · Catálogo de reglas v1 · Validar con el Metro', puntaje: 1 },
    ] }));

    const hallazgo = await ejecutarOrden({ tipo: 'consulta', texto: '¿Consta una abrazadera floja?' }, f);
    expect(hallazgo.respuesta?.lineas).toMatchObject([
      { enlaces: [{ pantalla: 'entrega', id: 'IOT-S-001', hallazgoId: '18fecbaf-f104-4e94-8abe-7fa6d79e0001' }] },
    ]);
    const regla = await ejecutarOrden({ tipo: 'consulta', texto: '¿Qué dice R05?' }, f);
    expect(regla.respuesta).toMatchObject({
      criterio: 'Identificador exacto',
      lineas: [{ ficha: { id: 'regla:R05' }, referencia: expect.stringContaining('Validar con el Metro') }],
    });
  });

  it('se abstiene en BM25 si solo coinciden palabras de uso común', async () => {
    const f = fuentes();
    vi.mocked(f.buscar).mockResolvedValue(lectura({ modo: 'lexico', resultados: [
      { id: 'falla:F-1', tipo: 'falla', titulo: 'La válvula del motor', puntaje: 1.1 },
    ] }));
    const resultado = await ejecutarOrden({ tipo: 'consulta', texto: '¿Cuál es la capital de Japón?' }, f);
    expect(resultado.respuesta).toMatchObject({
      criterio: 'Coincidencia de palabras',
      titulo: 'No encontré coincidencias suficientes',
      lineas: [{ enlaces: [] }],
    });
  });

  it('conserva un antecedente con coincidencia léxica y lo vincula por ID', async () => {
    const f = fuentes();
    vi.mocked(f.buscar).mockResolvedValue(lectura({ modo: 'lexico', resultados: [
      { id: 'incidente:F-1', tipo: 'incidente', titulo: 'Motor sin alimentación', puntaje: 0.3 },
    ] }));
    const resultado = await ejecutarOrden({ tipo: 'consulta', texto: '¿Dónde está el motor?' }, f);
    expect(resultado.respuesta).toMatchObject({
      criterio: 'Coincidencia de palabras',
      lineas: [{ referencia: 'Antecedente de incidente', ficha: { id: 'incidente:F-1' } }],
    });
    expect(resultado.respuesta?.vacia).toBeUndefined();
  });

  // OF-CARCASA-P2 P2-1: la guía solo celebra si hay resultado; la respuesta vacía lo dice en el contrato.
  it.each([
    [{ tipo: 'consulta', texto: '¿Qué falta para cerrar la noche?' }, 'No encontré coincidencias suficientes'],
    [{ tipo: 'buscar', texto: 'bomba ámbar' }, 'Coincidencias por palabras'],
  ] as const)('marca como vacía la respuesta sin coincidencias de %o', async (orden, titulo) => {
    const resultado = await ejecutarOrden(orden, fuentes());
    expect(resultado.respuesta).toMatchObject({ titulo, vacia: true });
  });
  it('arma tres líneas con sus fuentes, filtra críticos y usa la apertura de la noche en Guayaquil', async () => {
    const cambio = vi.fn();
    const resultado = await ejecutarOrden({ tipo: 'parte' }, fuentes(), cambio);
    expect(resultado.respuesta?.lineas.map(({ texto }) => texto)).toEqual([
      '1 trabajo programado', 'Conflictos por confianza: 0 alta, 0 media y 1 baja', '1 crítico abierto · 30 min para la apertura',
    ]);
    expect(resultado.respuesta?.lineas[2]?.enlaces.map(({ pantalla }) => pantalla)).toEqual(['cumplimiento', 'noche']);
    expect(cambio.mock.calls.map(([pasos]) => pasos.map(({ estado }: { estado: string }) => estado))).toEqual([
      ['pendiente', 'pendiente', 'pendiente'], ['en curso', 'pendiente', 'pendiente'],
      ['hecho', 'pendiente', 'pendiente'], ['hecho', 'en curso', 'pendiente'],
      ['hecho', 'hecho', 'pendiente'], ['hecho', 'hecho', 'en curso'], ['hecho', 'hecho', 'hecho'],
    ]);
  });

  it('conserva el parte al fallar indicadores y declara dato pendiente', async () => {
    const f = fuentes();
    vi.mocked(f.indicadores).mockRejectedValue(new Error('Sin informe'));
    const resultado = await ejecutarOrden({ tipo: 'parte' }, f);
    expect(resultado.pasos.map(({ estado }) => estado)).toEqual(['hecho', 'fallo', 'hecho']);
    expect(resultado.respuesta?.lineas[2]?.texto).toBe('Críticos abiertos: dato pendiente · 30 min para la apertura');
  });

  it('vincula el bloqueo de aprobación a la orden real, sin escribir en la compuerta', async () => {
    const f = fuentes();
    const resultado = await ejecutarOrden({ tipo: 'aprobar', texto: 'OT-1' }, f);
    expect(f.entrega).toHaveBeenCalledWith('ABC-1');
    expect(resultado.respuesta?.lineas.at(-1)).toMatchObject({
      texto: 'R05. Hay un crítico abierto.', enlaces: [{ pantalla: 'entrega', id: 'ABC-1' }],
    });
  });

  it.each([
    { tipo: 'aprobar', texto: 'OT-1' },
    { tipo: 'via', texto: 'Zona Ámbar' },
  ] as const)('muestra el estado en curso en la consulta de $tipo', async (orden) => {
    const f = fuentes();
    vi.mocked(f.entrega).mockResolvedValue(lectura({
      id: 'ABC-1', liberada: false, proyeccion: { estado: 'en_curso' },
      bloqueosAprobacion: [], bloqueosProximaEtapa: [],
    }));
    const resultado = await ejecutarOrden(orden, f);
    expect(resultado.respuesta?.lineas.some(({ texto }) => texto.includes('Etapa registrada: en curso.'))).toBe(true);
  });

  it('presenta la etapa guardada e identifica cuándo se consultó', async () => {
    const f = fuentes();
    vi.mocked(f.entrega).mockResolvedValue({
      origen: 'guardada', guardadaEn: '2026-12-09T22:00:00Z', dato: {
        id: 'ABC-1', liberada: true, proyeccion: { estado: 'aprobada' }, bloqueosAprobacion: [], bloqueosProximaEtapa: [],
      },
    });
    const resultado = await ejecutarOrden({ tipo: 'via', texto: 'zona ambar' }, f);
    expect(resultado.respuesta?.titulo).toBe('Estado de la zona · Zona Ámbar');
    expect(resultado.respuesta?.guardadaEn).toBe('2026-12-09T22:00:00Z');
    expect(resultado.respuesta?.lineas[1]?.texto).toContain('confianza baja');
    expect(resultado.respuesta?.lineas.at(-1)?.texto).toBe('OT-1 · Etapa registrada: aprobada.');
  });

  it('consulta todas las intervenciones aunque la primera siga entregada y otra lectura falle', async () => {
    const f = fuentes();
    const estados = ['entregada', 'recibida', null, 'verificada'] as const;
    const trabajos = estados.map((_, indice) => ({
      ...noche.trabajos[0]!, id: `ABC-${indice + 1}`, orden: `OT-${indice + 1}`,
    }));
    vi.mocked(f.noche).mockResolvedValue(lectura({ ...noche, trabajos }));
    vi.mocked(f.entrega).mockImplementation(async (id) => {
      const estado = estados[trabajos.findIndex((trabajo) => trabajo.id === id)];
      if (!estado) throw new Error('Sin lectura');
      return lectura({ id, liberada: false, proyeccion: { estado }, bloqueosAprobacion: [], bloqueosProximaEtapa: [] });
    });
    const resultado = await ejecutarOrden({ tipo: 'via', texto: 'Z-1' }, f);
    expect(vi.mocked(f.entrega).mock.calls.map(([id]) => id)).toEqual(trabajos.map(({ id }) => id));
    expect(resultado.pasos.at(-1)?.estado).toBe('fallo');
    expect(resultado.respuesta?.lineas.slice(-4)).toEqual(trabajos.map(({ id, orden }, indice) => ({
      texto: estados[indice] ? `${orden} · Etapa registrada: ${estados[indice]}.` : `${orden} · Estado pendiente de consulta.`,
      enlaces: [{ pantalla: 'entrega', id }],
      referencia: `Intervención · ${orden}`,
    })));
  });

  it('detiene la lectura si la zona es desconocida y conserva el paso pendiente', async () => {
    const f = fuentes();
    const resultado = await ejecutarOrden({ tipo: 'via', texto: 'no existe' }, f);
    expect(resultado.pasos.map(({ estado }) => estado)).toEqual(['hecho', 'fallo', 'pendiente']);
    expect(f.entrega).not.toHaveBeenCalled();
    expect(resultado.respuesta).toBeUndefined();
  });

  it('exporta exactamente el corte consultado con los dos días civiles de la noche', async () => {
    const f = fuentes();
    const resultado = await ejecutarOrden({ tipo: 'exportar' }, f);
    expect(f.exportar).toHaveBeenCalledWith({ desde: '2026-12-09', hasta: '2026-12-11' }, '7');
    expect(resultado.respuesta?.lineas[0]?.texto).toBe('Descarga de Excel iniciada · corte 7');
  });

  it('no intenta descargar si el corte del informe viene solo de caché', async () => {
    const f = fuentes();
    const informe = await f.indicadores({ desde: '', hasta: '' });
    vi.mocked(f.indicadores).mockResolvedValue({ dato: informe.dato, origen: 'guardada', guardadaEn: '2026-12-10T00:00:00Z' });
    const resultado = await ejecutarOrden({ tipo: 'exportar' }, f);
    expect(f.exportar).not.toHaveBeenCalled();
    expect(resultado.pasos.at(-1)?.estado).toBe('fallo');
  });
});
