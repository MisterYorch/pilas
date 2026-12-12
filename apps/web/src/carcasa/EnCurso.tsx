import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Link, matchPath, useLocation, useMatch } from 'react-router';
import { RielesCompactos } from '../marca/Rieles';
import { ACTIVOS, type Estado, type TrabajoTablero } from '../pantallas/trabajos/modelo';
import { usarTablero } from '../pantallas/trabajos/usarTablero';
import { leerPreferencia, leerVista } from '../pantallas/trabajos/vista';
import { IconoFlechaDerecha } from '../ui/iconos';
import { useRolSimulado, type RolSimulado } from './rol-simulado';
import './en-curso.css';

const PASO: Partial<Record<Estado, string>> = {
  en_curso: 'Inspección en curso',
  entregada: 'Entrega: falta recibir',
  recibida: 'Entrega: falta verificar',
  verificada: 'Entrega: falta aprobar',
};

const CONSULTA_DOCK = '(max-width: 720px)';
const FRACCION_FIJA_MAXIMA = 0.15;

function suscribirDock(escuchar: () => void) {
  const consulta = window.matchMedia(CONSULTA_DOCK);
  consulta.addEventListener('change', escuchar);
  return () => consulta.removeEventListener('change', escuchar);
}

function usarMovil() {
  return useSyncExternalStore(suscribirDock, () => window.matchMedia(CONSULTA_DOCK).matches, () => false);
}

function usarBarraFichaEnFlujo(activa: boolean) {
  useLayoutEffect(() => {
    const contenido = document.querySelector('.carcasa .contenido');
    if (!activa || !contenido) return;
    let barra: HTMLElement | null = null;

    function medir() {
      if (!barra) return;
      // La barra en flujo puede ser más estrecha que la fija. El margen evita oscilaciones al cambiar de sitio.
      const umbral = barra.hasAttribute('data-en-flujo') ? 0.13 : FRACCION_FIJA_MAXIMA;
      barra.toggleAttribute('data-en-flujo', barra.getBoundingClientRect().height > window.innerHeight * umbral);
    }

    const cambios = new ResizeObserver(medir);
    function observar() {
      const actual = contenido?.querySelector<HTMLElement>('.fm-barra') ?? null;
      if (actual === barra) return;
      if (barra) {
        cambios.unobserve(barra);
        barra.removeAttribute('data-en-flujo');
      }
      barra = actual;
      if (barra) cambios.observe(barra);
      medir();
    }

    const montaje = new MutationObserver(observar);
    montaje.observe(contenido, { childList: true, subtree: true });
    window.addEventListener('resize', medir);
    observar();
    return () => {
      montaje.disconnect();
      cambios.disconnect();
      window.removeEventListener('resize', medir);
      barra?.removeAttribute('data-en-flujo');
    };
  }, [activa]);
}

function suscribirConexion(escuchar: () => void) {
  window.addEventListener('online', escuchar);
  window.addEventListener('offline', escuchar);
  return () => {
    window.removeEventListener('online', escuchar);
    window.removeEventListener('offline', escuchar);
  };
}

function usarAlojamientoEnCurso(movil: boolean, flujo: RefObject<HTMLDivElement | null>) {
  const [alojamiento] = useState(() => {
    const nodo = document.createElement('div');
    nodo.className = 'en-curso-alojamiento';
    return nodo;
  });

  useLayoutEffect(() => {
    const alFinal = flujo.current;
    const carcasa = alFinal?.closest('.carcasa');
    let dockMedido: Element | null = null;

    function ubicar() {
      const dock = (movil && carcasa?.querySelector('.navegacion[data-fija]')) || null;
      if (dockMedido !== dock) {
        if (dockMedido) cambios.unobserve(dockMedido);
        if (dock) cambios.observe(dock);
        dockMedido = dock;
      }
      const cabecera = movil ? null : carcasa?.querySelector('.en-curso-cabecera');
      let destino = cabecera ?? alFinal;
      if (dock) {
        const alto = alojamiento.getBoundingClientRect().height;
        const altoDock = dock.getBoundingClientRect().height;
        const juntos = alojamiento.parentElement === dock ? altoDock : altoDock + alto;
        if (juntos <= window.innerHeight * FRACCION_FIJA_MAXIMA) destino = dock;
      }
      if (!destino || alojamiento.parentElement === destino) return;

      // El portal conserva el enlace al moverlo. Su posición en el DOM fija también el orden de Tab.
      const foco = document.activeElement;
      destino.prepend(alojamiento);
      if (foco instanceof HTMLElement && alojamiento.contains(foco)) foco.focus({ preventScroll: true });
    }

    const cambios = new ResizeObserver(ubicar);
    cambios.observe(alojamiento);
    // Al cruzar el ancho móvil, la carcasa puede montar el dock después de esta pastilla.
    const montaje = new MutationObserver(ubicar);
    if (carcasa) montaje.observe(carcasa, { childList: true });
    alFinal?.append(alojamiento);
    ubicar();
    window.addEventListener('resize', ubicar);
    return () => {
      montaje.disconnect();
      cambios.disconnect();
      window.removeEventListener('resize', ubicar);
      alojamiento.remove();
    };
  }, [alojamiento, flujo, movil]);

  return alojamiento;
}

function PastillaTrabajo({ trabajo, destino, paso, otros, sinConexion, movil }: {
  trabajo: TrabajoTablero; destino: string; paso: string; otros: number; sinConexion: boolean; movil: boolean;
}) {
  const flujo = useRef<HTMLDivElement>(null);
  const alojamiento = usarAlojamientoEnCurso(movil, flujo);
  const detalle = useId();
  const nombreEscritorio = movil ? undefined : `En curso · ${trabajo.referencia}`;
  return (
    <>
      <div className="en-curso-en-flujo" ref={flujo} />
      {createPortal(
        <Link className="en-curso" to={destino}
          aria-label={nombreEscritorio} aria-describedby={detalle} title={nombreEscritorio}>
          <span className="en-curso-rotulo">En curso</span>
          {movil ? (
            <>
              {sinConexion && <span className="en-curso-sin-red">Sin red</span>}
              <span className="en-curso-ver">Ver <IconoFlechaDerecha tamano={16} /></span>
            </>
          ) : (
            <RielesCompactos pasos={ACTIVOS.length} actual={ACTIVOS.indexOf(trabajo.estado)}
              estadoMascota={sinConexion ? 'sin-red' : 'marcha'} />
          )}
          <span id={detalle} hidden>
            {trabajo.titulo}. {trabajo.zona}. {paso}.
            {!movil && sinConexion ? ' Sin red.' : null}
            {otros > 0 ? ` Hay ${otros} ${otros === 1 ? 'trabajo' : 'trabajos'} más en curso.` : null}
          </span>
        </Link>,
        alojamiento,
      )}
    </>
  );
}

export function EnCurso() {
  const rol = useRolSimulado();
  const movil = usarMovil();
  const ficha = useMatch('/trabajo/:id');
  const inspeccion = useMatch('/inspeccion/:id');
  const entrega = useMatch('/entrega/:id');
  usarBarraFichaEnFlujo(movil && Boolean(ficha || inspeccion || entrega));
  const sistema = useMatch('/sistema/*');
  const marca = useMatch('/marca/*');
  const { pathname, search } = useLocation();
  const alias = ['/', '/turno', '/noche'].some((ruta) => matchPath(ruta, pathname));
  const activa = !sistema && !marca && !alias;
  const rango = ficha || matchPath('/trabajos', pathname)
    ? leerVista(new URLSearchParams(search), leerPreferencia()).filtros : undefined;
  const desde = rango?.desde ?? null;
  const hasta = rango?.hasta ?? null;
  const enLinea = useSyncExternalStore(suscribirConexion, () => navigator.onLine, () => true);
  const { lectura } = usarTablero(rol, desde, hasta, { activo: activa, vivo: true });
  const trabajos = lectura.estado === 'lista' ? lectura.tablero.trabajos : [];
  const enCurso = trabajos.filter(({ estado }) => estado === 'en_curso');
  const candidatos = enCurso.length ? enCurso : trabajos.filter(({ estado, necesitaMiAccion }) =>
    ACTIVOS.includes(estado) && necesitaMiAccion);
  const principal = candidatos.find(({ necesitaMiAccion }) => necesitaMiAccion) ?? candidatos[0];
  const enCampo = Boolean(inspeccion || entrega);
  const enSuTrabajo = ficha?.params.id === principal?.id;
  const trabajo = activa && !enSuTrabajo && !enCampo ? principal : undefined;
  const pendientes = trabajo?.estado === 'en_curso' ? trabajo.checklistPendiente : null;
  const sinConexion = !enLinea || (lectura.estado === 'lista' && lectura.origen === 'dispositivo');

  let paso = trabajo ? PASO[trabajo.estado] ?? '' : '';
  if (pendientes === 0) {
    paso = 'Inspección lista';
  } else if (typeof pendientes === 'number') {
    paso = pendientes === 1 ? 'Inspección: falta 1 punto' : `Inspección: faltan ${pendientes} puntos`;
  }

  const anterior = useRef<{ id: string; rol: RolSimulado; paso: string }>(null);
  const [anuncio, setAnuncio] = useState('');
  const id = trabajo?.id;
  const titulo = trabajo?.titulo;
  useEffect(() => {
    const previo = anterior.current;
    anterior.current = id ? { id, rol, paso } : null;
    if (!id || previo?.id !== id || previo.rol !== rol) setAnuncio('');
    else if (previo.paso !== paso) setAnuncio(`${titulo}. ${paso}`);
  }, [id, rol, paso, titulo]);

  const consulta = new URLSearchParams();
  if (desde) consulta.set('desde', desde);
  if (hasta) consulta.set('hasta', hasta);
  const destino = trabajo
    ? `/trabajo/${encodeURIComponent(trabajo.id)}${consulta.size ? `?${consulta}` : ''}` : '';

  return (
    <>
      <span className="visualmente-oculto" aria-live="polite" aria-atomic="true">{anuncio}</span>
      {trabajo ? <PastillaTrabajo trabajo={trabajo} destino={destino} paso={paso} movil={movil}
        otros={candidatos.length - 1} sinConexion={sinConexion} /> : null}
    </>
  );
}
