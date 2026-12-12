import { useEffect, useRef, useState } from 'react';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu';
import { DotsThreeIcon } from '@phosphor-icons/react/DotsThree';
import { NOMBRE_DESTINO, type AccionFicha, type DestinoFicha } from './ficha-accion';

/** Encabezado que recibe el foco al ir a una sección: el paso concreto si existe, si no el de la sección. */
const OBJETIVOS: Record<DestinoFicha, string[]> = {
  inspeccion: ['titulo-punto', 'titulo-resumen', 'fm-inspeccion'],
  entrega: ['titulo-compuerta', 'tb-entrega'],
  actividad: ['tb-actividad'],
};

export function objetivoDe(destino: DestinoFicha): HTMLElement | null {
  for (const id of OBJETIVOS[destino]) {
    const elemento = document.getElementById(id);
    if (elemento) return elemento;
  }
  return null;
}

/** Mientras dura el desplazamiento suave hacia una sección, la guarda de foco no corta ese salto (solo ese). */
let desplazamiento: { elemento: HTMLElement; hasta: number } | null = null;

/** Lleva el foco al encabezado de la sección y lo deja arriba, con su contenido a la vista. */
export function irASeccion(destino: DestinoFicha | HTMLElement | null, suave = true) {
  const elemento = destino instanceof HTMLElement || destino === null ? destino : objetivoDe(destino);
  if (!elemento) return;
  desplazamiento = { elemento, hasta: performance.now() + 900 };
  elemento.focus({ preventScroll: true });
  const reducido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  elemento.scrollIntoView({ block: 'start', behavior: suave && !reducido ? 'smooth' : 'instant' });
}

/**
 * WCAG 2.4.11: el foco nunca queda debajo de la barra flotante. El alto real se publica en `--fm-barra-alto` para el
 * `scroll-padding` del documento (ficha.css); además, tras el desplazamiento propio del navegador, se mide la caja del
 * elemento enfocado y, si la barra lo tapa, se sube lo justo. Si una sección de la ficha crece después del Tab,
 * se conserva la posición visible del foco mientras el documento siga en el mismo punto de desplazamiento.
 */
function usarBarraSinTapar(barra: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const elemento = barra.current;
    const raiz = document.documentElement;
    if (!elemento) return;
    const ficha = elemento.closest('.fm-ficha');
    const publicar = () => raiz.style.setProperty('--fm-barra-alto', `${Math.ceil(elemento.getBoundingClientRect().height)}px`);

    let posicion: { objetivo: HTMLElement; arriba: number; scroll: number } | undefined;
    const guardarPosicion = (objetivo: HTMLElement) => {
      const { top, bottom } = objetivo.getBoundingClientRect();
      posicion = top < window.innerHeight && bottom > 0
        ? { objetivo, arriba: top, scroll: window.scrollY }
        : undefined;
    };
    const conservarPosicion = () => {
      if (!posicion || document.activeElement !== posicion.objetivo) return;
      const { objetivo, arriba, scroll } = posicion;
      // El anclaje del navegador o la persona ya pueden haber desplazado el documento.
      if (window.scrollY === scroll) {
        const diferencia = objetivo.getBoundingClientRect().top - arriba;
        if (Math.abs(diferencia) >= 1) window.scrollBy({ top: diferencia, behavior: 'instant' });
      }
      guardarPosicion(objetivo);
    };
    publicar();
    const observador = typeof ResizeObserver === 'function' ? new ResizeObserver((cambios) => {
      if (cambios.some(({ target }) => target === elemento)) publicar();
      if (cambios.some(({ target }) => target === ficha)) conservarPosicion();
    }) : null;
    observador?.observe(elemento);
    if (ficha) observador?.observe(ficha);

    let cuadro = 0;
    const revisar = (evento: FocusEvent) => {
      posicion = undefined;
      const objetivo = evento.target;
      if (!(objetivo instanceof HTMLElement) || elemento.contains(objetivo) || objetivo.closest('[role="dialog"], [role="menu"]')) return;
      if (desplazamiento?.elemento === objetivo && performance.now() < desplazamiento.hasta) return;
      const seguir = ficha?.contains(objetivo) && objetivo.matches(':focus-visible');
      if (seguir) guardarPosicion(objetivo);
      cancelAnimationFrame(cuadro);
      cuadro = requestAnimationFrame(() => {
        if (document.activeElement !== objetivo) return;
        if (getComputedStyle(elemento).position === 'fixed') {
          const tope = elemento.getBoundingClientRect().top;
          const caja = objetivo.getBoundingClientRect();
          const margen = 12;
          if (caja.bottom + margen > tope && caja.top < tope + elemento.offsetHeight) {
            window.scrollBy({ top: Math.min(caja.bottom + margen - tope, Math.max(caja.top - margen, 0)), behavior: 'instant' });
          }
        }
        if (seguir && posicion?.scroll !== window.scrollY) guardarPosicion(objetivo);
      });
    };
    document.addEventListener('focusin', revisar);
    return () => {
      cancelAnimationFrame(cuadro);
      observador?.disconnect();
      document.removeEventListener('focusin', revisar);
      raiz.style.removeProperty('--fm-barra-alto');
    };
  }, [barra]);
}

/**
 * La regla del único principal (DESIGN.md): cuando la sección de la acción ya está a la vista, su propio botón es el
 * principal y la barra pasa a tono suave.
 */
function usarSeccionALaVista(destino: DestinoFicha) {
  const [aLaVista, setALaVista] = useState(false);
  useEffect(() => {
    const seccion = objetivoDe(destino)?.closest('section');
    if (!seccion || typeof IntersectionObserver !== 'function') return;
    const observador = new IntersectionObserver(([entrada]) => setALaVista(Boolean(entrada?.isIntersecting)), {
      rootMargin: '-20% 0px -30% 0px',
    });
    observador.observe(seccion);
    return () => observador.disconnect();
  }, [destino]);
  return aLaVista;
}

export function BarraAccion({ accion, puedeComentar }: { accion: AccionFicha; puedeComentar: boolean }) {
  const barra = useRef<HTMLDivElement>(null);
  const aLaVista = usarSeccionALaVista(accion.destino);
  // El cambio de acción (p. ej. de «Empezar inspección» a «Entregar») se anuncia; el primero no, ya está en pantalla.
  const [anuncio, setAnuncio] = useState('');
  const anterior = useRef(accion.texto);
  useEffect(() => {
    if (anterior.current === accion.texto) return;
    anterior.current = accion.texto;
    setAnuncio(`Siguiente paso: ${accion.texto}. ${accion.detalle}.`);
  }, [accion.texto, accion.detalle]);
  const destinoMenu = useRef<HTMLElement | null>(null);
  const disparador = useRef<HTMLButtonElement>(null);
  usarBarraSinTapar(barra);

  const secundarias: Array<{ valor: string; texto: string; ir: () => HTMLElement | null }> = [
    ...(['inspeccion', 'entrega', 'actividad'] as const)
      .filter((destino) => destino !== accion.destino)
      .map((destino) => ({ valor: destino, texto: `Ir a ${NOMBRE_DESTINO[destino]}`, ir: () => objetivoDe(destino) })),
    ...(puedeComentar ? [{ valor: 'comentar', texto: 'Escribir un comentario', ir: () => document.getElementById('tb-comentario') }] : []),
    { valor: 'propiedades', texto: 'Ver propiedades', ir: () => document.getElementById('tb-propiedades') },
  ];

  return (
    <div
      className="fm-barra"
      ref={barra}
      role="group"
      aria-label="Acción del trabajo"
      data-propia={accion.propia || undefined}
      data-seccion-visible={aLaVista || undefined}
    >
      <span className="visualmente-oculto" role="status">{anuncio}</span>
      <button
        type="button"
        className="fm-barra-principal"
        aria-labelledby="fm-barra-texto"
        aria-describedby="fm-barra-detalle"
        onClick={() => irASeccion(accion.destino)}
      >
        <span className="fm-barra-texto" id="fm-barra-texto">{accion.texto}</span>
        <span className="fm-barra-detalle" id="fm-barra-detalle">{accion.detalle}</span>
      </button>
      <Menu>
        <MenuTrigger ref={disparador} className="fm-barra-mas" aria-label="Más acciones del trabajo">
          <DotsThreeIcon aria-hidden focusable={false} weight="regular" size={22} />
        </MenuTrigger>
        <MenuContent
          className="fm-menu"
          side="top"
          align="end"
          sideOffset={8}
          finalFocus={() => destinoMenu.current ?? disparador.current}
        >
          {secundarias.map(({ valor, texto, ir }) => (
            <MenuItem
              key={valor}
              value={valor}
              className="fm-menu-item"
              onSelect={() => {
                const objetivo = ir();
                destinoMenu.current = objetivo;
                // Tras devolver el foco, el menú ya cerró: se desplaza al destino con su encabezado arriba.
                requestAnimationFrame(() => {
                  irASeccion(objetivo);
                  destinoMenu.current = null;
                });
              }}
            >
              {texto}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
      {/* PULIDO-PANTALLAS r2 (TMP-166, P1-2): entre 721 y 960 px la acción mide 44 y su detalle va en esta línea propia.
          Es solo visual: el botón conserva el detalle como descripción accesible. */}
      <span className="fm-barra-nota" aria-hidden="true">{accion.detalle}</span>
    </div>
  );
}
