import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import type { FechaPreventiva, RespuestaPreventivo } from '@compufest/dominio';
import { expect, test, vi } from 'vitest';
import Pantalla from './index';

const consulta = vi.hoisted(() => ({ datos: undefined as RespuestaPreventivo | undefined, rol: 'supervisor' }));
vi.mock('../../carcasa/rol-simulado', () => ({ useRolSimulado: () => 'mantenedor' }));

// Reproduce el primer render tras cambiar de rol, antes de ejecutar el efecto.
vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  return {
    ...react,
    useState: (inicial: unknown) => react.useState(
      consulta.datos && inicial && typeof inicial === 'object' && 'cargando' in inicial
        ? { rol: consulta.rol, cargando: false, datos: consulta.datos }
        : inicial,
    ),
  };
});

const renderizar = () => renderToStaticMarkup(<MemoryRouter><Pantalla /></MemoryRouter>);

test('P2-1: al cambiar de rol, el primer render retira los resultados anteriores', () => {
  consulta.datos = {
    desde: '2026-12-10', hasta: '2027-02-04', versionCatalogo: 1, inicioPlan: null, actividades: 1,
    semanas: [],
    sinPeriodicidad: [{
      codigoActividad: 'EXT', descripcion: 'Revisar extractor de prueba', empresa: 'Otra empresa inventada',
      sistema: 'Ventilación', periodicidadTexto: 'Según demanda', turno: null,
    }],
  };
  try {
    const contenido = renderizar();
    expect(contenido).not.toContain('Revisar extractor de prueba');
    expect(contenido).toContain('Calculando las próximas fechas…');
  } finally {
    consulta.datos = undefined;
  }
});

test('TMP-169: mientras calcula, los rieles acompañan al estado sin entrar en la región que se anuncia', () => {
  const contenido = renderizar();
  expect(contenido).toMatch(/<div class="preventivo-estado-fila"><span class="pilas-rieles pilas-rieles--compactos"[^>]*aria-hidden="true"/);
  expect(contenido).toContain('<div class="preventivo-estado" role="status"><p>Calculando las próximas fechas…</p></div>');
});

test('P2-2: el selector usa el tamaño normal que conserva el objetivo táctil', () => {
  expect(renderizar()).toMatch(/class="segmentado ui-segmentado"[^>]*data-tamano="md"/);
});

// r3 · Datos inventados. Lo que la Gerencia lee sin explicación.
const fila = (extra: Partial<FechaPreventiva>): FechaPreventiva => ({
  codigoActividad: 'BOM-INV', empresa: 'Empresa inventada', sistema: 'Bombeo inventado', descripcion: 'Revisar bomba inventada',
  periodicidadTexto: 'Mensual', periodicidadDias: 30, paso: { unidad: 'mes', cantidad: 1 }, turno: 'nocturno', duracionMin: 60,
  fecha: '2026-12-10', fechaPrevista: '2026-12-10', inicio: '2026-12-10T23:00', fin: '2026-12-11T00:00', cruzaMedianoche: true,
  excedeApertura: false, origen: 'plan', ancla: '2026-12-10', anclaReferencia: null, cuentaDesde: '2026-12-10', primeraFecha: false,
  vencida: false, diasVencida: 0, ciclosPendientes: 0, ...extra,
});

test('r3: una vencida dice desde cuándo y cuántos ciclos faltan; el ancla nocturna se nombra como noche', () => {
  consulta.rol = 'mantenedor';
  consulta.datos = {
    desde: '2026-12-10', hasta: '2026-12-17', versionCatalogo: 1, inicioPlan: '2026-10-01', actividades: 2, sinPeriodicidad: [],
    semanas: [{ numero: 1, inicio: '2026-12-10', fin: '2026-12-16', fechas: [
      fila({ fechaPrevista: '2026-10-01', ancla: '2026-10-01', cuentaDesde: '2026-10-01', vencida: true, diasVencida: 70, ciclosPendientes: 3 }),
      fila({ codigoActividad: 'BOM-NOC', fecha: '2026-12-07', fechaPrevista: '2026-12-07', origen: 'ultima-intervencion',
        ancla: '2026-11-07', anclaReferencia: 'IOT-INV', cuentaDesde: '2026-11-07' }),
    ] }],
  };
  try {
    const contenido = renderizar().replaceAll('\u00a0', ' ');
    // TMP-169 r2: la píldora dice solo «Vencida»; «Desde el» y la fecha van aparte, con <time> y su forma compacta.
    expect(contenido).toContain('<span>Vencida</span></span><p class="preventivo-desde">Desde el <time dateTime="2026-10-01">'
      + '<span class="preventivo-largo">jue 1 oct</span><span class="preventivo-corto">01/10/2026</span></time></p>');
    expect(contenido).toContain('<dt><span class="preventivo-largo">Actividades del plan</span><span class="preventivo-corto">Actividades</span></dt>');
    expect(contenido).toContain('3 ciclos sin hacer');
    expect(contenido).toContain('Inicio del plan (jue 1 oct), todavía sin ejecución validada en Pilas, cada mes.');
    expect(contenido).toContain('Última intervención validada (IOT-INV, noche del sáb 7 nov), cada mes.');
    expect(contenido).not.toContain('sin fin validado registrado');
    // TMP-169: cada fecha del rango de la semana va entera.
    expect(contenido).toContain('<span class="preventivo-semana-rango"> · <span>jue 10 dic</span> – <span>mié 16 dic</span></span>');
  } finally {
    consulta.datos = undefined;
    consulta.rol = 'supervisor';
  }
});

test('r4: distingue la reprogramación y la fecha del ciclo aunque caigan el mismo día', () => {
  consulta.rol = 'mantenedor';
  consulta.datos = {
    desde: '2026-12-10', hasta: '2026-12-17', versionCatalogo: 1, inicioPlan: '2026-10-10', actividades: 1, sinPeriodicidad: [],
    semanas: [{ numero: 1, inicio: '2026-12-10', fin: '2026-12-16', fechas: [
      fila({ ancla: '2026-10-10', cuentaDesde: '2026-10-10', fechaPrevista: '2026-10-10',
        vencida: true, diasVencida: 61, ciclosPendientes: 2 }),
      fila({ ancla: '2026-10-10', cuentaDesde: '2026-10-10', condicionadaAReprogramacion: true }),
    ] }],
  };
  try {
    const contenido = renderizar();
    expect(contenido).toContain('Reprogramación sugerida para esta fecha.');
    expect(contenido).toContain('Fecha del ciclo');
    expect(contenido).toContain('Esta fecha puede cambiar al validar el trabajo vencido.');
  } finally {
    consulta.datos = undefined;
    consulta.rol = 'supervisor';
  }
});
