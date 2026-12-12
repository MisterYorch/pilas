import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { Icono } from './iconos';
import { SugerenciaTablero } from '../conectar-ia/SugerenciaTablero';
import { usarDesplazamientoColumnas } from './usarDesplazamientoColumnas';
import { ESTADO_NAVEGACION } from '../../carcasa/movimiento';
import type { Grupo } from './agrupar';
import { GlifosOcultos, Referencia } from './Lista';
import type { Estado, TrabajoTablero } from './modelo';
import { Avisos, EstadoChip, Etiquetas, haceCuanto, Hora, IconoEstado, Prioridad, Responsable } from './piezas';
import type { Propiedad } from './vista';

const POR_TANDA = 40;
/** Paso de la rejilla en px: cada celda ocupa tantas pistas como mide su contenido (P2-3). */
const PASO = 4;

const NOMBRE_CARGA = { nuevo: 'Nuevo', actualizado: 'Actualizado' } as const;
type Resaltado = keyof typeof NOMBRE_CARGA;

const Tarjeta = memo(function Tarjeta({ trabajo, props, enlace, enfocable, fila, columna, reciente, carga, porEstado }: {
  reciente?: boolean;
  /** TABLERO-INICIO: trabajo de la carga que se acaba de importar; se resalta con su palabra, no solo con color. */
  carga?: Resaltado;
  trabajo: TrabajoTablero;
  props: ReadonlySet<Propiedad>;
  enlace: string;
  enfocable: boolean;
  fila: number;
  columna: number;
  /** Las columnas son estados: el glifo basta (la cabecera lo dice en palabras). Si no, el estado va con su palabra. */
  porEstado: boolean;
}) {
  // P2-1: la tarjeta pinta todas las propiedades que ofrece el menú Vista.
  return (
    <Link
      to={enlace}
      state={ESTADO_NAVEGACION}
      className="tb-tarjeta"
      tabIndex={enfocable ? 0 : -1}
      data-celda={`${fila}:${columna}`}
      data-reciente={reciente || undefined}
      data-carga={carga}
    >
      {/* A11Y P1-1: sin aria-label; el nombre es el texto visible, con el estado en texto oculto si solo se ve su glifo. */}
      <span className="tb-tarjeta-cabeza">
        {porEstado && props.has('estado') ? <IconoEstado estado={trabajo.estado} /> : null}
        <Referencia trabajo={trabajo} visible={props.has('referencia')} />
        {props.has('prioridad') ? <Prioridad prioridad={trabajo.prioridad} /> : null}
        {carga ? <span className="tb-chip tb-chip-carga">{NOMBRE_CARGA[carga]}</span> : null}
      </span>
      <span className="tb-tarjeta-titulo">{trabajo.titulo}</span>
      <SugerenciaTablero trabajoId={trabajo.id} />
      <GlifosOcultos trabajo={trabajo} estado={porEstado} prioridad={false} />
      {porEstado ? null : <EstadoChip estado={trabajo.estado} />}
      <Avisos trabajo={trabajo} />
      <span className="tb-tarjeta-pie">
        {props.has('etiquetas') ? <Etiquetas etiquetas={trabajo.etiquetas} maximo={1} /> : null}
        {props.has('zona') ? <span className="tb-chip">{trabajo.zona}</span> : null}
        {props.has('sistema') && trabajo.sistema ? <span className="tb-chip">{trabajo.sistema}</span> : null}
        {props.has('comentarios') && trabajo.comentarios ? <span className="tb-chip tb-dato">{trabajo.comentarios} coment.</span> : null}
        {props.has('hora') ? <Hora trabajo={trabajo} /> : null}
        {props.has('actualizado') ? <span className="tb-dato tb-suave tb-tarjeta-actualizado">{haceCuanto(trabajo.actualizadoEn)}</span> : null}
      </span>
      {props.has('empresa') ? <Responsable empresa={trabajo.empresa} cuadrilla={trabajo.cuadrilla} /> : null}
    </Link>
  );
});

/**
 * Tablero por estado como rejilla (`role="grid"`): cada columna es un estado y cada fila, una posición.
 * Las flechas mueven el foco entre tarjetas (izquierda y derecha cambian de columna); Inicio y Fin van a los extremos.
 */
function Rejilla({ columnas, props, enlaceDe, recientes, resaltados, ranuraFlechas, conSelector = false }: {
  columnas: Grupo[];
  props: readonly Propiedad[];
  enlaceDe: (trabajo: TrabajoTablero) => string;
  recientes?: ReadonlySet<string>;
  resaltados?: ReadonlyMap<string, Resaltado>;
  ranuraFlechas?: HTMLElement | null;
  /** Móvil: la columna se elige con las pastillas, que ya dicen su nombre y su cuenta. */
  conSelector?: boolean;
}) {
  const conjuntoProps = useMemo(() => new Set(props), [props]);
  const [mostradas, setMostradas] = useState<Record<string, number>>({});
  const [activa, setActiva] = useState<string | null>(null);
  const rejilla = useRef<HTMLDivElement>(null);
  const focoDentro = useRef<HTMLElement | null>(null);
  const enfocarTras = useRef(false);
  const varias = columnas.length > 1;
  const { panel, extremos, saltar, gestos, arrastrandoTarjeta } = usarDesplazamientoColumnas(varias);

  /*
   * CRITICA-UX P2-3: como en Dex 18, cada columna es una pila propia de tarjetas de alto variable. El marcado sigue
   * por filas (role="grid", flechas y lectores de pantalla); la rejilla CSS usa pistas de 4 px y cada celda ocupa las
   * que mide su contenido, colocada en su columna con `dense`. Se mide antes de pintar y al cambiar de tamaño.
   */
  const [pistas, setPistas] = useState<Record<string, number>>({});
  const medir = useCallback(() => {
    const raiz = rejilla.current;
    const caja = panel.current;
    if (!raiz || !caja || !varias) return;
    // P1-1: la caja llega hasta el pie de la pantalla desde donde empieza; así su barra horizontal se ve siempre.
    caja.style.setProperty('--tb-arriba', `${Math.round(caja.getBoundingClientRect().top + window.scrollY)}px`);
    const nuevas: Record<string, number> = {};
    for (const celda of raiz.querySelectorAll<HTMLElement>('[data-hueco]')) {
      const contenido = celda.firstElementChild as HTMLElement | null;
      const estilo = getComputedStyle(celda);
      const alto = (contenido?.getBoundingClientRect().height ?? 0) + Number.parseFloat(estilo.paddingBlockStart) + Number.parseFloat(estilo.paddingBlockEnd);
      nuevas[celda.dataset.hueco!] = Math.max(1, Math.ceil(alto / PASO));
    }
    setPistas((previas) => {
      const claves = Object.keys(nuevas);
      return claves.length === Object.keys(previas).length && claves.every((clave) => previas[clave] === nuevas[clave]) ? previas : nuevas;
    });
  }, [panel, varias]);
  useLayoutEffect(medir);
  useEffect(() => {
    const raiz = rejilla.current;
    const caja = panel.current;
    if (!raiz || !caja || !varias || typeof ResizeObserver === 'undefined') return;
    const observador = new ResizeObserver(medir);
    // La caja encoge al cambiar el ancho aunque la rejilla conserve el ancho de todas sus columnas.
    observador.observe(caja);
    for (const contenido of raiz.querySelectorAll<HTMLElement>('[data-hueco] > *')) observador.observe(contenido);
    observador.observe(raiz);
    return () => observador.disconnect();
  });
  const colocar = (columna: number, hueco: string): CSSProperties | undefined => (varias
    ? { gridColumn: columna + 1, gridRowEnd: `span ${pistas[hueco] ?? 1}` }
    : undefined);

  const visibles = columnas.map((columna) => columna.trabajos.slice(0, mostradas[columna.clave] ?? POR_TANDA));
  const filas = Math.max(0, ...visibles.map((lista) => lista.length));
  const primeraConTrabajo = visibles.findIndex((lista) => lista.length > 0);
  const columnaConActiva = visibles.findIndex((lista) => lista.some(({ id }) => id === activa));
  const columnaActiva = columnaConActiva < 0 ? Math.max(0, primeraConTrabajo) : columnaConActiva;
  const filaActiva = Math.max(0, visibles[columnaActiva]?.findIndex(({ id }) => id === activa) ?? -1);

  const enfocarCelda = (fila: number, columna: number) => {
    const celda = rejilla.current?.querySelector<HTMLElement>(`[data-celda="${fila}:${columna}"]`);
    celda?.focus();
    celda?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  useLayoutEffect(() => {
    const perdioFoco = focoDentro.current && document.activeElement === document.body;
    if (!enfocarTras.current && !perdioFoco) return;
    enfocarTras.current = false;
    enfocarCelda(filaActiva, columnaActiva);
  });

  const mover = (fila: number, columna: number) => {
    let c = Math.max(0, Math.min(columnas.length - 1, columna));
    // Al cambiar de columna se salta las vacías en esa dirección.
    const paso = columna < columnaActiva ? -1 : 1;
    while (c !== columnaActiva && !visibles[c]!.length && c + paso >= 0 && c + paso < columnas.length) c += paso;
    if (!visibles[c]!.length) return;
    const f = Math.max(0, Math.min(visibles[c]!.length - 1, fila));
    const id = visibles[c]![f]!.id;
    if (id === activa) {
      enfocarCelda(f, c);
      return;
    }
    enfocarTras.current = true;
    setActiva(id);
  };

  const alTeclear = (evento: KeyboardEvent<HTMLDivElement>) => {
    // J y K con Ctrl, Cmd o Alt son de la carcasa (Ctrl+K busca, Ctrl+J abre la guía): no se consumen (WCAG 2.1.4).
    // Ctrl+Inicio y Ctrl+Fin sí son de la rejilla.
    if ((evento.ctrlKey || evento.metaKey || evento.altKey) && evento.key !== 'Home' && evento.key !== 'End') return;
    const teclas: Record<string, () => void> = {
      ArrowDown: () => mover(filaActiva + 1, columnaActiva),
      j: () => mover(filaActiva + 1, columnaActiva),
      ArrowUp: () => mover(filaActiva - 1, columnaActiva),
      k: () => mover(filaActiva - 1, columnaActiva),
      ArrowRight: () => mover(filaActiva, columnaActiva + 1),
      ArrowLeft: () => mover(filaActiva, columnaActiva - 1),
      Home: () => mover(0, evento.ctrlKey ? Math.max(0, primeraConTrabajo) : columnaActiva),
      End: () => {
        const ultima = evento.ctrlKey ? visibles.findLastIndex((lista) => lista.length > 0) : columnaActiva;
        mover(visibles[ultima]!.length - 1, ultima);
      },
    };
    const accion = teclas[evento.key];
    if (!accion) return;
    evento.preventDefault();
    accion();
  };

  const filasIndices = Array.from({ length: filas }, (_, indice) => indice);

  const flechas = varias && (
    <div className="tb-flechas-columnas">
      <button type="button" className="tb-boton tb-boton-icono" aria-label="Columnas anteriores" title="Columnas anteriores"
        aria-disabled={!extremos.anterior} onClick={() => { if (extremos.anterior) saltar(-1); }}>
        <Icono.abrir className="tb-flecha-anterior" />
      </button>
      <button type="button" className="tb-boton tb-boton-icono" aria-label="Columnas siguientes" title="Columnas siguientes"
        aria-disabled={!extremos.siguiente} onClick={() => { if (extremos.siguiente) saltar(1); }}>
        <Icono.abrir />
      </button>
      <span role="status" className="tb-ayuda-arrastre">
        {arrastrandoTarjeta ? 'Para cambiar de estado, abre el trabajo y usa la acción de la cadena de custodia.' : ''}
      </span>
    </div>
  );

  return (
    <>
      {ranuraFlechas ? createPortal(flechas, ranuraFlechas) : flechas}
      <div ref={panel} className="tb-tablero-desplazable" data-varias={varias || undefined} data-selector={conSelector || undefined}
        data-navegable={extremos.anterior || extremos.siguiente || undefined} {...gestos}>

      <div
        ref={rejilla}
        className="tb-tablero"
        role="grid"
        aria-label="Trabajos por estado"
        aria-rowcount={filas + 2}
        aria-colcount={columnas.length}
        // ESPEC-TABLERO §1: columna de 325 y hueco de 8 (Dex 18); el tablero se desplaza dentro de su caja, con la
        // barra horizontal siempre a la vista (P1-1). A 1280 px la columna baja a 280 px (tablero.css).
        // Una sola columna ocupa el ancho en pantalla estrecha.
        style={{ gridTemplateColumns: varias ? `repeat(${columnas.length}, var(--tb-columna-encuadrada, var(--tb-columna)))` : 'minmax(0, 1fr)' }}
        onKeyDown={alTeclear}
        onFocus={(evento) => {
          const tarjeta = evento.target.closest<HTMLElement>('[data-celda]');
          focoDentro.current = tarjeta;
          const celda = tarjeta?.dataset.celda;
          if (!celda) return;
          const [f, c] = celda.split(':').map(Number) as [number, number];
          const id = visibles[c]?.[f]?.id;
          if (id && id !== activa) setActiva(id);
        }}
        onBlur={(evento) => {
          if (evento.relatedTarget) {
            if (!evento.currentTarget.contains(evento.relatedTarget)) focoDentro.current = null;
            return;
          }
          // Una tarjeta que cambia de celda puede soltar el foco durante el commit.
          const elemento = focoDentro.current;
          queueMicrotask(() => {
            if (focoDentro.current === elemento && document.activeElement !== elemento) focoDentro.current = null;
          });
        }}
      >
        <div role="row" className="tb-tablero-fila" aria-rowindex={1}>
          {columnas.map((columna, indice) => (
            <div key={columna.clave} role="columnheader" className="tb-columna-cabeza" aria-colindex={indice + 1} style={varias ? { gridColumn: indice + 1, gridRow: 1 } : undefined}>
              {columna.agrupacion === 'estado' ? <IconoEstado estado={columna.clave as Estado} /> : null}
              <span className="tb-columna-titulo">{columna.titulo}</span>
              <span className="tb-grupo-cuenta">{columna.trabajos.length}</span>
            </div>
          ))}
        </div>
        {filasIndices.map((fila) => (
          <div key={fila} role="row" className="tb-tablero-fila" aria-rowindex={fila + 2}>
            {columnas.map((columna, indice) => {
              const trabajo = visibles[indice]![fila];
              const conBoton = !trabajo && fila === visibles[indice]!.length && columna.trabajos.length > visibles[indice]!.length;
              // Con varias columnas, una celda vacía no ocupa sitio: la columna termina en su última tarjeta.
              if (varias && !trabajo && !conBoton) return null;
              const hueco = `${columna.clave}:${fila}`;
              return (
                <div key={columna.clave} role="gridcell" className="tb-celda" aria-colindex={indice + 1} data-hueco={varias ? hueco : undefined} style={colocar(indice, hueco)}>
                  {trabajo ? (
                    <Tarjeta
                      key={trabajo.id}
                      trabajo={trabajo}
                      props={conjuntoProps}
                      enlace={enlaceDe(trabajo)}
                      enfocable={fila === filaActiva && indice === columnaActiva}
                      fila={fila}
                      columna={indice}
                      reciente={recientes?.has(trabajo.id)}
                      carga={resaltados?.get(trabajo.id)}
                      porEstado={columna.agrupacion === 'estado'}
                    />
                  ) : null}
                  {conBoton ? (
                    <button
                      type="button"
                      className="tb-boton tb-boton-fantasma tb-mostrar-mas"
                      onClick={() => setMostradas((anterior) => ({ ...anterior, [columna.clave]: (anterior[columna.clave] ?? POR_TANDA) + POR_TANDA }))}
                    >
                      Mostrar {Math.min(POR_TANDA, columna.trabajos.length - visibles[indice]!.length)} más de {columna.titulo.toLowerCase()}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}
        {/* La fila de pie siempre está: en el móvil, una columna elegida que se vacía (la tarjeta pasó a otra) dice
            «Sin trabajos» en vez de dejar la rejilla sin nada que ver (r2, guion a 390 px). */}
        <div role="row" className="tb-tablero-fila" aria-rowindex={filas + 2}>
          {columnas.map((columna, indice) => {
            const faltan = columna.trabajos.length - visibles[indice]!.length;
            return (
              <div key={columna.clave} role="gridcell" className="tb-celda tb-celda-pie" aria-colindex={indice + 1} data-hueco={varias ? `${columna.clave}:pie` : undefined}
                style={colocar(indice, `${columna.clave}:pie`)}>
                {faltan > 0 && visibles[indice]!.length === filas ? (
                  <button
                    type="button"
                    className="tb-boton tb-boton-fantasma tb-mostrar-mas"
                    onClick={() => setMostradas((anterior) => ({ ...anterior, [columna.clave]: (anterior[columna.clave] ?? POR_TANDA) + POR_TANDA }))}
                  >
                    Mostrar {Math.min(POR_TANDA, faltan)} más
                  </button>
                ) : columna.trabajos.length === 0 ? <span className="tb-suave">Sin trabajos</span> : <span />}
              </div>
            );
          })}
        </div>
      </div>
      </div>
    </>
  );
}

function usarEstrecha(consulta = '(max-width: 560px)') {
  const [estrecha, setEstrecha] = useState(() => window.matchMedia(consulta).matches);
  useEffect(() => {
    const medio = window.matchMedia(consulta);
    const alCambiar = () => setEstrecha(medio.matches);
    medio.addEventListener('change', alCambiar);
    return () => medio.removeEventListener('change', alCambiar);
  }, [consulta]);
  return estrecha;
}

/** ESPEC-TABLERO §1: bajo 560 px, una columna a la vez con un selector de estado desplazable. */
export function Columnas(propiedades: {
  columnas: Grupo[];
  props: readonly Propiedad[];
  enlaceDe: (trabajo: TrabajoTablero) => string;
  /** Trabajos que acaban de cambiar de columna por el flujo en vivo. */
  recientes?: ReadonlySet<string>;
  resaltados?: ReadonlyMap<string, Resaltado>;
  /** Sitio de la cabecera para las flechas o las pastillas en móvil. */
  ranuraSelector?: HTMLElement | null;
}) {
  const estrecha = usarEstrecha();
  const { columnas, ranuraSelector, ...resto } = propiedades;
  const [elegida, setElegida] = useState<string | null>(null);
  const selector = useRef<HTMLFieldSetElement>(null);
  const columna = columnas.find(({ clave }) => clave === elegida) ?? columnas.find(({ trabajos }) => trabajos.length) ?? columnas[0];
  // Centra la pastilla dentro de su fila sin desplazar la cabecera al cargar el tablero con zoom.
  useEffect(() => {
    const fila = selector.current;
    const pastilla = fila?.querySelector('input:checked')?.closest('label');
    if (!estrecha || !fila || !pastilla) return;
    const caja = fila.getBoundingClientRect();
    const etiqueta = pastilla.getBoundingClientRect();
    fila.scrollBy({ left: (etiqueta.left + etiqueta.right - caja.left - caja.right) / 2 });
  }, [estrecha, columna?.clave, ranuraSelector]);
  if (!estrecha) return <Rejilla {...resto} columnas={columnas} ranuraFlechas={ranuraSelector} />;
  if (!columna) return null;
  const pastillas = (
      <fieldset className="tb-columnas-selector" ref={selector}>
        <legend className="visualmente-oculto">Columna del tablero</legend>
        {columnas.map(({ clave, titulo, trabajos }) => (
          <label key={clave} className="tb-pastilla">
            <input type="radio" name="tb-columna" value={clave} checked={clave === columna.clave} onChange={() => setElegida(clave)} />
            <span>{titulo} <span className="tb-dato">{trabajos.length}</span></span>
          </label>
        ))}
      </fieldset>
  );
  return (
    <>
      {ranuraSelector ? createPortal(pastillas, ranuraSelector) : pastillas}
      <Rejilla {...resto} columnas={[columna]} conSelector />
    </>
  );
}
