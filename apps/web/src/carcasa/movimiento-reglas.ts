import type { Location } from 'react-router';

// Repite las cifras de docs/diseno/movimiento.css; test/movimiento.test.ts falla si se separan.
export const CURVA_MAESTRA = [0.22, 1, 0.36, 1] as const;

export const TIEMPOS_MS = {
  pantalla: 160,
  pantallaSalida: 120,
  detalle: 200,
  detalleSalida: 160,
  fundido: 120,
} as const;

export const DESPLAZAMIENTOS_PX = { pantalla: 6, pantallaSalida: 4, detalle: 24, detalleSalida: 18 } as const;

export const RESORTE_PILDORA = { type: 'spring', stiffness: 420, damping: 34, mass: 0.75 } as const;

// El Drawer de ui-sdk pide periodo y amortiguación: 380/36/0,85 da 2π·√(m/k) ≈ 0,30 s y c / (2·√(k·m)) ≈ 1,0.
export const RESORTE_HOJA = { response: 0.3, dampingRatio: 1 } as const;

// -1 vuelve atrás (lista ← detalle), 0 cambia de sección, 1 entra a un detalle.
export type Direccion = -1 | 0 | 1;

export const ESTADO_NAVEGACION = { origen: 'navegacion' } as const;
type EstadoNavegacion = Partial<typeof ESTADO_NAVEGACION> | null | undefined;

export const profundidad = (ruta: string) => Math.max(0, ruta.split('/').filter(Boolean).length - 1);

// Sentido en el historial: Atrás deshace la entrada que se abandona; Adelante rehace la que se abre.
export type SentidoHistorial = 'atras' | 'adelante';

export function calcularDireccion(
  anterior: Location,
  actual: Location,
  tipo: 'POP' | 'PUSH' | 'REPLACE',
  sentido: SentidoHistorial = 'atras',
): Direccion {
  const desde = (tipo === 'POP' && sentido === 'atras' ? anterior.state : actual.state) as EstadoNavegacion;
  if (desde?.origen === 'navegacion') return 0;
  return Math.sign(profundidad(actual.pathname) - profundidad(anterior.pathname)) as Direccion;
}

export type TipoTransicion = 'pantalla' | 'detalle-adelante' | 'detalle-atras';

export type DescripcionTransicion = {
  tipo: TipoTransicion;
  eje: 'x' | 'y';
  entradaMs: number;
  salidaMs: number;
  // Con signo: de dónde entra la vista nueva y hacia dónde sale la anterior.
  entradaPx: number;
  salidaPx: number;
};

export function describirTransicion(direccion: Direccion, reducido: boolean): DescripcionTransicion {
  const tipo: TipoTransicion = direccion === 0 ? 'pantalla' : direccion > 0 ? 'detalle-adelante' : 'detalle-atras';
  const eje = direccion === 0 ? 'y' : 'x';
  if (reducido) return { tipo, eje, entradaMs: TIEMPOS_MS.fundido, salidaMs: 0, entradaPx: 0, salidaPx: 0 };
  if (direccion === 0) {
    return {
      tipo, eje, entradaMs: TIEMPOS_MS.pantalla, salidaMs: TIEMPOS_MS.pantallaSalida,
      entradaPx: DESPLAZAMIENTOS_PX.pantalla, salidaPx: -DESPLAZAMIENTOS_PX.pantallaSalida,
    };
  }
  return {
    tipo, eje, entradaMs: TIEMPOS_MS.detalle, salidaMs: TIEMPOS_MS.detalleSalida,
    entradaPx: direccion * DESPLAZAMIENTOS_PX.detalle, salidaPx: -direccion * DESPLAZAMIENTOS_PX.detalleSalida,
  };
}
