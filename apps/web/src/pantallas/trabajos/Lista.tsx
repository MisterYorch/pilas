import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { ESTADO_NAVEGACION } from '../../carcasa/movimiento';
import type { Grupo } from './agrupar';
import { Icono } from './iconos';
import { NOMBRE_ESTADO, NOMBRE_PRIORIDAD, type TrabajoTablero } from './modelo';
import { Avisos, EstadoChip, Etiquetas, FormaPrioridad, haceCuanto, Hora, IconoEstado, Responsable } from './piezas';
import type { Propiedad } from './vista';

type Fila =
  | { tipo: 'grupo'; clave: string; titulo: string; cuenta: number; nivel: 0 | 1; agrupacion: string; plegado: boolean }
  | { tipo: 'trabajo'; trabajo: TrabajoTablero; nivel: 0 | 1 | 2 };

// ESPEC-TABLERO §1: fila de 44 y subgrupo de 32 (36 aquí, por el texto de 14 px); en móvil la fila pasa a tres renglones.
// Son solo la estimación inicial (escalada por el tamaño del texto): cada fila dibujada se mide y su alto real manda,
// así una fila que crece al 200 % de texto empuja a las siguientes en vez de taparlas (WCAG 1.4.4 y 1.4.10).
const ALTO = { grupo: 44, subgrupo: 36, trabajo: 44, trabajoMovil: 84 } as const;
const MARGEN = 600; // px dibujados por encima y por debajo de la pantalla

/** Tamaño del texto raíz respecto a 16 px: el zoom de solo texto del navegador escala las estimaciones. */
function escalaTexto(): number {
  if (typeof window === 'undefined') return 1;
  const raiz = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(raiz) && raiz > 0 ? raiz / 16 : 1;
}

const claveFila = (fila: Fila) => (fila.tipo === 'grupo' ? `g:${fila.clave}` : `t:${fila.trabajo.id}`);

/** Punto de regreso de la lista (P2-2): el trabajo abierto y a qué altura de la pantalla estaba su fila. */
const CLAVE_REGRESO = 'pilas:tablero:lista-regreso';
interface Regreso { etiqueta: string; id: string; arriba: number }

function guardarRegreso(regreso: Regreso) {
  try {
    sessionStorage.setItem(CLAVE_REGRESO, JSON.stringify(regreso));
  } catch {
    // Sin almacenamiento de sesión se vuelve al principio de la lista.
  }
}

/** Lee el punto de regreso sin borrarlo: si la lista se vuelve a montar antes de aplicarlo, no se pierde. */
function leerRegreso(etiqueta: string): Regreso | null {
  try {
    const crudo = sessionStorage.getItem(CLAVE_REGRESO);
    if (!crudo) return null;
    const regreso = JSON.parse(crudo) as Partial<Regreso>;
    if (regreso.etiqueta !== etiqueta || typeof regreso.id !== 'string' || typeof regreso.arriba !== 'number') return null;
    return regreso as Regreso;
  } catch {
    return null;
  }
}

function olvidarRegreso() {
  try {
    sessionStorage.removeItem(CLAVE_REGRESO);
  } catch {
    // Sin almacenamiento de sesión no hay nada que olvidar.
  }
}

function usarMovil() {
  const consulta = '(max-width: 760px)';
  const [movil, setMovil] = useState(() => typeof window !== 'undefined' && window.matchMedia(consulta).matches);
  useEffect(() => {
    const medio = window.matchMedia(consulta);
    const alCambiar = () => setMovil(medio.matches);
    medio.addEventListener('change', alCambiar);
    return () => medio.removeEventListener('change', alCambiar);
  }, []);
  return movil;
}

/**
 * A11Y P1-1 (WCAG 2.5.3): filas y tarjetas no llevan aria-label; su nombre es su texto visible. Lo que solo se ve
 * como glifo (estado, prioridad) o no se ve (la referencia, si se ocultó) va en texto oculto, en este orden:
 * referencia y título primero, para que el nombre empiece por lo que se lee.
 */
export function GlifosOcultos({ trabajo, estado, prioridad }: { trabajo: TrabajoTablero; estado: boolean; prioridad: boolean }) {
  const partes: string[] = [];
  if (estado) partes.push(NOMBRE_ESTADO[trabajo.estado]);
  if (prioridad) partes.push(trabajo.prioridad ? `prioridad ${NOMBRE_PRIORIDAD[trabajo.prioridad].toLowerCase()}` : 'sin prioridad');
  return partes.length ? <span className="visualmente-oculto">, {partes.join(', ')}. </span> : null;
}

/** La referencia siempre abre el nombre: visible si la propiedad está activa; si no, en texto oculto. */
export function Referencia({ trabajo, visible }: { trabajo: TrabajoTablero; visible: boolean }) {
  return visible ? <span className="tb-ref">{trabajo.referencia}</span> : <span className="visualmente-oculto">{trabajo.referencia}: </span>;
}

const FilaTrabajo = memo(function FilaTrabajo({ trabajo, props, enlace, enfocable, indice, nivel, estado, alAbrir }: {
  trabajo: TrabajoTablero;
  props: ReadonlySet<Propiedad>;
  enlace: string;
  enfocable: boolean;
  indice: number;
  nivel: number;
  /** «icono» bajo un grupo por estado (el grupo ya lo dice en palabras); «chip» con su palabra en otra agrupación. */
  estado: 'icono' | 'chip' | null;
  alAbrir: (id: string, fila: HTMLElement) => void;
}) {
  return (
    <Link
      to={enlace}
      state={ESTADO_NAVEGACION}
      className="tb-fila"
      data-nivel={nivel}
      data-fila={indice}
      tabIndex={enfocable ? 0 : -1}
      onClick={(evento) => alAbrir(trabajo.id, evento.currentTarget)}
    >
      {/* P2-4: en la fila la prioridad es solo su glifo, como en Dex; la palabra va en el nombre y en el título emergente.
          La tarjeta y la ficha la conservan escrita. */}
      {props.has('prioridad') ? (
        <span className="tb-fila-prioridad" data-prioridad={trabajo.prioridad ?? 'sin'} title={trabajo.prioridad ? NOMBRE_PRIORIDAD[trabajo.prioridad] : 'Sin prioridad'}>
          <FormaPrioridad prioridad={trabajo.prioridad} />
        </span>
      ) : null}
      <Referencia trabajo={trabajo} visible={props.has('referencia')} />
      {estado === 'icono' ? <IconoEstado estado={trabajo.estado} /> : null}
      {estado === 'chip' ? <EstadoChip estado={trabajo.estado} /> : null}
      <span className="tb-fila-titulo">{trabajo.titulo}</span>
      <GlifosOcultos trabajo={trabajo} estado={estado !== 'chip'} prioridad={props.has('prioridad')} />
      <span className="tb-fila-meta">
        <Avisos trabajo={trabajo} />
        {props.has('etiquetas') ? <Etiquetas etiquetas={trabajo.etiquetas} /> : null}
        {props.has('zona') ? <span className="tb-chip">{trabajo.zona}</span> : null}
        {props.has('sistema') && trabajo.sistema ? <span className="tb-chip">{trabajo.sistema}</span> : null}
        {props.has('comentarios') && trabajo.comentarios ? <span className="tb-chip tb-dato">{trabajo.comentarios} coment.</span> : null}
        {props.has('empresa') ? <Responsable empresa={trabajo.empresa} cuadrilla={trabajo.cuadrilla} /> : null}
        {props.has('hora') ? <Hora trabajo={trabajo} /> : null}
        {props.has('actualizado') ? <span className="tb-dato tb-suave">{haceCuanto(trabajo.actualizadoEn)}</span> : null}
      </span>
    </Link>
  );
});

export function Lista({ grupos, props, enlaceDe, etiqueta }: {
  grupos: Grupo[];
  props: readonly Propiedad[];
  enlaceDe: (trabajo: TrabajoTablero) => string;
  etiqueta: string;
}) {
  const movil = usarMovil();
  const [plegados, setPlegados] = useState<ReadonlySet<string>>(() => new Set());
  const [activo, setActivo] = useState<string | null>(null);
  const contenedor = useRef<HTMLDivElement>(null);
  const focoDentro = useRef<HTMLElement | null>(null);
  const enfocarTras = useRef(false);
  const [ventana, setVentana] = useState({ desde: 0, hasta: 1200 });
  const conjuntoProps = useMemo(() => new Set(props), [props]);
  const sinGrupos = grupos.length === 1 && grupos[0]!.agrupacion === 'ninguno';
  // P2-1: el estado se ve siempre. Bajo un grupo por estado basta el glifo (si la propiedad está); si no, con su palabra.
  const porEstado = grupos.some((grupo) => grupo.agrupacion === 'estado' || grupo.subgrupos?.some((sub) => sub.agrupacion === 'estado'));
  const modoEstado: 'icono' | 'chip' | null = porEstado ? (conjuntoProps.has('estado') ? 'icono' : null) : 'chip';

  // Altos medidos por clave de fila; `medidas` cambia cuando alguno cambia, para recalcular las posiciones.
  const altos = useRef(new Map<string, number>());
  const [medidas, setMedidas] = useState(0);
  const [escala, setEscala] = useState(escalaTexto);
  const anchoMedido = useRef(0);
  const observador = useRef<ResizeObserver | null>(null);

  const filas = useMemo(() => {
    const salida: Fila[] = [];
    for (const grupo of grupos) {
      const clave = grupo.clave;
      const plegado = plegados.has(clave);
      if (!sinGrupos) salida.push({ tipo: 'grupo', clave, titulo: grupo.titulo, cuenta: grupo.trabajos.length, nivel: 0, agrupacion: grupo.agrupacion, plegado });
      if (plegado) continue;
      if (grupo.subgrupos) {
        for (const sub of grupo.subgrupos) {
          const claveSub = `${clave}/${sub.clave}`;
          const subPlegado = plegados.has(claveSub);
          salida.push({ tipo: 'grupo', clave: claveSub, titulo: sub.titulo, cuenta: sub.trabajos.length, nivel: 1, agrupacion: sub.agrupacion, plegado: subPlegado });
          if (!subPlegado) for (const trabajo of sub.trabajos) salida.push({ tipo: 'trabajo', trabajo, nivel: 2 });
        }
      } else {
        for (const trabajo of grupo.trabajos) salida.push({ tipo: 'trabajo', trabajo, nivel: sinGrupos ? 0 : 1 });
      }
    }
    return salida;
  }, [grupos, plegados, sinGrupos]);

  const desplazamientos = useMemo(() => {
    const salida = new Float64Array(filas.length + 1);
    for (let i = 0; i < filas.length; i++) {
      const fila = filas[i]!;
      const estimado = (fila.tipo === 'grupo' ? (fila.nivel === 0 ? ALTO.grupo : ALTO.subgrupo) : movil ? ALTO.trabajoMovil : ALTO.trabajo) * escala;
      salida[i + 1] = salida[i]! + (altos.current.get(claveFila(fila)) ?? estimado);
    }
    return salida;
    // `medidas` invalida el cálculo cuando cambia algún alto medido (viven en una referencia).
  }, [filas, movil, escala, medidas]);
  const altoTotal = desplazamientos[filas.length] ?? 0;
  const activoSeguro = Math.max(0, filas.findIndex((fila) => claveFila(fila) === activo));

  // Un solo ResizeObserver para la lista y sus filas dibujadas: cada alto real sustituye a su estimación.
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entradas) => {
      let cambio = false;
      for (const entrada of entradas) {
        const elemento = entrada.target as HTMLElement;
        if (elemento === contenedor.current) {
          // Otro ancho (giro, ventana, texto) invalida lo medido: las filas se vuelven a medir al dibujarse.
          const ancho = Math.round(entrada.contentRect.width);
          if (anchoMedido.current && Math.abs(ancho - anchoMedido.current) > 1) {
            altos.current.clear();
            cambio = true;
          }
          anchoMedido.current = ancho;
          continue;
        }
        const clave = elemento.dataset.medida;
        if (!clave || !elemento.isConnected) continue;
        const alto = elemento.getBoundingClientRect().height;
        if (alto > 0 && Math.abs((altos.current.get(clave) ?? -1) - alto) > 0.5) {
          altos.current.set(clave, alto);
          cambio = true;
        }
      }
      if (cambio) {
        setEscala(escalaTexto());
        setMedidas((n) => n + 1);
      }
    });
    observador.current = ro;
    if (contenedor.current) ro.observe(contenedor.current);
    for (const item of contenedor.current?.querySelectorAll<HTMLElement>('.tb-lista-item') ?? []) ro.observe(item);
    return () => {
      ro.disconnect();
      observador.current = null;
    };
  }, []);

  const observar = useCallback((elemento: HTMLDivElement | null) => {
    if (elemento) observador.current?.observe(elemento);
  }, []);

  const medir = useCallback(() => {
    const caja = contenedor.current?.getBoundingClientRect();
    if (!caja) return;
    const desde = Math.max(0, -caja.top - MARGEN);
    const hasta = -caja.top + window.innerHeight + MARGEN;
    setVentana((anterior) => (Math.abs(anterior.desde - desde) < 120 && Math.abs(anterior.hasta - hasta) < 120 ? anterior : { desde, hasta }));
  }, []);

  useLayoutEffect(() => {
    medir();
    const alRedimensionar = () => {
      setEscala(escalaTexto());
      medir();
    };
    window.addEventListener('scroll', medir, { passive: true });
    window.addEventListener('resize', alRedimensionar);
    return () => {
      window.removeEventListener('scroll', medir);
      window.removeEventListener('resize', alRedimensionar);
    };
  }, [medir, altoTotal]);

  // Búsqueda binaria del primer índice cuyo final queda por debajo de `y`.
  const indiceEn = (y: number) => {
    let bajo = 0;
    let alto = filas.length;
    while (bajo < alto) {
      const medio = (bajo + alto) >> 1;
      if (desplazamientos[medio + 1]! <= y) bajo = medio + 1;
      else alto = medio;
    }
    return bajo;
  };
  const primero = indiceEn(ventana.desde);
  const ultimo = Math.min(filas.length - 1, indiceEn(ventana.hasta));
  const indices: number[] = [];
  for (let i = primero; i <= ultimo; i++) indices.push(i);
  // La fila activa siempre se dibuja para que el foco nunca se pierda al desplazar.
  if (filas.length && activoSeguro < primero) indices.unshift(activoSeguro);
  else if (filas.length && activoSeguro > ultimo) indices.push(activoSeguro);

  useLayoutEffect(() => {
    const perdioFoco = focoDentro.current && document.activeElement === document.body;
    if (!enfocarTras.current && !perdioFoco) return;
    enfocarTras.current = false;
    const fila = contenedor.current?.querySelector<HTMLElement>(`[data-fila="${activoSeguro}"]`);
    fila?.focus({ preventScroll: true });
  });

  // P2-2: al volver de la ficha, la fila abierta recupera su altura en pantalla y el foco. Va tras dos fotogramas
  // para correr después de la carcasa, que al cambiar de ruta enfoca el contenido y sube al principio (App.tsx).
  const filasRef = useRef(filas);
  filasRef.current = filas;
  const desplazamientosRef = useRef(desplazamientos);
  desplazamientosRef.current = desplazamientos;
  useEffect(() => {
    const regreso = leerRegreso(etiqueta);
    if (!regreso) return;
    let fotograma = requestAnimationFrame(() => {
      fotograma = requestAnimationFrame(() => {
        const indice = filasRef.current.findIndex((fila) => fila.tipo === 'trabajo' && fila.trabajo.id === regreso.id);
        const caja = contenedor.current?.getBoundingClientRect();
        if (indice < 0 || !caja) return;
        // Solo ahora se consume: aplicado una vez, el siguiente montaje de la lista no vuelve a saltar.
        olvidarRegreso();
        const arribaLista = caja.top + window.scrollY;
        const destino = Math.max(0, arribaLista + desplazamientosRef.current[indice]! - regreso.arriba);
        window.scrollTo({ top: destino, behavior: 'instant' });
        const clave = claveFila(filasRef.current[indice]!);
        enfocarTras.current = true;
        setActivo(clave);
        medir();
        // La transición de la carcasa (modo «wait») puede devolver el foco a <main> o soltarlo en <body> y subir al
        // principio después de este cuadro: durante ~1 s se reafirman fila y altura mientras nadie haya movido el foco.
        let intentos = 60;
        const reafirmar = () => {
          const activo = document.activeElement;
          const suelto = !activo || activo === document.body || activo.id === 'contenido';
          const fila = contenedor.current?.querySelector<HTMLElement>(`[data-medida="${CSS.escape(clave)}"] [data-fila]`);
          if (suelto && fila) {
            if (window.scrollY < destino - 1) window.scrollTo({ top: destino, behavior: 'instant' });
            fila.focus({ preventScroll: true });
          }
          if (--intentos > 0) fotograma = requestAnimationFrame(reafirmar);
        };
        fotograma = requestAnimationFrame(reafirmar);
      });
    });
    return () => cancelAnimationFrame(fotograma);
    // Solo al montar: es el regreso desde la ficha.
  }, []);

  const alAbrir = useCallback((id: string, fila: HTMLElement) => {
    guardarRegreso({ etiqueta, id, arriba: fila.getBoundingClientRect().top });
  }, [etiqueta]);

  const irA = (indice: number) => {
    if (!filas.length) return;
    const destino = Math.max(0, Math.min(filas.length - 1, indice));
    const caja = contenedor.current?.getBoundingClientRect();
    if (caja) {
      const arriba = caja.top + desplazamientos[destino]!;
      const abajo = caja.top + desplazamientos[destino + 1]!;
      const cabecera = 140; // barra fija y cabecera del tablero
      if (arriba < cabecera) window.scrollBy({ top: arriba - cabecera, behavior: 'instant' });
      else if (abajo > window.innerHeight - 96) window.scrollBy({ top: abajo - window.innerHeight + 96, behavior: 'instant' });
    }
    const clave = claveFila(filas[destino]!);
    if (clave !== activo) {
      enfocarTras.current = true;
      setActivo(clave);
    }
    medir();
  };

  const alternar = (clave: string, abrir?: boolean) => {
    setPlegados((anterior) => {
      const siguiente = new Set(anterior);
      const plegar = abrir === undefined ? !siguiente.has(clave) : !abrir;
      if (plegar) siguiente.add(clave);
      else siguiente.delete(clave);
      return siguiente;
    });
  };

  const alTeclear = (evento: KeyboardEvent<HTMLDivElement>) => {
    // Con Ctrl, Cmd o Alt la tecla es de otro (Ctrl+K busca, Ctrl+J abre la guía): no se consume (WCAG 2.1.4).
    if (evento.ctrlKey || evento.metaKey || evento.altKey) return;
    const objetivo = evento.target as HTMLElement;
    const indice = Number(objetivo.closest('[data-fila]')?.getAttribute('data-fila') ?? activoSeguro);
    const fila = filas[indice];
    switch (evento.key) {
      case 'ArrowDown': case 'j': irA(indice + 1); break;
      case 'ArrowUp': case 'k': irA(indice - 1); break;
      case 'Home': irA(0); break;
      case 'End': irA(filas.length - 1); break;
      case 'PageDown': irA(indice + 10); break;
      case 'PageUp': irA(indice - 10); break;
      case 'ArrowLeft':
        if (fila?.tipo === 'grupo' && !fila.plegado) alternar(fila.clave, false);
        else if (fila?.tipo === 'trabajo') {
          for (let i = indice - 1; i >= 0; i--) if (filas[i]!.tipo === 'grupo') { irA(i); break; }
        } else return;
        break;
      case 'ArrowRight':
        if (fila?.tipo === 'grupo' && fila.plegado) alternar(fila.clave, true);
        else return;
        break;
      default:
        return;
    }
    evento.preventDefault();
  };

  if (!filas.length) return null;

  return (
    <div
      ref={contenedor}
      className="tb-lista"
      role="list"
      aria-label={etiqueta}
      style={{ height: altoTotal }}
      onKeyDown={alTeclear}
      onFocus={(evento) => {
        const fila = evento.target.closest<HTMLElement>('[data-fila]');
        const clave = fila?.closest<HTMLElement>('[data-medida]')?.dataset.medida;
        focoDentro.current = fila;
        if (clave && clave !== activo) setActivo(clave);
      }}
      onBlur={(evento) => {
        if (evento.relatedTarget) {
          if (!evento.currentTarget.contains(evento.relatedTarget)) focoDentro.current = null;
          return;
        }
        // Un nodo movido puede emitir blur durante el commit. El efecto de layout aún puede devolverle el foco.
        const elemento = focoDentro.current;
        queueMicrotask(() => {
          if (focoDentro.current === elemento && document.activeElement !== elemento) focoDentro.current = null;
        });
      }}
    >
      {indices.map((indice) => {
        const fila = filas[indice]!;
        const clave = claveFila(fila);
        // Sin alto fijo: la fila crece con su contenido y el observador lleva su alto real a las posiciones.
        const estilo = { transform: `translateY(${desplazamientos[indice]}px)` };
        return (
          <div key={clave} ref={observar} data-medida={clave} role="listitem" className="tb-lista-item" style={estilo} aria-setsize={filas.length} aria-posinset={indice + 1}>
            {fila.tipo === 'grupo' ? (
              <button
                type="button"
                className="tb-grupo"
                data-nivel={fila.nivel}
                data-fila={indice}
                data-agrupacion={fila.agrupacion}
                data-clave={fila.clave.split('/').at(-1)}
                tabIndex={indice === activoSeguro ? 0 : -1}
                aria-expanded={!fila.plegado}
                onClick={() => alternar(fila.clave)}
              >
                <Icono.abrir className="tb-grupo-flecha" />
                {fila.agrupacion === 'estado' ? <IconoEstado estado={fila.clave.split('/').at(-1) as TrabajoTablero['estado']} /> : null}
                <span className="tb-grupo-titulo">{fila.titulo}</span>
                <span className="tb-grupo-cuenta">{fila.cuenta}</span>
              </button>
            ) : (
              <FilaTrabajo
                trabajo={fila.trabajo}
                props={conjuntoProps}
                enlace={enlaceDe(fila.trabajo)}
                enfocable={indice === activoSeguro}
                indice={indice}
                nivel={fila.nivel}
                estado={modoEstado}
                alAbrir={alAbrir}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
