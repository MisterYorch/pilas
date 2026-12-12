import { cloneElement, lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { AnimatePresence, LazyMotion, m, MotionConfig, useIsPresent, type Variants } from 'motion/react';
import {
  calcularDireccion, CURVA_MAESTRA, describirTransicion, RESORTE_PILDORA, TIEMPOS_MS, type Direccion, type SentidoHistorial,
} from './movimiento-reglas';
import type { PropiedadesHoja } from './hoja';

// Entrada pública del movimiento para la carcasa y los cortes; uso en docs/diseno/MOVIMIENTO.md §Carcasa v2.
export * from './movimiento-reglas';
export type { PropiedadesHoja } from './hoja';

const cargarFunciones = () => import('./movimiento-funciones').then((modulo) => modulo.default);

const consultaReducido = '(prefers-reduced-motion: reduce)';

function suscribirReducido(avisar: () => void) {
  const consulta = window.matchMedia(consultaReducido);
  consulta.addEventListener('change', avisar);
  return () => consulta.removeEventListener('change', avisar);
}

// useReducedMotion de motion lee la preferencia una vez al montar; esta escucha el cambio en vivo (P1-2),
// así que activar «reducir movimiento» con la PWA abierta afecta ya a la siguiente transición.
export function usarMovimientoReducido() {
  return useSyncExternalStore(suscribirReducido, () => window.matchMedia(consultaReducido).matches, () => false);
}

export function ProveedorMovimiento({ children }: { children: ReactNode }) {
  const reducido = usarMovimientoReducido();
  return (
    <LazyMotion features={cargarFunciones} strict>
      <MotionConfig reducedMotion={reducido ? 'always' : 'never'} transition={{ duration: TIEMPOS_MS.pantalla / 1000, ease: CURVA_MAESTRA }}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}

// BrowserRouter guarda la posición de cada entrada en history.state.idx: sube con Adelante y baja con Atrás.
// Es un detalle de react-router, así que solo se usa si la entrada coincide con la ubicación (misma key);
// si no, se toma como Atrás, que era el comportamiento anterior.
function indiceHistorial(clave: string): number | undefined {
  const estado = window.history.state as { idx?: unknown; key?: unknown } | null;
  return estado?.key === clave && typeof estado.idx === 'number' ? estado.idx : undefined;
}

export function usarDireccion(): Direccion {
  const ubicacion = useLocation();
  const tipo = useNavigationType();
  const indice = indiceHistorial(ubicacion.key);
  const [ultima, setUltima] = useState({ ubicacion, indice, direccion: 0 as Direccion });
  if (ultima.ubicacion.key !== ubicacion.key) {
    const sentido: SentidoHistorial = indice !== undefined && ultima.indice !== undefined && indice > ultima.indice ? 'adelante' : 'atras';
    const direccion = calcularDireccion(ultima.ubicacion, ubicacion, tipo, sentido);
    setUltima({ ubicacion, indice, direccion });
    return direccion;
  }
  return ultima.direccion;
}

type ParametrosVariante = { direccion: Direccion; reducido: boolean };

const variantes: Variants = {
  entra: ({ direccion, reducido }: ParametrosVariante) => {
    const { eje, entradaPx } = describirTransicion(direccion, reducido);
    return { opacity: 0, x: eje === 'x' ? entradaPx : 0, y: eje === 'y' ? entradaPx : 0 };
  },
  centro: ({ direccion, reducido }: ParametrosVariante) => ({
    opacity: 1, x: 0, y: 0,
    transition: { duration: describirTransicion(direccion, reducido).entradaMs / 1000, ease: reducido ? 'linear' : CURVA_MAESTRA },
  }),
  sale: ({ direccion, reducido }: ParametrosVariante) => {
    const { eje, salidaPx, salidaMs } = describirTransicion(direccion, reducido);
    return {
      opacity: 0, x: eje === 'x' ? salidaPx : 0, y: eje === 'y' ? salidaPx : 0,
      transition: { duration: salidaMs / 1000, ease: CURVA_MAESTRA },
    };
  },
};

// Modo «wait»: la vista saliente termina antes de que entre la nueva y nunca se solapan dos titulares.
// La saliente queda inerte desde el primer cuadro de su salida (P1-5): ni Tab ni un lector la alcanzan mientras se va.
// `alMontar` avisa cuando la vista de destino ya está en el DOM (foco-destino.ts lleva ahí un Tab retenido).
export function Pantalla({ clave, direccion, className, alMontar, children }: {
  clave: string;
  direccion: Direccion;
  className?: string;
  alMontar?: (vista: HTMLElement) => void;
  children: ReactNode;
}) {
  const reducido = usarMovimientoReducido();
  const parametros: ParametrosVariante = { direccion, reducido };
  return (
    <AnimatePresence mode="wait" initial={false} custom={parametros}>
      <Vista key={clave} className={className} parametros={parametros} alMontar={alMontar}>
        {children}
      </Vista>
    </AnimatePresence>
  );
}

function Vista({ className, parametros, alMontar, children }: {
  className?: string;
  parametros: ParametrosVariante;
  alMontar?: (vista: HTMLElement) => void;
  children: ReactNode;
}) {
  const presente = useIsPresent();
  const vista = useRef<HTMLDivElement>(null);
  const avisar = useRef(alMontar);
  avisar.current = alMontar;
  useEffect(() => {
    if (vista.current) avisar.current?.(vista.current);
  }, []);
  const { tipo, entradaMs } = describirTransicion(parametros.direccion, parametros.reducido);
  return (
    <m.div
      ref={vista}
      className={className}
      custom={parametros}
      variants={variantes}
      initial="entra"
      animate="centro"
      exit="sale"
      inert={!presente}
      data-saliendo={presente ? undefined : ''}
      data-transicion={tipo}
      data-entrada-ms={entradaMs}
    >
      {children}
    </m.div>
  );
}

// Va dentro del elemento activo (con position: relative y el texto en z-index 1); layoutId lo desliza al nuevo.
export function PildoraActiva({ grupo, className = 'pildora-activa' }: { grupo: string; className?: string }) {
  const reducido = usarMovimientoReducido();
  if (reducido) return <span className={className} aria-hidden="true" data-pildora={grupo} />;
  return <m.span layoutId={grupo} className={className} transition={RESORTE_PILDORA} aria-hidden="true" data-pildora={grupo} />;
}

const HojaDiferida = lazy(() => import('./hoja'));

// El Drawer de ui-sdk pesa ~38 KB gzip: no se pide al arrancar, sino al primer clic o Enter en el disparador (P2-4),
// que ya abre la hoja aunque el Drawer siga en camino; una vez pedido se queda montado. No se adelanta con el
// puntero ni con el foco: cambiar el botón justo antes del clic (un toque en el móvil) o bajo el foco de teclado
// perdería el clic o el foco. En ese primer clic el foco pasa por body unos milisegundos hasta que el Drawer lo
// atrapa; al cerrar vuelve al disparador (E2E «el dock móvil, la hoja Más…»).
export function Hoja(propiedades: PropiedadesHoja) {
  const [pedida, setPedida] = useState(false);
  if (propiedades.abierta && !pedida) setPedida(true); // abierta desde fuera, sin clic: también se queda montada
  const provisional = cloneElement(propiedades.disparador, {
    'aria-haspopup': 'dialog',
    'aria-expanded': false,
    onClick: () => {
      setPedida(true);
      propiedades.alCambiar?.(true);
    },
  });
  if (!pedida) return provisional;
  return (
    <Suspense fallback={provisional}>
      <HojaDiferida {...propiedades} />
    </Suspense>
  );
}
