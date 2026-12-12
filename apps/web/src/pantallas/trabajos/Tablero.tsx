import { addTransitionType, lazy, startTransition, Suspense, ViewTransition, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { abrirPaletaBusqueda } from '../busqueda/apertura';
import { ListaAvisos } from '../../avisos/PaginaAvisos';
import { usarBandejaAvisos } from '../../avisos/ProveedorAvisos';
import { Hoja, usarMovimientoReducido } from '../../carcasa/movimiento';
import { useRolSimulado, useSesionSimulada } from '../../carcasa/rol-simulado';
import { agrupar, contarSecciones, filtrar, nocheDe, ordenar, tituloGrupo, type Contexto } from './agrupar';
import { Columnas } from './Columnas';
import { ConSugerenciasIA } from '../conectar-ia/SugerenciaTablero';
import { Lista } from './Lista';
import { MenuFiltro, MenuVista } from './Menus';
import { NOMBRE_ROL, type TrabajoTablero } from './modelo';
import { Icono, IconoSeccion, IconoVista } from './iconos';
import { MascotaAnimada } from '../../marca';
import { usarPausaAnimaciones } from '../../marca/pausa-animaciones';
import { hora } from './piezas';
import { usarTablero } from './usarTablero';
import {
  contarFiltros, escribirVista, esEstaNoche, FILTROS_VACIOS, guardarPreferencia, leerPreferencia, leerVista, mismaConsulta,
  atajoDe, nocheActual, NOMBRE_ATAJO, NOMBRE_SECCION, PARAMETRO_CARGA, rangoDe, sumarDias, tieneEncuadre, VISTA_INICIAL,
  type EstadoVista, type Filtros, type Seccion, type Vista,
} from './vista';
import { cuentaDeEmpresas, diaDeCarga, periodoDeCarga, usarUltimaCarga, type CargaTablero } from './ultima-carga';
import './tablero.css';

const Noche = lazy(() => import('../noche'));
// ADR 0011: Mi turno (TMP-58) queda absorbido por «Míos»: sus acciones por rol (iniciar, entregar, recibir) se conservan.
const MiTurno = lazy(() => import('./index'));

const VACIO: Record<Seccion, string> = {
  avisos: 'Ningún conflicto bloquea y no hay hallazgos críticos abiertos.',
  mios: 'Ningún trabajo espera en tu paso de la cadena por ahora.',
  accion: 'Nada espera tu acción. Cuando un trabajo llegue a tu paso de la cadena, aparecerá aquí.',
  noche: 'No hay trabajos planificados para esta noche.',
  activos: 'Ningún trabajo está en curso ni esperando entrega, recepción o verificación.',
  planificados: 'No quedan trabajos por empezar.',
  todos: 'Aún no hay trabajos.',
};

const SECCIONES_PRINCIPALES = ['avisos', 'mios', 'accion', 'noche'] as const;
const VISTAS_GUARDADAS = ['activos', 'planificados', 'todos'] as const;
const FUNDIDO_CONTENIDO = { 'tb-navegacion': 'tb-fundido', default: 'none' };

function Lateral({ seccion, cuentas, enlace, alElegir, enHoja }: {
  seccion: Seccion;
  /** null mientras no hay lectura: sin contadores, en vez de ceros que no constan. */
  cuentas: Record<Seccion, number> | null;
  enlace: (seccion: Seccion) => { pathname: string; search: string };
  alElegir: (evento: MouseEvent<HTMLAnchorElement>, seccion: Seccion) => void;
  enHoja: boolean;
}) {
  const { avisos, leidos, estado } = usarBandejaAvisos();
  const sinLeer = estado === 'al-dia' || avisos.length > 0 ? avisos.filter(({ id }) => !leidos.has(id)).length : undefined;
  const secciones = enHoja ? [...SECCIONES_PRINCIPALES, ...VISTAS_GUARDADAS] : SECCIONES_PRINCIPALES;
  return (
    <nav className="tb-lateral" aria-label="Secciones del tablero">
      <ul>
        {secciones.map((clave) => {
          const cantidad = clave === 'avisos' ? sinLeer : cuentas?.[clave];
          const unidad = clave === 'avisos' ? 'sin leer' : cantidad === 1 ? 'trabajo' : 'trabajos';
          return (
            <li key={clave}>
              <Link
                to={enlace(clave)}
                className="tb-lateral-enlace"
                aria-current={clave === seccion ? 'page' : undefined}
                data-seccion={clave}
                onClick={(evento) => alElegir(evento, clave)}
              >
                <IconoSeccion seccion={clave} />
                <span className="tb-lateral-texto">{NOMBRE_SECCION[clave]}</span>
                {cantidad === undefined ? null : (
                  <span className="tb-lateral-cuenta">{cantidad}<span className="visualmente-oculto"> {unidad}</span></span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function BarraBuscar({ compacta = false }: { compacta?: boolean }) {
  return (
    <div className="tb-buscar" data-compacta={compacta || undefined}>
      <button type="button" className="tb-buscar-campo" onClick={({ currentTarget }) => abrirPaletaBusqueda(currentTarget)}
        aria-label="Buscar trabajos o preguntar a Pilas" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
        <Icono.buscar />
        <span className="tb-buscar-texto">Buscar trabajos o preguntar a Pilas</span>
        <kbd className="tb-tecla" aria-hidden="true">Ctrl K</kbd>
      </button>
    </div>
  );
}

/** Barra lateral plegable (CRITICA-UX P1-1, como en Dex): se recuerda en este dispositivo. */
const CLAVE_LATERAL = 'pilas:tablero:lateral';
function usarLateralPlegado(): [boolean, (plegado: boolean) => void] {
  const [plegado, setPlegado] = useState(() => {
    try {
      return localStorage.getItem(CLAVE_LATERAL) === 'plegado';
    } catch {
      return false;
    }
  });
  const cambiar = useCallback((valor: boolean) => {
    setPlegado(valor);
    try {
      if (valor) localStorage.setItem(CLAVE_LATERAL, 'plegado');
      else localStorage.removeItem(CLAVE_LATERAL);
    } catch {
      // Sin almacenamiento la elección dura lo que la página.
    }
  }, []);
  return [plegado, cambiar];
}

/**
 * REV-DEMO-SINTETICA P2-1: si los trabajos vienen de un plan de muestra, la cabecera lo dice siempre con palabras,
 * sin depender de que el título de una fila quepa. Misma marca que usa el servidor en la Noche («Datos inventados»).
 */
const MARCA_INVENTADOS = 'Datos inventados';
function sonInventados(trabajos: readonly TrabajoTablero[]): boolean {
  return trabajos.some((trabajo) => trabajo.fuente?.plan.includes(MARCA_INVENTADOS) || trabajo.titulo.includes(MARCA_INVENTADOS));
}

function usarEstrecho(consulta = '(max-width: 960px)') {
  const [estrecho, setEstrecho] = useState(() => window.matchMedia(consulta).matches);
  useEffect(() => {
    const medio = window.matchMedia(consulta);
    const alCambiar = () => setEstrecho(medio.matches);
    medio.addEventListener('change', alCambiar);
    return () => medio.removeEventListener('change', alCambiar);
  }, [consulta]);
  return estrecho;
}

// TABLERO-INICIO (TMP-156): Tablero primero, como pidió el Metro.
const VISTAS_TEXTO: Array<{ valor: Vista; texto: string }> = [
  { valor: 'tablero', texto: 'Tablero' },
  { valor: 'lista', texto: 'Lista' },
  { valor: 'linea', texto: 'Línea' },
];

const RUTA_IMPORTAR = '/importar?volver=tablero';

/**
 * r4 P1-1: el resumen solo lleva fecha, período y cuántas empresas («1 empresa», «N empresas»); los nombres, que en el
 * reporte pueden pasar de 70 caracteres, van enteros dentro del desplegable. Así el resumen mide lo mismo con una
 * empresa larga que con cinco y no baja debajo de la barra inferior a 320 px al 200 %.
 */
function UltimaCarga({ carga }: { carga: CargaTablero }) {
  const resumen = `Última carga ${diaDeCarga(carga.aplicadoEn)} · ${periodoDeCarga(carga.desde, carga.hasta)}`;
  return carga.empresas.length === 0 ? (
    <p className="tb-ultima-carga" data-ultima-carga={carga.id}>{resumen}</p>
  ) : (
    <details className="tb-ultima-carga" data-ultima-carga={carga.id}>
      <summary>{resumen} · <span className="tb-cuenta-empresas">{cuentaDeEmpresas(carga.empresas.length)}</span></summary>
      <ul>{carga.empresas.map((empresa) => <li key={empresa}>{empresa}</li>)}</ul>
    </details>
  );
}

/** «Resaltados los 12 trabajos nuevos», «Resaltado el trabajo actualizado» o «Resaltados 3 trabajos nuevos y 1 actualizado». */
function textoResaltado(nuevos: number, actualizados: number): string {
  const trabajos = (n: number, adjetivo: string) => `${n} ${n === 1 ? `trabajo ${adjetivo}` : `trabajos ${adjetivo}s`}`;
  if (nuevos && actualizados) return `Resaltados ${trabajos(nuevos, 'nuevo')} y ${actualizados} ${actualizados === 1 ? 'actualizado' : 'actualizados'}`;
  const [n, adjetivo] = nuevos ? [nuevos, 'nuevo'] : [actualizados, 'actualizado'];
  return n === 1 ? `Resaltado el trabajo ${adjetivo}` : `Resaltados los ${trabajos(n, adjetivo)}`;
}

function SelectorVista({ valor, alCambiar }: { valor: Vista; alCambiar: (vista: Vista) => void }) {
  return (
    <fieldset className="tb-segmentado">
      <legend className="visualmente-oculto">Vista</legend>
      {VISTAS_TEXTO.map(({ valor: opcion, texto }) => (
        <label key={opcion} className="tb-segmento">
          <input type="radio" name="tablero-vista" value={opcion} checked={valor === opcion} onChange={() => alCambiar(opcion)} />
          <span><IconoVista vista={opcion} /><span className="tb-segmento-texto">{texto}</span></span>
        </label>
      ))}
    </fieldset>
  );
}

function ChipsFiltro({ filtros, alCambiar, hoy, mostrarFecha = true, mostrarLimpiar = true }: {
  filtros: Filtros;
  alCambiar: (filtros: Filtros, control: HTMLElement) => void;
  hoy: string;
  mostrarFecha?: boolean;
  mostrarLimpiar?: boolean;
}) {
  const chips: Array<{ clave: string; texto: string; quitar: Filtros }> = [];
  for (const campo of ['estado', 'empresa', 'sistema', 'zona', 'prioridad'] as const) {
    for (const valor of filtros[campo] as string[]) {
      const texto = campo === 'empresa' || campo === 'zona' ? valor : tituloGrupo(valor, campo);
      chips.push({ clave: `${campo}:${valor}`, texto, quitar: { ...filtros, [campo]: (filtros[campo] as string[]).filter((v) => v !== valor) } });
    }
  }
  if (filtros.conflicto) chips.push({ clave: 'conflicto', texto: 'Con conflicto', quitar: { ...filtros, conflicto: false } });
  if (filtros.critico) chips.push({ clave: 'critico', texto: 'Hallazgo crítico', quitar: { ...filtros, critico: false } });
  if (mostrarFecha && (filtros.desde || filtros.hasta)) {
    const atajo = atajoDe(filtros, hoy);
    chips.push({ clave: 'fecha', texto: atajo ? NOMBRE_ATAJO[atajo] : `Del ${filtros.desde ?? '…'} al ${filtros.hasta ?? '…'}`, quitar: { ...filtros, desde: null, hasta: null } });
  }
  if (!chips.length) return null;
  return (
    <ul className="tb-filtros-activos" aria-label="Filtros activos">
      {chips.map(({ clave, texto, quitar }) => (
        <li key={clave}>
          <button type="button" className="tb-chip tb-chip-quitable" onClick={(evento) => alCambiar(quitar, evento.currentTarget)} aria-label={`Quitar filtro ${texto}`}>
            {texto}
            <Icono.quitar />
          </button>
        </li>
      ))}
      {mostrarLimpiar && chips.length > 1 ? (
        <li><button type="button" className="tb-boton tb-boton-fantasma tb-boton-sm" onClick={(evento) => alCambiar(FILTROS_VACIOS, evento.currentTarget)}>Quitar filtros</button></li>
      ) : null}
    </ul>
  );
}

/**
 * P1-5: en Línea siguen a la vista la fecha y las empresas del filtro (la Noche las lee de la URL). El resto de filtros
 * no se puede aplicar a la unifilar: se dice cuántos quedan para cuando se vuelva a Lista o Tablero.
 */
function FiltrosLinea({ filtros, hoy, alCambiar }: { filtros: Filtros; hoy: string; alCambiar: (filtros: Filtros, control: HTMLElement) => void }) {
  const aplicables: Filtros = { ...FILTROS_VACIOS, desde: filtros.desde, hasta: filtros.hasta, empresa: filtros.empresa };
  const pendientes = contarFiltros(filtros) - contarFiltros(aplicables);
  // El selector de Noche muestra la fecha. Solo un rango de varias noches necesita su propio chip.
  const variasNoches = Boolean(filtros.desde && filtros.hasta && sumarDias(filtros.desde, 1) < filtros.hasta);
  return (
    <>
      <ChipsFiltro
        filtros={aplicables}
        hoy={hoy}
        mostrarFecha={variasNoches}
        mostrarLimpiar={false}
        alCambiar={(cambio, control) => alCambiar({ ...filtros, desde: cambio.desde, hasta: cambio.hasta, empresa: cambio.empresa }, control)}
      />
      {variasNoches ? (
        <p className="tb-nota" data-rango-linea>
          La Línea dibuja una noche, la del {filtros.desde}. Las demás noches del rango se ven en Lista o Tablero.
        </p>
      ) : null}
      {pendientes ? (
        <p className="tb-nota" data-filtros-pendientes={pendientes}>
          En Línea se aplican la fecha y las empresas. {pendientes === 1 ? 'Otro filtro' : `Otros ${pendientes} filtros`} (estado, sistema, zona,
          {' '}prioridad o avisos) se {pendientes === 1 ? 'aplica' : 'aplican'} al volver a Lista o Tablero.
        </p>
      ) : null}
    </>
  );
}

export default function Tablero() {
  const rol = useRolSimulado();
  const sesion = useSesionSimulada();
  const estrecho = usarEstrecho();
  const movimientoReducido = usarMovimientoReducido();
  const animacionesPausadas = usarPausaAnimaciones();
  const [parametros, setParametros] = useSearchParams();
  const [hojaAbierta, setHojaAbierta] = useState(false);
  // A11Y P2-1: al cancelar la hoja (Escape, Cerrar) el foco vuelve a su botón; solo al elegir una sección va al título.
  const elegidaDesdeHoja = useRef(false);
  const [plegado, setPlegado] = usarLateralPlegado();
  // Las flechas y, en móvil, las pastillas comparten la fila del selector de vista.
  const [ranuraColumnas, setRanuraColumnas] = useState<HTMLDivElement | null>(null);
  const preferencia = useMemo(() => leerPreferencia(), []);
  const importada = parametros.get(PARAMETRO_CARGA);
  const encuadrarCarga = Boolean(importada) && !tieneEncuadre(parametros);
  const vistaUrl = useMemo(() => leerVista(parametros, encuadrarCarga ? { ...preferencia, vista: 'tablero' } : preferencia),
    [parametros, preferencia, encuadrarCarga]);
  // react-router aplica la navegación en una transición: sin este estado optimista, una casilla o un radio
  // volverían un instante a su valor anterior hasta que la URL se confirma.
  const consultaActual = parametros.toString();
  const [optimista, setOptimista] = useState<{ base: string; vista: EstadoVista } | null>(null);
  const pendiente = optimista?.base === consultaActual ? optimista.vista : null;
  const vista = pendiente?.vista === vistaUrl.vista && pendiente.seccion === vistaUrl.seccion ? pendiente : vistaUrl;
  const conMiTurno = vistaUrl.seccion === 'mios' && vistaUrl.vista === 'lista';
  // Lista y Tablero comparten el refresco por actor. Mi turno y Avisos ya reciben sus propios datos.
  const { lectura, recargar, recientes } = usarTablero(rol, vistaUrl.filtros.desde, vistaUrl.filtros.hasta, {
    activo: !conMiTurno, vivo: vistaUrl.vista !== 'linea' && vistaUrl.seccion !== 'avisos',
  });
  const ultimaCarga = usarUltimaCarga(rol);
  const seleccionada = usarUltimaCarga(rol, importada, Boolean(importada))?.carga;
  const cargaResaltada = seleccionada?.id === importada ? seleccionada : null;
  const titulo = useRef<HTMLElement>(null);
  const guardarTitulo = useCallback((elemento: HTMLElement | null) => { titulo.current = elemento; }, []);

  // La URL lleva siempre el encuadre completo (también lo que viene de la preferencia), para compartirlo o volver a él.
  // Al montar se escribe entera; en Línea, además, cada cambio de la Noche (otra noche, quitar sus empresas) vuelve al
  // filtro del tablero, y un enlace pegado recibe `noche` y `empresa` desde él (P1-5: una sola fuente de fecha y empresa).
  const montado = useRef(false);
  const lineaPrevia = useRef<URLSearchParams | null>(null);
  useEffect(() => {
    // El retorno sin encuadre espera los metadatos. Cualquier vista o filtro explícito tiene prioridad.
    if (encuadrarCarga) return;
    const primera = !montado.current;
    montado.current = true;
    if (!primera && vistaUrl.vista !== 'linea') {
      lineaPrevia.current = null;
      return;
    }
    let base = vistaUrl;
    const previa = lineaPrevia.current;
    // La Noche quitó sus empresas y el filtro del tablero no cambió: el filtro las sigue (si no, volverían).
    if (vistaUrl.vista === 'linea' && previa && previa.getAll('empresa').length && !parametros.getAll('empresa').length
      && previa.get('f.empresa') === parametros.get('f.empresa')) {
      base = { ...vistaUrl, filtros: { ...vistaUrl.filtros, empresa: [] } };
    }
    const canonica = escribirVista(base, parametros);
    lineaPrevia.current = base.vista === 'linea' ? canonica : null;
    if (!mismaConsulta(canonica, parametros)) setParametros(canonica, { replace: true });
  }, [parametros, vistaUrl, setParametros, encuadrarCarga]);

  useEffect(() => {
    if (!encuadrarCarga || !cargaResaltada) return;
    const destino = escribirVista({
      ...vistaUrl, vista: 'tablero', seccion: 'todos',
      filtros: { ...FILTROS_VACIOS, desde: cargaResaltada.desde, hasta: cargaResaltada.hasta },
    }, parametros);
    setParametros(destino, { replace: true });
  }, [cargaResaltada, vistaUrl, parametros, setParametros, encuadrarCarga]);
  const quitarResaltado = () => {
    const destino = new URLSearchParams(parametros);
    destino.delete(PARAMETRO_CARGA);
    setParametros(destino, { replace: true });
    titulo.current?.focus();
  };

  const actualizar = (cambio: Partial<EstadoVista>, desdeEnlace = false) => {
    const siguiente = { ...vista, ...cambio };
    const destino = escribirVista(siguiente, parametros);
    // Una elección explícita de la vista inicial no debe volver a interpretar la preferencia del dispositivo.
    if (!destino.size) destino.set('vista', VISTA_INICIAL.vista);
    if (mismaConsulta(destino, parametros)) return;
    const cambiaContenido = siguiente.seccion !== vista.seccion || siguiente.vista !== vista.vista;
    // Confirma el radio en el evento. El contenido sigue la URL para que React pueda capturar el estado anterior.
    setOptimista({ base: consultaActual, vista: siguiente });
    const navegar = () => {
      setParametros(destino, { replace: !desdeEnlace && cambio.vista === undefined });
      guardarPreferencia(siguiente);
    };
    if (cambiaContenido && !movimientoReducido && !animacionesPausadas) {
      startTransition(() => {
        addTransitionType('tb-navegacion');
        navegar();
      });
    } else {
      navegar();
    }
  };

  const quitarFiltros = (filtros: Filtros, control: HTMLElement) => {
    const cabecera = titulo.current?.closest('.tb-cabecera');
    if (control === document.activeElement) {
      const retorno = cabecera?.querySelector<HTMLElement>('[data-atajo="filtro"]')
        ?? cabecera?.querySelector<HTMLElement>('input[name="tablero-vista"]:checked');
      retorno?.focus();
    }
    actualizar({ filtros });
  };

  const tablero = lectura.estado === 'lista' ? lectura.tablero : undefined;
  const trabajos = useMemo(() => tablero?.trabajos ?? [], [tablero]);
  const contexto = useMemo<Contexto>(() => ({ rol, noche: tablero?.desde ?? '', ahora: Date.now() }), [rol, tablero]);
  // Noche actual según el servidor: la del tablero leído sin rango. «Esta noche» la fija en la URL (contrato, 01:55).
  const nocheLeida = tablero && !vistaUrl.filtros.desde && !vistaUrl.filtros.hasta ? tablero.desde : null;
  const [nocheServidor, setNocheServidor] = useState<string | null>(nocheLeida);
  if (nocheLeida && nocheLeida !== nocheServidor) setNocheServidor(nocheLeida);
  const hoy = sesion?.nocheDemo ?? nocheServidor ?? nocheActual();
  const cuentas = useMemo(() => contarSecciones(trabajos, contexto), [trabajos, contexto]);
  const deLaSeccion = useMemo(() => filtrar(trabajos, { ...vista, filtros: FILTROS_VACIOS, completados: 'todos' }, contexto), [trabajos, vista, contexto]);
  const visibles = useMemo(() => ordenar(filtrar(trabajos, vista, contexto), vista.orden), [trabajos, vista, contexto]);
  const resaltado = useMemo(() => {
    if (!cargaResaltada) return;
    const { desde, hasta } = cargaResaltada;
    const nuevos = new Set(cargaResaltada.nuevos);
    const actualizados = new Set(cargaResaltada.actualizados);
    const tarjetas = new Map<string, 'nuevo' | 'actualizado'>();
    let cantidadNuevos = 0;
    for (const trabajo of visibles) {
      const noche = nocheDe(trabajo);
      if (noche < desde || noche >= hasta) continue;
      if (nuevos.has(trabajo.id)) {
        tarjetas.set(trabajo.id, 'nuevo');
        cantidadNuevos++;
      } else if (actualizados.has(trabajo.id)) {
        tarjetas.set(trabajo.id, 'actualizado');
      }
    }
    return { tarjetas, nuevos: cantidadNuevos, actualizados: tarjetas.size - cantidadNuevos };
  }, [cargaResaltada, visibles]);
  const grupos = useMemo(() => agrupar(visibles, vista.agrupar, vista.sub), [visibles, vista.agrupar, vista.sub]);
  const columnas = useMemo(() => agrupar(visibles, vista.agrupar === 'ninguno' ? 'estado' : vista.agrupar, 'ninguno', { columnasFijas: true }), [visibles, vista.agrupar]);
  // El enlace a la ficha fija su noche: si la URL no trae rango, lleva el del tablero leído (P1-5), para que abierto
  // otro día o en otro dispositivo busque el trabajo en su noche y no en la de hoy.
  const nocheTablero = tablero?.desde ?? null;
  const enlaceDe = useCallback((trabajo: TrabajoTablero) => {
    const consulta = new URLSearchParams(consultaActual);
    if (nocheTablero && !consulta.has('desde') && !consulta.has('hasta')) {
      consulta.set('desde', nocheTablero);
      consulta.set('hasta', sumarDias(nocheTablero, 1));
    }
    const texto = consulta.toString();
    return `/trabajo/${encodeURIComponent(trabajo.id)}${texto ? `?${texto}` : ''}`;
  }, [consultaActual, nocheTablero]);
  const cambioSeccion = (seccion: Seccion): Pick<EstadoVista, 'seccion' | 'filtros'> => {
    // El destino «Esta noche» fija la noche operativa al pulsarlo. Las demás secciones conservan el rango.
    const filtros = seccion === 'noche' ? { ...vista.filtros, ...rangoDe('noche', sesion?.nocheDemo) } : vista.filtros;
    return { seccion, filtros };
  };
  const enlaceSeccion = (seccion: Seccion) => ({
    pathname: '/trabajos',
    search: `?${escribirVista({ ...vista, ...cambioSeccion(seccion) }, parametros)}`,
  });
  const elegirSeccion = (evento: MouseEvent<HTMLAnchorElement>, seccion: Seccion, desdeHoja = false) => {
    if (evento.defaultPrevented || evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.altKey || evento.shiftKey
      || window.location.pathname !== '/trabajos') return;
    evento.preventDefault();
    actualizar(cambioSeccion(seccion), true);
    if (desdeHoja) {
      elegidaDesdeHoja.current = true;
      setHojaAbierta(false);
    }
  };
  const filtrosActivos = contarFiltros(vista.filtros);
  const soloNocheActual = vista.seccion === 'noche' && esEstaNoche(vista.filtros, hoy) && !contarFiltros({
    ...vista.filtros, desde: null, hasta: null,
  });
  const vacioPorFiltros = filtrosActivos > 0 && !soloNocheActual;
  // TABLERO-INICIO: el servidor no tiene ningún trabajo; el vacío dice qué hacer primero.
  const sinTrabajos = rol === 'supervisor' && ultimaCarga?.hayTrabajos === false && !trabajos.length;
  const enAvisos = vista.seccion === 'avisos';
  const incrustada = enAvisos ? 'avisos' : vista.vista === 'linea' ? 'linea' : vista.seccion === 'mios' && vista.vista === 'lista' ? 'turno' : null;

  const inventados = useMemo(() => sonInventados(trabajos), [trabajos]);
  const conError = lectura.estado === 'error' && !incrustada;
  // A11Y P2-6: una sola región de estado, siempre montada; solo cambia su texto (carga y recuento).
  const vacioFiltrado = lectura.estado === 'lista' && visibles.length === 0 && vacioPorFiltros;
  const anuncio = incrustada ? '' : lectura.estado === 'cargando' ? 'Cargando los trabajos…' : lectura.estado === 'lista'
    ? `${visibles.length} ${visibles.length === 1 ? 'trabajo' : 'trabajos'} en ${NOMBRE_SECCION[vista.seccion]}${filtrosActivos ? `, ${filtrosActivos} ${filtrosActivos === 1 ? 'filtro activo' : 'filtros activos'}` : ''}.`
    : '';

  // Atajos de Dex (ESPEC-TABLERO §5): F abre el filtro y V recorre Tablero, Lista y Línea. Solo con el foco dentro
  // del tablero (WCAG 2.1.4) y fuera de campos, menús y pantallas incrustadas.
  const alTeclear = (evento: ReactKeyboardEvent<HTMLElement>) => {
    const objetivo = evento.target as HTMLElement;
    if (enAvisos || evento.ctrlKey || evento.metaKey || evento.altKey || evento.defaultPrevented) return;
    // El selector Tablero·Lista·Línea admite V y F: tras V el foco queda en su radio activo.
    if (objetivo.closest('input:not([name="tablero-vista"]), textarea, select, [contenteditable="true"], [role="dialog"], .tb-incrustada, .tb-linea')) return;
    if (evento.key === 'f') {
      const boton = evento.currentTarget.querySelector<HTMLButtonElement>('[data-atajo="filtro"]');
      if (!boton) return;
      evento.preventDefault();
      boton.click();
    } else if (evento.key === 'v') {
      evento.preventDefault();
      const orden: Vista[] = VISTAS_TEXTO.map(({ valor }) => valor);
      const siguiente = orden[(orden.indexOf(vista.vista) + 1) % orden.length]!;
      // P2-2: la fila o tarjeta con el foco desaparece al cambiar de vista; el foco pasa al radio de la vista nueva
      // (dentro del tablero, con V y F operativos) en vez de caer en el documento.
      evento.currentTarget.querySelector<HTMLInputElement>(`input[name="tablero-vista"][value="${siguiente}"]`)?.focus();
      actualizar({ vista: siguiente });
    }
  };

  // Línea necesita todo el ancho para mostrar la ventana operativa en la unifilar.
  const lateralEnHoja = estrecho || vista.vista === 'linea';
  // Plegada en escritorio (P1-1): el panel gana el ancho de la barra (cuatro columnas a 1280 px).
  const conLateral = !lateralEnHoja && !plegado;

  const lateral = (enHoja = false) => (
    <Lateral seccion={vista.seccion} cuentas={lectura.estado === 'lista' ? cuentas : null} enlace={enlaceSeccion}
      enHoja={enHoja} alElegir={(evento, seccion) => elegirSeccion(evento, seccion, enHoja)} />
  );

  const avisoOrigen = lectura.estado === 'lista' && lectura.origen !== 'servidor' && !enAvisos && incrustada !== 'turno'
    ? lectura.origen === 'dispositivo'
      ? `Sin conexión. Copia guardada en este dispositivo${lectura.guardadaEn ? ` a las ${hora(lectura.guardadaEn)}` : ''}.`
      : lectura.aviso ?? 'Armado en este dispositivo con la noche y el registro, mientras el servidor no publica el tablero.'
    : undefined;

  return (
    <section className="pantalla tb" aria-labelledby="tb-titulo" data-vista={vista.vista} data-seccion={vista.seccion} data-lateral={conLateral ? 'visible' : 'oculta'} onKeyDown={alTeclear}>
      <BarraBuscar />
      {conLateral ? <aside className="tb-aside" id="tb-aside">{lateral()}</aside> : null}
      <div className="tb-principal">
        <header className="tb-cabecera">
          <div className="tb-cabecera-titulo">
            {lateralEnHoja ? null : (
              <button
                type="button"
                className="tb-boton tb-boton-herramienta tb-boton-icono tb-plegar"
                aria-label="Barra de secciones"
                aria-expanded={!plegado}
                aria-controls={plegado ? undefined : 'tb-aside'}
                title={plegado ? 'Mostrar las secciones' : 'Ocultar las secciones'}
                onClick={() => setPlegado(!plegado)}
              >
                <Icono.lateral />
              </button>
            )}
            {/* Con el texto muy grande la barra lateral pasaría del 30 % del ancho (P3-6): su sitio es esta hoja.
                En escritorio su botón solo se ve entonces (consulta de contenedor en tablero.css), también con la barra plegada. */}
            <Hoja
              titulo="Secciones"
              descripcion={`Trabajos de la noche vistos como ${NOMBRE_ROL[rol].toLowerCase()}.`}
              abierta={hojaAbierta}
              alCambiar={(abierta) => {
                if (abierta) elegidaDesdeHoja.current = false;
                setHojaAbierta(abierta);
              }}
              focoFinal={() => (elegidaDesdeHoja.current ? titulo.current : null)}
              disparador={(
                <button type="button" className="tb-boton tb-boton-herramienta tb-boton-secciones" data-respaldo={lateralEnHoja ? undefined : ''}
                  aria-label={`Secciones, estás en ${NOMBRE_SECCION[vista.seccion]}`}>
                  <IconoSeccion seccion={vista.seccion} />
                  <Icono.siguiente />
                </button>
              )}
            >
              {lateral(true)}
              {rol === 'supervisor' ? (
                <Link className="tb-boton tb-alta-hoja" to="/trabajo/nuevo" onClick={() => setHojaAbierta(false)}>
                  <Icono.agregar /> Nuevo trabajo
                </Link>
              ) : null}
            </Hoja>
            <nav className="tb-migas" aria-label="Ruta de navegación">
              <span>Pilas</span>
              <Icono.abrir />
              <span aria-current="page">Trabajos</span>
              <Icono.abrir />
            </nav>
            <div className="tb-encuadre">
              {incrustada && !enAvisos
                ? <p id="tb-titulo" ref={guardarTitulo} tabIndex={-1} className="tb-titulo-linea">{NOMBRE_SECCION[vista.seccion]}</p>
                : <h1 id="tb-titulo" ref={guardarTitulo} tabIndex={-1}>{NOMBRE_SECCION[vista.seccion]}</h1>}
              {lectura.estado === 'lista' && !incrustada ? <span className="tb-cuenta-titulo" aria-hidden="true">{visibles.length}</span> : null}
              {inventados && !incrustada ? <span className="tb-chip tb-marca-inventados" data-marca="inventados">{MARCA_INVENTADOS}</span> : null}
            </div>
          </div>
          {rol === 'supervisor' ? (
            <Link className="tb-boton tb-boton-principal tb-importar-boton" to={RUTA_IMPORTAR} aria-label="Importar reporte semanal">
              <Icono.importar />
              <span className="tb-importar-largo">Importar reporte semanal</span>
              <span className="tb-importar-corto" aria-hidden="true">Importar</span>
            </Link>
          ) : null}
          {ultimaCarga?.carga ? <UltimaCarga carga={ultimaCarga.carga} /> : null}
          {rol === 'supervisor' ? (
            <Link className="tb-boton tb-boton-fantasma tb-alta" to="/trabajo/nuevo" aria-label="Nuevo trabajo">
              <Icono.agregar />
              <span className="tb-alta-texto">Nuevo trabajo</span>
            </Link>
          ) : null}
          <div className="tb-herramientas">
            <nav className="tb-vistas-guardadas" aria-label="Vistas guardadas">
              {VISTAS_GUARDADAS.map((seccion) => (
                <Link key={seccion} className="tb-vista-guardada" to={enlaceSeccion(seccion)}
                  aria-current={seccion === vista.seccion ? 'page' : undefined}
                  onClick={(evento) => elegirSeccion(evento, seccion)}>{NOMBRE_SECCION[seccion]}</Link>
              ))}
            </nav>
            <BarraBuscar compacta />
            {!incrustada ? (
              <div className="tb-opciones">
                <MenuFiltro
                  filtros={pendiente?.filtros ?? vista.filtros}
                  trabajos={deLaSeccion}
                  hoy={hoy}
                  // Un rango distinto de esta noche no cabe en «Esta noche»: pasa a «Todos». «Esta noche» se queda.
                  alCambiar={(filtros) => actualizar({ filtros, ...(vista.seccion === 'noche' && !esEstaNoche(filtros, hoy) ? { seccion: 'todos' as const } : {}) })}
                />
                <MenuVista vista={vista} alCambiar={actualizar} />
              </div>
            ) : null}
            <div className="tb-modos" hidden={enAvisos}>
              {enAvisos ? null : <SelectorVista valor={pendiente?.vista ?? vista.vista} alCambiar={(nueva) => actualizar({ vista: nueva })} />}
              <div className="tb-ranura-columnas" ref={setRanuraColumnas} />
            </div>
          </div>
        </header>
        <p className="visualmente-oculto" role="status" aria-live="polite">
          {incrustada ? anuncio : [avisoOrigen, anuncio].filter(Boolean).join(' ')}
        </p>
        {!incrustada ? (
          <ChipsFiltro filtros={vista.filtros} hoy={hoy} alCambiar={quitarFiltros} mostrarLimpiar={!vacioFiltrado} />
        ) : null}
        {incrustada === 'linea' ? <FiltrosLinea filtros={vista.filtros} hoy={hoy} alCambiar={quitarFiltros} /> : null}
        {avisoOrigen && !incrustada ? <p className="tb-origen">{avisoOrigen}</p> : null}
        {cargaResaltada && !incrustada ? (
          <p className="tb-nota tb-nota-carga" data-carga-resaltada={cargaResaltada.id}>
            <span>{resaltado?.tarjetas.size
              ? `${textoResaltado(resaltado.nuevos, resaltado.actualizados)} de la carga del ${diaDeCarga(cargaResaltada.aplicadoEn)}.`
              : 'Ningún trabajo de la carga aparece en esta vista.'}</span>
            <button type="button" className="tb-boton tb-boton-fantasma tb-boton-sm" onClick={quitarResaltado}>Quitar resaltado</button>
          </p>
        ) : null}
        <ViewTransition name="tb-contenido" default="none" update={FUNDIDO_CONTENIDO}>
          <div className="tb-contenido">
            {enAvisos ? <div className="tb-incrustada"><ListaAvisos /></div> : null}

            {incrustada === 'turno' ? (
              <div className="tb-incrustada">
                <Suspense fallback={<p className="tb-vacio">Abriendo Míos…</p>}>
                  <MiTurno />
                </Suspense>
              </div>
            ) : null}

            {lectura.estado === 'cargando' && !incrustada ? <p className="tb-vacio" aria-hidden="true">Cargando los trabajos…</p> : null}
            {/* La alerta queda montada vacía, dentro del árbol accesible, y solo cambia su texto (A11Y P2-6, r2 P2-1).
                «Reintentar» va aparte: no forma parte de lo que se anuncia. */}
            <div className={conError ? 'tb-vacio' : 'visualmente-oculto'}>
              <p role="alert">{conError ? lectura.mensaje : ''}</p>
              {conError ? <button type="button" className="tb-boton" onClick={recargar}>Reintentar</button> : null}
            </div>

            {/* Línea no espera al tablero: la Noche lee lo suyo y tiene su propia carga y su copia sin red. */}
            {incrustada === 'linea' ? (
              <div className="tb-linea">
                <Suspense fallback={<p className="tb-vacio" role="status">Abriendo la línea…</p>}>
                  <Noche avisoOrigen={avisoOrigen} />
                </Suspense>
              </div>
            ) : null}

            {lectura.estado === 'lista' && !incrustada && !visibles.length ? (
              <div className="tb-vacio" data-seccion={vista.seccion}>
                {/* P2-11: «Esta noche» y «Todos» vacíos ofrecen salida, con la mascota en reposo. */}
                {!vacioPorFiltros && (vista.seccion === 'todos' || vista.seccion === 'noche' || sinTrabajos) ? <MascotaAnimada estado="reposo" tamano="lg" movimiento="quieto" /> : null}
                <p>{vacioPorFiltros ? 'Ningún trabajo cumple estos filtros.' : sinTrabajos ? 'Importa el reporte semanal para empezar.' : VACIO[vista.seccion]}</p>
                {vacioPorFiltros ? <button type="button" className="tb-boton" onClick={(evento) => quitarFiltros(FILTROS_VACIOS, evento.currentTarget)}>Quitar filtros</button> : null}
                {!vacioPorFiltros && vista.seccion !== 'todos' && trabajos.length ? (
                  <Link className="tb-boton tb-boton-fantasma tb-boton-sm"
                    to={{ search: `?${escribirVista({ ...vista, seccion: 'todos', filtros: { ...vista.filtros, desde: null, hasta: null } }, parametros).toString()}` }}>
                    Ver todos los trabajos
                  </Link>
                ) : null}
              </div>
            ) : null}

            {lectura.estado === 'lista' && !incrustada && vista.vista === 'lista' && visibles.length ? (
              <Lista grupos={grupos} props={vista.props} enlaceDe={enlaceDe} etiqueta={`Trabajos de ${NOMBRE_SECCION[vista.seccion]}`} />
            ) : null}
            {lectura.estado === 'lista' && !incrustada && vista.vista === 'tablero' && visibles.length ? (
              <ConSugerenciasIA>
                <Columnas columnas={columnas} props={vista.props} enlaceDe={enlaceDe} recientes={recientes} resaltados={resaltado?.tarjetas} ranuraSelector={ranuraColumnas} />
              </ConSugerenciasIA>
            ) : null}
          </div>
        </ViewTransition>
      </div>
    </section>
  );
}
