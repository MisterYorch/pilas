import { describe, expect, it } from 'vitest';
import { agrupar, contarSecciones, filtrar, nocheDe, opcionesFiltro, ordenar, type Contexto } from '../src/pantallas/trabajos/agrupar.js';
import type { TrabajoTablero } from '../src/pantallas/trabajos/modelo.js';
import {
  atajoDe, COMPLETADOS_OPCIONES, escribirVista, esEstaNoche, guardarPreferencia, leerPreferencia, leerVista, mismaConsulta, nocheActual, rangoDe,
  VISTA_INICIAL, FILTROS_VACIOS, type EstadoVista,
} from '../src/pantallas/trabajos/vista.js';

let siguiente = 0;
function trabajo(parcial: Partial<TrabajoTablero> = {}): TrabajoTablero {
  siguiente += 1;
  return {
    id: `t-${siguiente}`, version: 1, referencia: `IOT-S-${String(siguiente).padStart(3, '0')}`, titulo: `Trabajo ${siguiente}`,
    descripcion: null, estado: 'planificada', prioridad: 'media', puntajeRiesgo: null, empresa: 'Empresa Vía', cuadrilla: null,
    sistema: 'Vía', zona: 'Estación A', zonaOrden: 1, via: '1', fecha: '2026-12-10', inicio: '2026-12-11T04:00:00.000Z',
    fin: '2026-12-11T05:00:00.000Z', horaConsta: true, estimadoMin: 60, venceA: null, etiquetas: [], conflictos: [],
    checklistPendiente: null, hallazgosAbiertos: 0, criticosAbiertos: 0, comentarios: 0, actualizadoEn: '2026-12-10T20:00:00.000Z',
    fuente: null, necesitaMiAccion: false, ...parcial,
  };
}

const contexto: Contexto = { rol: 'supervisor', noche: '2026-12-10' };
const vista = (parcial: Partial<EstadoVista> = {}): EstadoVista => ({ ...VISTA_INICIAL, ...parcial, filtros: { ...FILTROS_VACIOS, ...parcial.filtros } });

describe('secciones', () => {
  it('cuenta cada sección según el rol y la noche', () => {
    const lista = [
      trabajo({ estado: 'planificada' }),
      trabajo({ estado: 'en_curso', criticosAbiertos: 1 }),
      trabajo({ estado: 'recibida', necesitaMiAccion: true }),
      trabajo({ estado: 'aprobada', fecha: '2026-12-09', inicio: null }),
      trabajo({ estado: 'cancelada' }),
      trabajo({ estado: 'entregada', conflictos: [{ codigo: 'C-1', regla: 'proximidad', severidad: 'bloquea', con: 'x' }] }),
    ];
    expect(contarSecciones(lista, contexto)).toEqual({
      avisos: 2, mios: 2, accion: 1, noche: 4, activos: 3, planificados: 1, todos: 6,
    });
    expect(contarSecciones(lista, { ...contexto, rol: 'mantenedor' }).mios).toBe(3);
    expect(contarSecciones(lista, { ...contexto, rol: 'operador' }).mios).toBe(2);
  });
});

describe('filtros', () => {
  const lista = [
    trabajo({ empresa: 'Empresa Vía', prioridad: 'alta' }),
    trabajo({ empresa: 'Empresa Señales', prioridad: null, sistema: null }),
    trabajo({ empresa: 'Empresa Energía', conflictos: [{ codigo: 'C-2', regla: 'traccion-energia', severidad: 'alerta', con: 'y' }] }),
    trabajo({ estado: 'aprobada' }),
    trabajo({ estado: 'cancelada' }),
  ];

  it('combina empresa, prioridad sin dato y conflicto', () => {
    expect(filtrar(lista, vista({ seccion: 'todos', filtros: { ...FILTROS_VACIOS, empresa: ['Empresa Señales'] } }), contexto)).toHaveLength(1);
    expect(filtrar(lista, vista({ seccion: 'todos', filtros: { ...FILTROS_VACIOS, prioridad: ['sin'] } }), contexto)[0]!.empresa).toBe('Empresa Señales');
    expect(filtrar(lista, vista({ seccion: 'todos', filtros: { ...FILTROS_VACIOS, sistema: ['sin'] } }), contexto)).toHaveLength(1);
    expect(filtrar(lista, vista({ seccion: 'todos', filtros: { ...FILTROS_VACIOS, conflicto: true } }), contexto)).toHaveLength(1);
  });

  it('completados por ventana de cierre (contrato): todos, día, semana, mes o ninguno; el filtro por estado manda', () => {
    const ahora = Date.parse('2026-12-11T00:00:00.000Z');
    const cerrados = [
      ...lista.slice(0, 3),
      { ...trabajo({ estado: 'aprobada' }), cerradoEn: '2026-12-10T20:00:00.000Z' }, // hace 4 h
      { ...trabajo({ estado: 'cancelada' }), cerradoEn: '2026-12-06T00:00:00.000Z' }, // hace 5 días
      { ...trabajo({ estado: 'aprobada' }), cerradoEn: '2026-11-20T00:00:00.000Z' }, // hace 21 días
      { ...trabajo({ estado: 'aprobada', actualizadoEn: '2026-12-10T20:00:00.000Z' }), cerradoEn: '2026-09-01T00:00:00.000Z' }, // hace más de un mes
    ];
    const ctx = { ...contexto, ahora };
    const cuenta = (completados: EstadoVista['completados']) => filtrar(cerrados, vista({ seccion: 'todos', completados }), ctx).length;
    expect(VISTA_INICIAL.completados).toBe('semana');
    expect(cuenta('todos')).toBe(7);
    expect(cuenta('mes')).toBe(6);
    expect(cuenta('semana')).toBe(5);
    expect(cuenta('dia')).toBe(4);
    expect(cuenta('ninguno')).toBe(3);
    expect(filtrar(cerrados, vista({ seccion: 'todos', completados: 'ninguno', filtros: { ...FILTROS_VACIOS, estado: ['cancelada'] } }), ctx)).toHaveLength(1);
  });

  it('ofrece opciones con su cuenta, sin prioridad al final', () => {
    expect(opcionesFiltro(lista, 'prioridad').map(({ valor, cuenta }) => `${valor}:${cuenta}`)).toEqual(['alta:1', 'media:3', 'sin:1']);
  });
});

describe('orden y agrupación', () => {
  const a = trabajo({ prioridad: 'baja', inicio: '2026-12-11T03:00:00.000Z', estado: 'en_curso', empresa: 'Zeta' });
  const b = trabajo({ prioridad: 'critica', inicio: null, horaConsta: false, empresa: 'Alfa' });
  const c = trabajo({ prioridad: null, inicio: '2026-12-11T02:00:00.000Z', estado: 'entregada', actualizadoEn: '2026-12-10T23:00:00.000Z', empresa: 'Alfa' });

  it('ordena por prioridad, por hora (la que no consta al final) y por actualización', () => {
    expect(ordenar([a, b, c], 'prioridad').map(({ id }) => id)).toEqual([b.id, a.id, c.id]);
    expect(ordenar([a, b, c], 'hora').map(({ id }) => id)).toEqual([c.id, a.id, b.id]);
    expect(ordenar([a, b, c], 'actualizado')[0]!.id).toBe(c.id);
  });

  it('agrupa por estado en el orden de la cadena y subagrupa por empresa', () => {
    const grupos = agrupar(ordenar([a, b, c], 'prioridad'), 'estado', 'empresa');
    expect(grupos.map(({ titulo, trabajos }) => `${titulo}:${trabajos.length}`)).toEqual(['Planificada:1', 'En curso:1', 'Entregada:1']);
    expect(grupos[0]!.subgrupos!.map(({ titulo }) => titulo)).toEqual(['Alfa']);
  });

  it('las columnas del tablero incluyen los estados vacíos menos cancelada', () => {
    const columnas = agrupar([a], 'estado', 'ninguno', { columnasFijas: true });
    expect(columnas.map(({ clave }) => clave)).toEqual(['planificada', 'en_curso', 'entregada', 'recibida', 'verificada', 'aprobada']);
  });

  it('agrupa por prioridad con «Sin prioridad» al final', () => {
    expect(agrupar([a, b, c], 'prioridad').map(({ titulo }) => titulo)).toEqual(['Crítica', 'Baja', 'Sin prioridad']);
  });
});

describe('estado en la URL', () => {
  it('vuelve al mismo encuadre tras escribir y leer', () => {
    const original = vista({
      vista: 'tablero', agrupar: 'empresa', sub: 'prioridad', orden: 'hora', props: ['referencia', 'zona'], seccion: 'accion',
      filtros: { ...FILTROS_VACIOS, estado: ['entregada', 'recibida'], empresa: ['Empresa Vía'], conflicto: true, desde: '2026-12-09', hasta: '2026-12-16' },
    });
    const url = escribirVista(original);
    expect(url.get('f.estado')).toBe('entregada,recibida');
    expect(url.get('desde')).toBe('2026-12-09');
    expect(url.get('hasta')).toBe('2026-12-16');
    expect(url.get('f.conflicto')).toBe('1');
    expect(leerVista(url)).toEqual(original);
  });

  it('omite lo que vale por defecto y conserva los parámetros ajenos', () => {
    // TABLERO-INICIO (TMP-156): Tablero es la vista inicial; volver a ella quita `vista` de la URL.
    const url = escribirVista(VISTA_INICIAL, new URLSearchParams('zona=anden&noche=2026-12-10&vista=lista'));
    expect(url.toString()).toBe('zona=anden');
  });

  it('el rango de fechas va en la URL, filtra en el cliente y tiene atajos', () => {
    expect(nocheActual(Date.parse('2026-12-10T06:16:00Z'))).toBe('2026-12-09');
    expect(nocheActual(Date.parse('2026-12-10T18:00:00Z'))).toBe('2026-12-10');
    expect(rangoDe('ayer', '2026-12-10')).toEqual({ desde: '2026-12-09', hasta: '2026-12-10' });
    expect(rangoDe('semana', '2026-12-10')).toEqual({ desde: '2026-12-10', hasta: '2026-12-17' });
    expect(atajoDe({ desde: null, hasta: null }, '2026-12-10')).toBe('noche');
    // Contrato: «Esta noche» fija desde/hasta a esa noche; sin rango también es esta noche.
    expect(rangoDe('noche', '2026-12-10')).toEqual({ desde: '2026-12-10', hasta: '2026-12-11' });
    expect(atajoDe({ desde: '2026-12-10', hasta: '2026-12-11' }, '2026-12-10')).toBe('noche');
    expect(esEstaNoche({ desde: '2026-12-10', hasta: '2026-12-11' }, '2026-12-10')).toBe(true);
    expect(esEstaNoche({ desde: '2026-12-09', hasta: '2026-12-10' }, '2026-12-10')).toBe(false);
    expect(atajoDe({ desde: '2026-12-01', hasta: null }, '2026-12-10')).toBeNull();
    const lista = [trabajo({ fecha: '2026-12-09', inicio: null }), trabajo({ fecha: '2026-12-10', inicio: null }), trabajo({ fecha: '2026-12-17', inicio: null })];
    expect(filtrar(lista, vista({ seccion: 'todos', filtros: { ...FILTROS_VACIOS, ...rangoDe('semana', '2026-12-10') } }), contexto)).toHaveLength(1);
    expect(leerVista(new URLSearchParams('desde=ayer&hasta=2026-12-10')).filtros).toMatchObject({ desde: null, hasta: '2026-12-10' });
  });

  it('descarta valores no válidos y no subagrupa por lo mismo', () => {
    const leida = leerVista(new URLSearchParams('vista=mapa&agrupar=zona&sub=zona&f.estado=perdida,aprobada&f.prioridad=urgente'));
    expect(leida.vista).toBe('tablero');
    expect(leida.sub).toBe('ninguno');
    expect(leida.filtros.estado).toEqual(['aprobada']);
    expect(leida.filtros.prioridad).toEqual([]);
  });

  it('recuerda la preferencia del dispositivo solo al entrar sin encuadre en la URL', () => {
    const datos = new Map<string, string>();
    const almacen = { getItem: (clave: string) => datos.get(clave) ?? null, setItem: (clave: string, valor: string) => void datos.set(clave, valor) };
    guardarPreferencia(vista({ vista: 'tablero', orden: 'actualizado', props: [] }), almacen);
    const preferencia = leerPreferencia(almacen);
    expect(preferencia).toMatchObject({ vista: 'tablero', orden: 'actualizado', props: [] });
    expect(leerVista(new URLSearchParams(''), preferencia)).toMatchObject({ vista: 'tablero', orden: 'actualizado', props: [] });
    // Un enlace con encuadre abre igual en cualquier dispositivo: lo que falta vale lo inicial, no la preferencia local.
    expect(leerVista(new URLSearchParams('vista=linea&noche=2026-12-10'), preferencia)).toMatchObject({ vista: 'linea', orden: 'prioridad' });
    // Una noche explícita fija el encuadre.
    expect(leerVista(new URLSearchParams('noche=2026-12-10'), preferencia)).toMatchObject({ vista: 'tablero', orden: 'prioridad' });
  });

  it('TABLERO-INICIO: sin preferencia o con una anterior sin versión abre en Tablero; «Míos» sigue en Lista', () => {
    const datos = new Map<string, string>();
    const almacen = { getItem: (clave: string) => datos.get(clave) ?? null, setItem: (clave: string, valor: string) => void datos.set(clave, valor) };
    expect(leerPreferencia(almacen)).toEqual({ vista: 'tablero' });
    // Antes se guardaba la Lista implícita en cada cambio: se conserva el orden, no la vista.
    datos.set('pilas:tablero:preferencias', JSON.stringify({ vista: 'lista', orden: 'actualizado' }));
    expect(leerPreferencia(almacen)).toEqual({ vista: 'tablero', orden: 'actualizado' });
    datos.set('pilas:tablero:preferencias', JSON.stringify({ vista: 'linea', agrupar: 'empresa' }));
    expect(leerPreferencia(almacen)).toEqual({ vista: 'linea', agrupar: 'empresa' });
    // Elegirla ahora sí se recuerda.
    guardarPreferencia(vista({ vista: 'lista' }), almacen);
    expect(leerPreferencia(almacen).vista).toBe('lista');
    expect(leerVista(new URLSearchParams(''), leerPreferencia(almacen)).vista).toBe('lista');
    // «Míos» sin vista incrusta Mi turno (Lista); con Tablero elegido, la URL lo dice.
    expect(leerVista(new URLSearchParams('seccion=mios')).vista).toBe('lista');
    const mios = escribirVista(vista({ seccion: 'mios', vista: 'tablero' }));
    expect(mios.get('vista')).toBe('tablero');
    expect(leerVista(mios).vista).toBe('tablero');
    expect(escribirVista(vista({ seccion: 'mios', vista: 'lista' })).has('vista')).toBe(false);
  });

  it('completados: cada opción va y vuelve por la URL; un valor viejo vale lo inicial', () => {
    for (const completados of COMPLETADOS_OPCIONES) {
      expect(leerVista(escribirVista(vista({ completados }))).completados).toBe(completados);
    }
    expect(leerVista(new URLSearchParams('completados=aprobados')).completados).toBe(VISTA_INICIAL.completados);
    const datos = new Map([['pilas:tablero:preferencias', JSON.stringify({ completados: 'aprobados' })]]);
    expect(leerPreferencia({ getItem: (clave: string) => datos.get(clave) ?? null }).completados ?? VISTA_INICIAL.completados).toBe(VISTA_INICIAL.completados);
  });
});

describe('P1-5 · fecha y empresa canónicas entre vistas', () => {
  it('un inicio a las 02:00 del 11 es de la noche operativa del 10, en «Esta noche» y en el rango', () => {
    const madrugada = trabajo({ fecha: '2026-12-11', inicio: '2026-12-11T02:00:00-05:00', fin: '2026-12-11T03:00:00-05:00' });
    expect(nocheDe(madrugada)).toBe('2026-12-10');
    expect(nocheDe(trabajo({ fecha: '2026-12-10', inicio: '2026-12-10T22:00:00-05:00' }))).toBe('2026-12-10');
    expect(nocheDe(trabajo({ fecha: '2026-12-10', inicio: null }))).toBe('2026-12-10');
    expect(filtrar([madrugada], vista({ seccion: 'noche' }), { ...contexto, noche: '2026-12-10' })).toHaveLength(1);
    const rango = vista({ seccion: 'todos', filtros: { ...FILTROS_VACIOS, desde: '2026-12-10', hasta: '2026-12-11' } });
    expect(filtrar([madrugada], rango, contexto)).toHaveLength(1);
  });

  it('en Línea la URL lleva noche y empresa del filtro, y las quita al limpiarlo', () => {
    const conFiltro = vista({ vista: 'linea', filtros: { ...FILTROS_VACIOS, desde: '2026-12-10', hasta: '2026-12-11', empresa: ['Empresa Vía'], critico: true } });
    const url = escribirVista(conFiltro, new URLSearchParams('zona=Z1'));
    expect(url.get('noche')).toBe('2026-12-10');
    expect(url.getAll('empresa')).toEqual(['Empresa Vía']);
    expect(url.get('zona')).toBe('Z1');
    expect(leerVista(url)).toEqual(conFiltro);
    const limpia = escribirVista({ ...conFiltro, filtros: FILTROS_VACIOS }, url);
    expect(limpia.has('noche')).toBe(false);
    expect(limpia.has('empresa')).toBe(false);
    expect(limpia.get('zona')).toBe('Z1');
  });

  it('un enlace pegado de Línea sin noche se completa desde desde/hasta y f.empresa', () => {
    const pegado = new URLSearchParams('vista=linea&desde=2026-12-10&hasta=2026-12-11&f.critico=1&f.empresa=Empresa%20V%C3%ADa');
    const leida = leerVista(pegado);
    expect(leida.filtros).toMatchObject({ desde: '2026-12-10', hasta: '2026-12-11', critico: true, empresa: ['Empresa Vía'] });
    const canonica = escribirVista(leida, pegado);
    expect(canonica.get('noche')).toBe('2026-12-10');
    expect(canonica.getAll('empresa')).toEqual(['Empresa Vía']);
  });

  it('en Línea, la noche y la empresa de la Noche mandan sobre el filtro (alias y cambio de noche)', () => {
    expect(leerVista(new URLSearchParams('noche=2026-12-14&vista=linea')).filtros).toMatchObject({ desde: '2026-12-14', hasta: '2026-12-15' });
    // La Noche pasa a la siguiente: desde y hasta la siguen.
    expect(leerVista(new URLSearchParams('vista=linea&desde=2026-12-10&hasta=2026-12-11&noche=2026-12-11')).filtros)
      .toMatchObject({ desde: '2026-12-11', hasta: '2026-12-12' });
    // Misma noche que el rango: el rango de varios días se conserva al volver a Lista.
    expect(leerVista(new URLSearchParams('vista=linea&desde=2026-12-10&hasta=2026-12-17&noche=2026-12-10')).filtros)
      .toMatchObject({ desde: '2026-12-10', hasta: '2026-12-17' });
    expect(leerVista(new URLSearchParams('vista=linea&empresa=Empresa%20Se%C3%B1ales')).filtros.empresa).toEqual(['Empresa Señales']);
    // El alias de noche aplica a todas las vistas. `empresa` sin prefijo conserva su alcance original.
    expect(leerVista(new URLSearchParams('noche=2026-12-14&empresa=X')).filtros)
      .toMatchObject({ desde: '2026-12-14', hasta: '2026-12-15', empresa: [] });
  });

  it('compara consultas sin importar el orden de las claves', () => {
    expect(mismaConsulta(new URLSearchParams('a=1&b=2'), new URLSearchParams('b=2&a=1'))).toBe(true);
    expect(mismaConsulta(new URLSearchParams('a=1'), new URLSearchParams('a=2'))).toBe(false);
  });
});


it.each([
  ['desde=2026-12-10&hasta=2026-12-11', '2026-12-10'],
  ['desde=2026-12-10', '2026-12-10'],
  ['hasta=2026-12-11', '2026-12-10'],
  ['hasta=2026-12-09', '2026-12-08'],
])('la URL de Línea conserva %s para el tablero y fija %s para el gráfico y la guía', (limites, noche) => {
  const parametros = new URLSearchParams(`vista=linea&${limites}`);
  const vista = leerVista(parametros);
  const canonica = escribirVista(vista, parametros);
  expect(canonica.get('noche')).toBe(noche);
  for (const clave of ['desde', 'hasta']) expect(canonica.get(clave)).toBe(parametros.get(clave));
  expect(leerVista(canonica)).toEqual(vista);
});
