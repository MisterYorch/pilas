import { describe, expect, it } from 'vitest';
import { CONSECUENCIA_CRITICO, mensajeBloqueo } from '../src/pantallas/entrega/bloqueos.js';
import { baseDeCorreccion, correccionesEnCola } from '../src/pantallas/entrega/evidencia.js';
import { pasoDeCadena } from '../src/pantallas/trabajos/ficha-cadena.js';
import { pideEvidencia } from '../src/pantallas/trabajos/ficha-evidencia.js';
import { vecinos } from '../src/pantallas/trabajos/ficha-recorrido.js';
import type { TrabajoTablero } from '../src/pantallas/trabajos/modelo.js';

// OF-FICHA (TMP-121): cadena sobre rieles, propiedades tipo Dex, recorrido con encuadre y evidencia donde se pide.

let siguiente = 0;
function trabajo(parcial: Partial<TrabajoTablero> = {}): TrabajoTablero {
  siguiente += 1;
  return {
    id: `t-${siguiente}`, version: 1, referencia: `IOT-S-${String(siguiente).padStart(3, '0')}`, titulo: `Trabajo ${siguiente}`,
    descripcion: null, estado: 'planificada', prioridad: 'media', puntajeRiesgo: null, empresa: 'Empresa Ficticia', cuadrilla: null,
    sistema: 'Vía', zona: 'Estación A', zonaOrden: 1, via: '1', fecha: '2026-12-10', inicio: '2026-12-11T04:00:00.000Z',
    fin: '2026-12-11T05:00:00.000Z', horaConsta: true, estimadoMin: 60, venceA: null, etiquetas: [], conflictos: [],
    checklistPendiente: null, hallazgosAbiertos: 0, criticosAbiertos: 0, comentarios: 0, actualizadoEn: '2026-12-10T20:00:00.000Z',
    fuente: null, necesitaMiAccion: false, ...parcial,
  };
}

describe('cadena de entrega sobre rieles', () => {
  it('la mascota va en el paso del estado: en reposo antes de empezar y en marcha mientras el trabajo avanza', () => {
    expect(pasoDeCadena(trabajo({ estado: 'planificada' }))).toMatchObject({ actual: 0, mascota: 'reposo', nota: null });
    expect(pasoDeCadena(trabajo({ estado: 'en_curso' }))).toMatchObject({ actual: 1, mascota: 'marcha' });
    expect(pasoDeCadena(trabajo({ estado: 'entregada' }))).toMatchObject({ actual: 2, mascota: 'marcha' });
    expect(pasoDeCadena(trabajo({ estado: 'recibida' }))).toMatchObject({ actual: 3, mascota: 'marcha' });
    expect(pasoDeCadena(trabajo({ estado: 'verificada' }))).toMatchObject({ actual: 4, mascota: 'marcha' });
  });

  it('aprobada celebra y un hallazgo crítico abierto pone la mascota en alerta con la misma fórmula de la entrega', () => {
    expect(pasoDeCadena(trabajo({ estado: 'aprobada' }))).toMatchObject({ actual: 5, mascota: 'celebra', nota: null });
    const bloqueada = pasoDeCadena(trabajo({ estado: 'recibida', criticosAbiertos: 1 }));
    expect(bloqueada).toMatchObject({ actual: 3, mascota: 'alerta', tono: 'peligro' });
    expect(bloqueada.nota).toBe('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.');
    // FICHA-ADJ r3 (P2-4): la misma fórmula también con varios críticos.
    expect(pasoDeCadena(trabajo({ estado: 'en_curso', criticosAbiertos: 2 })).nota).toBe('Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.');
  });

  it('un conflicto que bloquea la autorización también pone la mascota en alerta', () => {
    const conflicto = { codigo: 'R01', severidad: 'bloquea', regla: 'Regla sintética', con: 't-x' } as TrabajoTablero['conflictos'][number];
    expect(pasoDeCadena(trabajo({ estado: 'en_curso', conflictos: [conflicto] }))).toMatchObject({
      actual: 1, mascota: 'alerta', tono: 'peligro', nota: 'Un conflicto bloquea la autorización: revísalo en Conflictos.',
    });
    expect(pasoDeCadena(trabajo({ estado: 'en_curso', conflictos: [{ ...conflicto, severidad: 'alerta' }] }))).toMatchObject({ mascota: 'marcha', nota: null });
  });

  it('cancelada se queda en el primer paso, en alerta y con su nota', () => {
    expect(pasoDeCadena(trabajo({ estado: 'cancelada' }))).toMatchObject({
      actual: 0, mascota: 'alerta', nota: 'Trabajo cancelado: la cadena se detuvo.', tono: 'neutro',
    });
  });
});

describe('recorrido entre trabajos', () => {
  const lista = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

  it('dentro de la vista da la posición y los vecinos', () => {
    expect(vecinos(lista, 'c', null)).toEqual({ indice: 2, anterior: lista[1], siguiente: lista[3] });
    expect(vecinos(lista, 'a', null)).toEqual({ indice: 0, anterior: undefined, siguiente: lista[1] });
  });

  it('si el trabajo sale de la vista (otro lo movió en vivo), conserva el encuadre en su último lugar', () => {
    const sinB = lista.filter(({ id }) => id !== 'b');
    expect(vecinos(sinB, 'b', 1)).toEqual({ indice: -1, anterior: lista[0], siguiente: lista[2] });
    expect(vecinos(sinB, 'b', 9)).toEqual({ indice: -1, anterior: lista[3], siguiente: undefined });
  });

  it('sin un lugar previo, fuera de la vista no inventa vecinos', () => {
    expect(vecinos(lista, 'z', null)).toEqual({ indice: -1, anterior: undefined, siguiente: undefined });
  });
});

describe('evidencia donde se pide', () => {
  // FICHA-ADJ r3 (P2-2 de REV-OF-FICHA-r2): tabla de 53 casos (66 con los de r4). Pide: un imperativo, una falta o una pregunta que solicita;
  // un infinitivo solo con una señal de pedido («hay que», «por favor»…). No pide: negaciones antes o después del verbo,
  // prohibiciones («No pueden subir… hasta…»), hechos pasados y menciones informativas («El manual explica cómo…»).
  const CASOS: ReadonlyArray<readonly [string | null, boolean]> = [
    ['Suban evidencias del soporte, por favor.', true],
    ['Suban evidencias de la corrección del soporte, por favor.', true],
    ['Falta la foto del pozo. Vuelve la cuadrilla 2.', true],
    ['Necesito fotografías del antes y después', true],
    ['¿Pueden subir la foto del perno?', true],
    ['Evidencia pendiente del hallazgo 1.', true],
    ['No hace falta subir la foto del soporte. Falta la foto del drenaje.', true],
    ['Suban ya la foto del perno.', true],
    ['Hace falta la foto del drenaje.', true],
    ['No olviden subir la foto del perno.', true],
    ['¿No pueden subir la foto del perno?', true],
    ['No envíen el acta, adjunten la foto.', true],
    ['Envíen ya fotos del soporte.', true],
    ['Si ya está corregido, suban la foto.', true],
    ['Hay que subir la foto del perno antes del cierre.', true],
    ['Por favor, subir la foto del perno.', true],
    ['Tienen que mandar la foto antes del cierre.', true],
    ['Necesitamos que suban la foto del soporte.', true],
    ['Soporte revisado sin señal en el túnel.', false],
    ['Dejé la foto de la válvula y anoté la prueba de retorno.', false],
    ['No hace falta subir la foto porque ya consta en el registro.', false],
    ['No es necesario mandar fotos del soporte.', false],
    ['No suban fotos todavía: falta revisar el perno.', false],
    ['Sin necesidad de adjuntar imágenes, ya quedó en el acta.', false],
    ['Ya subí la foto de la válvula.', false],
    ['La evidencia pendiente ya se subió esta noche.', false],
    ['Ya no hace falta la foto.', false],
    ['Queda pendiente la recepción hasta comprobar la corrección.', false],
    ['La evidencia pendiente se subió anoche.', false],
    // Los tres falsos positivos de REV-OF-FICHA-r2 y sus variantes.
    ['No pueden subir la foto hasta que llegue Supervisión', false],
    ['No pueden subir la foto hasta que llegue Supervisión.', false],
    ['Subir la foto no es necesario', false],
    ['Subir la foto no hace falta.', false],
    ['El manual explica cómo subir la foto', false],
    ['Para subir la foto se usa la cámara del teléfono.', false],
    ['No podrán subir la foto hasta mañana.', false],
    ['¿Hace falta subir la foto?', false],
    // Revisión de encargo de la autora: pedidos con una subordinada negativa siguen pidiendo…
    ['Suban otra foto porque la anterior no se ve.', true],
    ['Falta la foto del pozo y no hay acta.', true],
    ['Necesito la foto del soporte porque la otra no es clara.', true],
    ['Envíen la foto del perno que no está en el registro.', true],
    ['Sin fotos no se puede cerrar.', true],
    ['Pueden subir la foto cuando lleguen.', true],
    ['Subir la foto, por favor.', true],
    ['¿Puede subir la foto del perno?', true],
    // … y las negaciones dentro del pedido, las prohibiciones generales y las menciones no piden.
    ['Les pido que no suban fotos todavía.', false],
    ['Necesito que no suban la foto todavía.', false],
    ['Nadie puede subir la foto hasta que llegue Supervisión.', false],
    ['Solo Supervisión puede subir la foto.', false],
    ['El manual dice que hay que subir la foto desde la ficha.', false],
    ['¿Se puede subir la foto sin red?', false],
    ['Antes de subir la foto, por favor revisen el perno.', false],
    // FICHA-ADJ r4 (P2-1 de REV-FICHA-ADJ-r3): la cortesía solo vale si acompaña al propio pedido, y una pregunta
    // indirecta («¿Alguien sabe si…?») consulta, no ruega. Los dos positivos del dictamen siguen pidiendo.
    ['Por favor, esperen antes de subir la foto.', false],
    ['¿Alguien sabe si pueden subir la foto?', false],
    ['¿Pueden subir la foto?', true],
    ['Suban evidencias del soporte de prueba.', true],
    ['Esperen antes de subir la foto, por favor.', false],
    ['Por favor, revisen el perno antes de subir la foto.', false],
    ['¿Saben si pueden subir la foto hoy?', false],
    ['¿Me pregunto si podrían subir la foto?', false],
    ['Por favor subir la foto del perno.', true],
    ['Subir la foto por favor.', true],
    ['Equipo, por favor, subir la foto.', true],
    ['¿Alguien puede subir la foto del perno?', true],
    ['Si ya terminaron, ¿pueden subir la foto?', true],
    ['¿Me confirman cuándo pueden subir la foto?', false],
    ['¿A qué hora podrían adjuntar la foto?', false],
    ['Al terminar el turno, subir la foto, por favor.', true],
    ['Al terminar el turno, subir la foto no es necesario.', false],
    ['Al terminar el turno, revisen el soporte antes de subir la foto, por favor.', false],
    [null, false],
  ];

  it.each(CASOS)('«%s» → %s', (texto, pide) => {
    expect(pideEvidencia(texto)).toBe(pide);
  });

  // OF-FICHA r2 (P2-1): al reabrir la ficha, una corrección que sigue en la cola se ve en su hallazgo.
  it('lee de la cola las correcciones de este trabajo y su alcance, una por hallazgo (la última)', () => {
    const corregido = (id: string, hallazgoId: string, ordenLocal: number, alcance = 'A', intervencionId = 'i1') => ({
      alcance, ordenLocal, fotos: [`sha-${id}`],
      propuesta: { id, intervencionId, tipo: 'hallazgo-corregido', datos: { hallazgoId, descripcion: `Corrección ${id}`, evidencias: [`sha-${id}`] } },
    });
    const cola = [
      corregido('c1', 'h1', 1),
      corregido('c2', 'h1', 3),
      corregido('c3', 'h2', 2),
      corregido('c4', 'h3', 4, 'B'),
      corregido('c5', 'h4', 5, 'A', 'i2'),
      { alcance: 'A', ordenLocal: 6, fotos: [], propuesta: { id: 'x', intervencionId: 'i1', tipo: 'comentario-agregado', datos: { texto: 'Hola' } } },
    ];
    expect(correccionesEnCola(cola, { alcance: 'A', intervencionId: 'i1' })).toEqual([
      { id: 'c2', hallazgoId: 'h1', descripcion: 'Corrección c2', sha256: 'sha-c2' },
      { id: 'c3', hallazgoId: 'h2', descripcion: 'Corrección c3', sha256: 'sha-c3' },
    ]);
    expect(correccionesEnCola([], { alcance: 'A', intervencionId: 'i1' })).toEqual([]);
  });

  it('la corrección se apoya en la versión leída más los cambios de este trabajo que esperan antes en la cola', () => {
    const cola = [
      { alcance: 'A', propuesta: { id: 'p1', intervencionId: 'i1', tipo: 'respuesta-checklist' } },
      { alcance: 'A', propuesta: { id: 'p2', intervencionId: 'i1', tipo: 'comentario-agregado' } },
      { alcance: 'A', propuesta: { id: 'p3', intervencionId: 'i2', tipo: 'respuesta-checklist' } },
      { alcance: 'B', propuesta: { id: 'p4', intervencionId: 'i1', tipo: 'respuesta-checklist' } },
    ];
    expect(baseDeCorreccion(7, cola, { alcance: 'A', intervencionId: 'i1' })).toEqual({ versionBase: 8, predecesores: ['p1', 'p2'] });
    expect(baseDeCorreccion(7, [], { alcance: 'A', intervencionId: 'i1' })).toEqual({ versionBase: 7, predecesores: [] });
  });
});

describe('una sola fórmula del hallazgo crítico (P2-4)', () => {
  const FORMULA = 'Hallazgo crítico abierto: impide verificar y aprobar este trabajo. Se avisa al PCC.';
  it('la consecuencia es la misma en la cadena, la inspección y los avisos', () => {
    expect(CONSECUENCIA_CRITICO).toBe(FORMULA);
  });

  // FICHA-ADJ r3 (P2-4): la compuerta usa la fórmula exacta; el número va en el enlace «Ver hallazgo crítico n.º 1».
  it('la compuerta da la fórmula exacta para cada crítico, sin número ni plural', () => {
    const numeros = new Map([['h-1', 1], ['h-3', 3]]);
    expect(mensajeBloqueo({ codigo: 'R05', mensaje: 'Hallazgo crítico h-1 abierto.', referencia: 'h-1' }, numeros)).toBe(FORMULA);
    expect(mensajeBloqueo({ codigo: 'R05', mensaje: 'Hallazgo crítico h-3 abierto.', referencia: 'h-3' }, numeros)).toBe(FORMULA);
  });
});
