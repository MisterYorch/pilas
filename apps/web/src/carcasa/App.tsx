import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type RefObject } from 'react';
import { Link, Navigate, useLocation, useNavigate, useNavigationType } from 'react-router';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { IndicadorSincronizacion } from '../sincronizacion/IndicadorSincronizacion';
import { CreditosIconos } from './creditos';
import { AtajosCarcasa, HerramientasCarcasa, PausaAnimaciones } from './herramientas';
import { AvisosEnCarcasa } from '../avisos/AvisosEnCarcasa';
import { PanelAvisos } from '../avisos/CampanaAvisos';
import { LogoPilas, TrenToggle } from './marca';
import { guardarRol, guardarTunel, rolGuardado, tunelGuardado, type RolSimulado } from './rol-simulado';
import { buscarRuta, Pantallas, rutaInicial, rutas, type EstadoDesdeTurno, type Ruta } from './rutas';
import { IniciarSesion } from '../pantallas/iniciar-sesion/IniciarSesion';
import { pedirSesion, rutaEntrada, usarSesion } from '../pantallas/iniciar-sesion/sesion-web';
import type { SesionV2 } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import { SelectorRol, type ModoSalida } from './SelectorRol';
import { EnCurso } from './EnCurso';
import { usarTabHaciaDestino } from './foco-destino';
import { ESTADO_NAVEGACION, Hoja, Pantalla, PildoraActiva, ProveedorMovimiento, usarDireccion } from './movimiento';
import { MARCA } from '../marca/paleta';
import { escribirVista, guardarPreferencia, leerPreferencia, leerVista } from '../pantallas/trabajos/vista';
import './cabecera.css';

const principales = rutas.filter(({ lugar }) => lugar === 'principal');
const deLaHoja = rutas.filter(({ lugar }) => lugar === 'mas');
const trabajos = principales[0]!;
const linea: Ruta = { ...trabajos, nombre: 'Línea', patron: rutaInicial + '?vista=linea' };
const escritorio = [rutaInicial, linea.patron, '/importar', '/cumplimiento', '/auditar']
  .flatMap((patron) => patron === linea.patron ? [linea] : rutas.filter((ruta) => ruta.patron === patron));
// UI-0700: las páginas internas («aparte») ya no salen en Más; siguen en sus direcciones.
const masEscritorio = rutas.filter(({ patron }) => patron === '/avisos' || patron === '/conectar-ia' || patron === '/preventivo');
const claveVistaTrabajos = 'pilas:carcasa:vista-trabajos';

function ultimaVistaTrabajos() {
  try {
    return localStorage.getItem(claveVistaTrabajos) === 'tablero' ? 'tablero' : 'lista';
  } catch {
    return 'lista';
  }
}

const consultaMovil = '(max-width: 720px)'; // mismo corte que la barra inferior en style.css
const consultaEstrecha = '(max-width: 480px)';
const consultaEscritorio = '(min-width: 1000px)'; // mismo corte que la navegación ancha en style.css

// Una suscripción estable por consulta: useSyncExternalStore no se vuelve a suscribir en cada render.
const suscripciones = new Map<string, (avisar: () => void) => () => void>();

function suscribirConsulta(consulta: string) {
  let suscribir = suscripciones.get(consulta);
  if (!suscribir) {
    suscribir = (avisar) => {
      const lista = window.matchMedia(consulta);
      lista.addEventListener('change', avisar);
      return () => lista.removeEventListener('change', avisar);
    };
    suscripciones.set(consulta, suscribir);
  }
  return suscribir;
}

function usarConsulta(consulta: string) {
  return useSyncExternalStore(suscribirConsulta(consulta), () => window.matchMedia(consulta).matches, () => false);
}

// WCAG 2.2, 2.4.11: el foco nunca queda debajo de la navegación fija (dock abajo en el móvil, barra pegada arriba
// en el escritorio). scroll-padding de style.css reserva su alto; si aun así el foco cae debajo (zoom al 200 %,
// texto ampliado, barra en dos filas), se desplaza la página lo justo para que quede a la vista.
// Solo con foco de teclado (:focus-visible): el foco que pone un clic no mueve la página bajo el puntero.
function usarFocoSinTapar(navegacion: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let cuadro = 0;
    const revisar = (evento: FocusEvent) => {
      const objetivo = evento.target;
      const barra = navegacion.current;
      if (!(objetivo instanceof HTMLElement) || !barra || barra.contains(objetivo) || objetivo.closest('[role="dialog"]')) return;
      if (!objetivo.matches(':focus-visible')) return;
      cancelAnimationFrame(cuadro);
      // Tras el desplazamiento propio del navegador al enfocar, que llega después del evento.
      cuadro = requestAnimationFrame(() => {
        if (!objetivo.isConnected || document.activeElement !== objetivo) return;
        const fija = barra.getBoundingClientRect();
        const caja = objetivo.getBoundingClientRect();
        const margen = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--espacio-3')) || 0;
        if (caja.height > window.innerHeight - fija.height - 2 * margen) return; // el contenedor entero (main) no cabe
        const abajo = fija.top > window.innerHeight / 2;
        if (abajo && caja.bottom > fija.top && caja.top < fija.bottom) {
          window.scrollBy({ top: caja.bottom - fija.top + margen, behavior: 'instant' });
        } else if (!abajo && caja.top < fija.bottom && caja.bottom > fija.top) {
          window.scrollBy({ top: caja.top - fija.bottom - margen, behavior: 'instant' });
        }
      });
    };
    document.addEventListener('focusin', revisar);
    return () => {
      cancelAnimationFrame(cuadro);
      document.removeEventListener('focusin', revisar);
    };
  }, [navegacion]);
}

// P1-2: con texto ampliado el dock puede ocupar dos filas o más; su alto real sustituye al de una fila en
// --dock-reserva, que usan el relleno final del contenido y el scroll-padding del foco (style.css).
function usarReservaDock(navegacion: RefObject<HTMLElement | null>, activa: boolean) {
  useEffect(() => {
    const barra = navegacion.current;
    const raiz = document.documentElement;
    if (!activa || !barra || typeof ResizeObserver !== 'function') return;
    const observador = new ResizeObserver(() => {
      const alto = barra.getBoundingClientRect().height;
      raiz.style.setProperty('--dock-reserva', `calc(${Math.ceil(alto)}px + var(--dock-separacion) + var(--espacio-3) + env(safe-area-inset-bottom))`);
    });
    observador.observe(barra);
    return () => {
      observador.disconnect();
      raiz.style.removeProperty('--dock-reserva');
    };
  }, [navegacion, activa]);
}

function usarReservaCabecera(cabecera: RefObject<HTMLElement | null>, fija: boolean) {
  useEffect(() => {
    const barra = cabecera.current;
    const raiz = document.documentElement;
    if (!fija || !barra || typeof ResizeObserver !== 'function') return;
    const observador = new ResizeObserver(() => {
      raiz.style.setProperty('--carcasa-navegacion', `${Math.ceil(barra.getBoundingClientRect().height)}px`);
    });
    observador.observe(barra);
    return () => {
      observador.disconnect();
      raiz.style.removeProperty('--carcasa-navegacion');
    };
  }, [cabecera, fija]);
}

export function App() {
  const [tunel, setTunel] = useState(tunelGuardado);
  const [rolDeFixture] = useState(rolGuardado);
  const { sesion, establecer } = usarSesion(rolDeFixture);
  const [salida, setSalida] = useState<{ usuario?: string; aviso: string }>();
  const ubicacion = useLocation();
  const navegar = useNavigate();
  const ingreso = useRef(false);

  useEffect(() => {
    guardarTunel(tunel);
    document.documentElement.dataset.tema = tunel ? 'oscuro' : 'claro';
    if (tunel) document.documentElement.dataset.modo = 'tunel';
    else delete document.documentElement.dataset.modo;
    const fondo = getComputedStyle(document.documentElement).getPropertyValue('--color-fondo').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', fondo);
  }, [tunel]);

  if (sesion === undefined) return <main className="pantalla" role="status">Comprobando sesión…</main>;
  if (sesion === null) {
    if (ubicacion.pathname !== rutaEntrada) return <Navigate to={rutaEntrada} replace />;
    return <IniciarSesion tunel={tunel} cambiarTunel={setTunel} salida={salida} alEntrar={(nueva) => {
      ingreso.current = true;
      setSalida(undefined);
      establecer(nueva);
      navegar(rutaInicial, { replace: true });
    }} />;
  }
  if (ubicacion.pathname === rutaEntrada) return <Navigate to={rutaInicial} replace />;

  async function salir(modo: ModoSalida) {
    if (!navigator.onLine) throw new Error('Conéctate para cerrar sesión o cambiar de cuenta.');
    const respuesta = await pedirSesion('/salir', { method: 'POST' });
    if (!respuesta.ok) throw new Error('No se pudo cerrar la sesión. Intenta de nuevo.');
    setSalida(modo === 'cerrar'
      ? { usuario: sesion?.cuenta?.usuario, aviso: 'Sesión cerrada. Vuelve a entrar cuando quieras.' }
      : { aviso: 'Entra con la otra cuenta.' });
    establecer(null);
  }

  return (
    <ProveedorMovimiento>
      <Carcasa key={sesion.cuenta?.usuario ?? 'fixture'} sesion={sesion} tunel={tunel} cambiarTunel={setTunel}
        salir={salir} enfocarAlEntrar={ingreso.current} />
    </ProveedorMovimiento>
  );
}

function Carcasa({ sesion, tunel, cambiarTunel, salir, enfocarAlEntrar }: {
  sesion: SesionV2;
  tunel: boolean;
  cambiarTunel: (activo: boolean) => void;
  salir: (modo: ModoSalida) => Promise<void>;
  enfocarAlEntrar: boolean;
}) {
  const [rolSimulado, setRol] = useState<RolSimulado>(rolGuardado);
  const rol = sesion.cuenta ? sesion.actor.rol : rolSimulado;
  const [masAbierta, setMasAbierta] = useState(false);
  const ubicacion = useLocation();
  const [regreso, setRegreso] = useState<{ ubicacion: typeof ubicacion; trabajo?: string }>({ ubicacion });
  if (regreso.ubicacion.key !== ubicacion.key) {
    const origen = (regreso.ubicacion.state as EstadoDesdeTurno | null)?.volverATurno;
    setRegreso({ ubicacion, trabajo: origen?.clave === ubicacion.key ? origen.trabajo : undefined });
  }

  const direccion = usarDireccion();
  const esMovil = usarConsulta(consultaMovil);
  const esEscritorio = usarConsulta(consultaEscritorio);
  // Entre el móvil y el escritorio los controles quedan antes de las pastillas, también al tabular.
  const esIntermedia = !esMovil && !esEscritorio;
  const esEstrecha = usarConsulta(consultaEstrecha);
  const rutaActual = ubicacion.pathname === '/' ? rutaInicial : ubicacion.pathname;
  const tipoNavegacion = useNavigationType();
  const rutaAnterior = useRef(rutaActual);
  const navegoDesdeMas = useRef(false);
  const contenido = useRef<HTMLElement>(null);
  const navegacion = useRef<HTMLElement>(null);
  const cabecera = useRef<HTMLElement>(null);
  const destino = buscarRuta(rutaActual);
  const preferencia = leerPreferencia();
  const vistaGuardada = preferencia.vista;
  const enLinea = rutaActual === rutaInicial
    && leerVista(new URLSearchParams(ubicacion.search), preferencia).vista === 'linea';
  // Lo que queda fijo y puede tapar el foco: la barra inferior en el móvil, la cabecera pegada en escritorio.
  usarFocoSinTapar(esMovil ? navegacion : cabecera);
  const { empezarEspera, alMontarVista } = usarTabHaciaDestino(contenido);
  usarReservaDock(navegacion, esMovil);
  usarReservaCabecera(cabecera, !esMovil);

  useEffect(() => {
    // La pantalla primero (WCAG 2.4.2) y el nombre siempre con su descriptor (ADR 0009).
    const titulo = (enLinea ? linea.nombre : destino?.nombre) ?? 'Pantalla no disponible';
    document.title = `${titulo} · ${MARCA.descriptor}`;
    if (rutaActual === rutaAnterior.current) return;
    // La redirección de un alias del tablero (ADR 0011: `/noche` → Línea, `/turno` → Míos) no es otra pantalla: si se
    // entró por el alias el foco sigue donde estaba (el primer Tab llega a «Saltar al contenido»); si se llegó con un
    // enlace, el foco ya pasó a <main> al entrar al alias.
    const desdeAlias = tipoNavegacion === 'REPLACE' && ['/noche', '/turno'].includes(rutaAnterior.current);
    rutaAnterior.current = rutaActual;
    if (desdeAlias) return;
    // Un diálogo abierto (guía, búsqueda) conserva el foco: la redirección de un alias (/noche → Línea) no se lo quita.
    if (document.activeElement?.closest('[role="dialog"]')) return;
    empezarEspera();
    contenido.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [destino, enLinea, rutaActual, empezarEspera, tipoNavegacion]);

  useEffect(() => {
    if (!sesion.cuenta) guardarRol(rol);
  }, [rol, sesion.cuenta]);

  useEffect(() => {
    if (enfocarAlEntrar) contenido.current?.focus();
  }, [enfocarAlEntrar]);

  useEffect(() => {
    // El selector del tablero también guarda Línea. Recuerda la última vista de trabajos para poder volver.
    if (!vistaGuardada || vistaGuardada === 'linea') return;
    try {
      localStorage.setItem(claveVistaTrabajos, vistaGuardada);
    } catch {
      // El enlace sigue apuntando a Lista si el navegador bloquea el almacenamiento.
    }
  }, [vistaGuardada]);

  useEffect(() => {
    // Los módulos ya están en la precaché del service worker; esto solo los evalúa antes del primer cambio.
    // Las pantallas «aparte» (la galería /marca) solo se descargan al visitarlas.
    const precargar = () => rutas.filter(({ lugar }) => lugar !== 'aparte').forEach((ruta) => void ruta.cargar().catch(() => undefined));
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(precargar);
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(precargar, 300);
    return () => clearTimeout(id);
  }, []);

  const destinosPrincipales = esEscritorio ? escritorio : principales;
  const destinosMas = esEscritorio ? masEscritorio : deLaHoja;
  const destinoActivo = esEscritorio && enLinea ? linea : destino;
  const destinoEnHoja = destinoActivo && destinosMas.includes(destinoActivo);

  const enlace = (ruta: Ruta, principal: boolean, alElegir?: (evento: MouseEvent<HTMLAnchorElement>) => void) => {
    const actual = ruta === destinoActivo;
    const seccionActual = ruta.patron === rutaInicial && destino?.lugar === 'detalle' && !destinoEnHoja;
    const volverATrabajos = ruta.patron === rutaInicial && (enLinea || vistaGuardada === 'linea');
    let href = ruta.patron;
    if (volverATrabajos) {
      const vista = vistaGuardada && vistaGuardada !== 'linea' ? vistaGuardada : ultimaVistaTrabajos();
      const estado = leerVista(new URLSearchParams(), { ...preferencia, vista });
      const parametros = escribirVista(estado);
      alElegir = (evento) => {
        if (evento.button === 0 && !evento.ctrlKey && !evento.metaKey && !evento.shiftKey && !evento.altKey) {
          guardarPreferencia(estado);
        }
      };
      // Una consulta explícita también cambia la vista si Tablero sigue montado al salir de Línea.
      parametros.set('vista', vista);
      href += `?${parametros}`;
    }
    return (
      <Link
        className={principal ? 'navegacion-enlace' : 'hoja-enlace'}
        to={actual && !volverATrabajos ? ubicacion : href}
        state={ESTADO_NAVEGACION}
        aria-current={actual ? 'page' : seccionActual ? 'location' : undefined}
        onPointerEnter={() => void ruta.cargar()}
        onClick={alElegir}
      >
        {principal && (actual || seccionActual) ? <PildoraActiva grupo="pildora-navegacion" /> : null}
        {principal && esMovil && ruta.icono ? <span className="navegacion-icono" data-icono={ruta.icono} aria-hidden="true" /> : null}
        <span className="navegacion-texto">{ruta.nombre}</span>
        {!principal && ruta.descripcion ? <span className="hoja-enlace-detalle">{ruta.descripcion}</span> : null}
      </Link>
    );
  };

  function cambiarMas(abierta: boolean) {
    if (abierta) {
      navegoDesdeMas.current = false;
    }
    setMasAbierta(abierta);
  }

  const disparadorMas = (
    <button type="button" className="navegacion-enlace" data-destino-activo={destinoEnHoja || undefined}
      aria-label={destinoEnHoja ? `Más, estás en ${destinoActivo.nombre}` : undefined}>
      {destinoEnHoja ? <PildoraActiva grupo="pildora-navegacion" /> : null}
      {esMovil ? <span className="navegacion-icono" data-icono="mas" aria-hidden="true" /> : null}
      <span className="navegacion-texto">Más</span>
    </button>
  );

  const enlacesMas = (
    <ul className="hoja-lista" aria-label="Otros destinos">
      {destinosMas.map((ruta) => (
        <li key={ruta.patron}>
          {enlace(ruta, false, (evento) => {
            // Un clic modificado abre otra pestaña y deja intactos el panel y el foco de esta.
            if (evento.button !== 0 || evento.ctrlKey || evento.metaKey || evento.shiftKey || evento.altKey) return;
            navegoDesdeMas.current = true;
            if (ruta !== destinoActivo) empezarEspera();
            setMasAbierta(false);
          })}
        </li>
      ))}
      <li><IndicadorSincronizacion actorId={rol} enMas /></li>
    </ul>
  );
  const contenidoMas = (
    <>
      {enlacesMas}
      <PausaAnimaciones />
      <AtajosCarcasa />
    </>
  );

  const navegacionPrincipal = (
    <nav className={esMovil ? 'navegacion ui-barra-inferior' : 'navegacion'} data-fija={esMovil ? '' : undefined} aria-label="Principal" ref={navegacion}>
      <ul className={esMovil ? 'navegacion-lista ui-barra-inferior-lista' : 'navegacion-lista'}>
        {destinosPrincipales.map((ruta) => <li key={ruta.patron}>{enlace(ruta, true)}</li>)}
        <li>
          {esEscritorio ? (
            <Popover open={masAbierta} onOpenChange={cambiarMas}>
              <PopoverTrigger render={disparadorMas} />
              <PopoverContent className="ui-popover mas-popover" align="start" sideOffset={8} collisionPadding={12}
                finalFocus={() => navegoDesdeMas.current ? contenido.current : null}>
                <PopoverTitle className="visualmente-oculto">Más destinos</PopoverTitle>
                {contenidoMas}
              </PopoverContent>
            </Popover>
          ) : (
            <Hoja
              titulo="Más destinos"
              abierta={masAbierta}
              alCambiar={cambiarMas}
              focoFinal={() => navegoDesdeMas.current ? contenido.current : null}
              disparador={disparadorMas}
            >
              {contenidoMas}
            </Hoja>
          )}
        </li>
      </ul>
    </nav>
  );

  return (
    <AvisosEnCarcasa rol={rol} cabecera={cabecera}>
      <div className="carcasa">
        <a className="saltar" href="#contenido">Saltar al contenido</a>
        <header className="barra" ref={cabecera}>
          <div className="barra-interior">
            <div className="marca">
              <LogoPilas variante={esEstrecha ? 'simbolo' : 'completo'} />
            </div>
            {esMovil || esIntermedia ? null : navegacionPrincipal}
            <div className="barra-controles">
              <div className="barra-conexion">
                <HerramientasCarcasa rol={rol} buscarEnTablero={!esMovil && rutaActual === rutaInicial} />
                <IndicadorSincronizacion actorId={rol} />
              </div>
              {/* AVISOS (TMP-69): la campana con contador y su bandeja por rol ocupan el hueco de la cabecera v4. */}
              <PanelAvisos />
              <TrenToggle activo={tunel} onCambio={cambiarTunel} />
              <SelectorRol rol={rol} alCambiar={setRol} cuenta={sesion.cuenta} alSalir={salir} />
            </div>
            {esIntermedia ? navegacionPrincipal : null}
          </div>
        </header>
        {esMovil ? navegacionPrincipal : null}
        <main id="contenido" className="contenido" ref={contenido} tabIndex={-1}>
          <Pantalla clave={rutaActual} direccion={direccion} className="transicion-pantalla" alMontar={alMontarVista}>
            <Suspense fallback={<p className="pantalla" role="status">Abriendo pantalla…</p>}>
              <Pantallas ubicacion={ubicacion} focoTurno={regreso.trabajo} />
            </Suspense>
          </Pantalla>
        </main>
        <EnCurso />
        <footer className="carcasa-creditos etiqueta"><CreditosIconos /></footer>
      </div>
    </AvisosEnCarcasa>
  );
}
