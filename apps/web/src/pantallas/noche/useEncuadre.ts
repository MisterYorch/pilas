import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  limitarDesplazamiento, limitarZoom, PASO_ZOOM, ZOOM_MINIMO, zoomAnclado, type Encuadre, type Punto,
} from './encuadre.js';
import { animarDesplazamiento } from './movimiento.js';

const punto = (evento: { clientX: number; clientY: number }): Punto => ({ x: evento.clientX, y: evento.clientY });
const centro = (a: Punto, b: Punto): Punto => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distancia = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y);
const limiteDeArrastre = 5;
const pausaAnuncioZoom = 250;
const claveAyuda = 'pilas:linea-gestos';

function medir(elemento: HTMLElement): Encuadre {
  const zonas = elemento.querySelector<HTMLElement>('.unifilar-zonas')!.offsetWidth;
  const eje = elemento.querySelector<HTMLElement>('.unifilar-eje')!.offsetHeight;
  const lienzo = elemento.querySelector<HTMLElement>('.unifilar-lienzo')!;
  return {
    origen: { x: elemento.scrollLeft, y: elemento.scrollTop },
    lienzo: { x: lienzo.offsetWidth, y: lienzo.offsetHeight },
    visible: { x: Math.max(0, elemento.clientWidth - zonas), y: Math.max(0, elemento.clientHeight - eje) },
  };
}

function encuadrar(elemento: HTMLElement, punto: Punto) {
  const vista = medir(elemento);
  return limitarDesplazamiento(vista, {
    x: punto.x * vista.lienzo.x - vista.visible.x / 2,
    y: punto.y * vista.lienzo.y - vista.visible.y / 2,
  });
}

function puntoLocal(elemento: HTMLElement, vista: Encuadre, posicion: Punto): Punto {
  const caja = elemento.getBoundingClientRect();
  const izquierda = caja.left + elemento.clientLeft + elemento.clientWidth - vista.visible.x;
  const arriba = caja.top + elemento.clientTop + elemento.clientHeight - vista.visible.y;
  return {
    x: Math.max(0, Math.min(vista.visible.x, posicion.x - izquierda)),
    y: Math.max(0, Math.min(vista.visible.y, posicion.y - arriba)),
  };
}

export function useEncuadre(seleccion: Punto | undefined, inicio?: Punto) {
  const region = useRef<HTMLDivElement>(null);
  const minimapa = useRef<HTMLDivElement>(null);
  const [encuadreInicial] = useState(inicio);
  const cancelarViaje = useRef<(() => void) | undefined>(undefined);
  const zoomActual = useRef(ZOOM_MINIMO);
  const [zoom, setZoom] = useState(ZOOM_MINIMO);
  const [encuadre, setEncuadre] = useState<Encuadre>();
  const [zoomAnunciado, setZoomAnunciado] = useState(ZOOM_MINIMO * 100);
  const anuncioPendiente = useRef<number | undefined>(undefined);
  const [mostrarAyuda, setMostrarAyuda] = useState(() => {
    try { return !sessionStorage.getItem(claveAyuda); } catch { return true; }
  });
  const ayudaUsada = useRef(!mostrarAyuda);
  const ocultarAyuda = useCallback(() => {
    if (ayudaUsada.current) return;
    ayudaUsada.current = true;
    setMostrarAyuda(false);
    try { sessionStorage.setItem(claveAyuda, '1'); } catch { /* El visor también funciona sin almacenamiento. */ }
  }, []);

  const anunciarZoom = useCallback((nivel: number, gestoContinuo = false) => {
    window.clearTimeout(anuncioPendiente.current);
    const porcentaje = Math.round(nivel * 100);
    if (gestoContinuo) {
      anuncioPendiente.current = window.setTimeout(() => setZoomAnunciado(porcentaje), pausaAnuncioZoom);
    } else {
      setZoomAnunciado(porcentaje);
    }
  }, []);

  useEffect(() => () => window.clearTimeout(anuncioPendiente.current), []);

  const sincronizarVista = useCallback(() => {
    const elemento = region.current;
    if (!elemento) return;
    const vista = medir(elemento);
    elemento.style.setProperty('--recorrido-tiempo', `${vista.origen.x}px`);
    elemento.style.setProperty('--fin-visible-horas', `${vista.origen.x + vista.visible.x}px`);
    if (zoomActual.current === ZOOM_MINIMO) return;
    setEncuadre((anterior) => anterior
      && anterior.origen.x === vista.origen.x && anterior.origen.y === vista.origen.y
      && anterior.visible.x === vista.visible.x && anterior.visible.y === vista.visible.y
      && anterior.lienzo.x === vista.lienzo.x && anterior.lienzo.y === vista.lienzo.y ? anterior : vista);
  }, []);

  const devolverFoco = useCallback(() => {
    if (minimapa.current?.contains(document.activeElement)) region.current?.focus();
  }, []);

  const aplicarZoom = useCallback((factor: number, desde?: Punto, hasta?: Punto) => {
    const elemento = region.current;
    if (!elemento) return;
    const anterior = zoomActual.current;
    const siguiente = limitarZoom(anterior * factor);
    if (desde || siguiente !== anterior) anunciarZoom(siguiente, Boolean(desde));
    const vista = medir(elemento);
    const ancla = desde ? puntoLocal(elemento, vista, desde) : { x: vista.visible.x / 2, y: vista.visible.y / 2 };
    const destino = hasta ? puntoLocal(elemento, vista, hasta) : ancla;
    if (siguiente === anterior && ancla.x === destino.x && ancla.y === destino.y) return;
    ocultarAyuda();
    cancelarViaje.current?.();
    const origen = zoomAnclado(vista, siguiente / anterior, ancla, destino);
    if (siguiente === ZOOM_MINIMO) devolverFoco();
    zoomActual.current = siguiente;
    elemento.style.setProperty('--zoom', String(siguiente));
    elemento.scrollTo(origen.x, origen.y);
    setZoom(siguiente);
  }, [anunciarZoom, devolverFoco, ocultarAyuda]);

  function encajar() {
    const elemento = region.current;
    if (!elemento) return;
    cancelarViaje.current?.();
    devolverFoco();
    zoomActual.current = ZOOM_MINIMO;
    elemento.style.removeProperty('--zoom');
    elemento.scrollTo(0, 0);
    setZoom(ZOOM_MINIMO);
    anunciarZoom(ZOOM_MINIMO);
  }

  useLayoutEffect(() => {
    const elemento = region.current;
    if (!elemento || !encuadreInicial) return;
    const destino = encuadrar(elemento, encuadreInicial);
    elemento.scrollTo(destino.x, destino.y);
  }, [encuadreInicial]);

  useLayoutEffect(() => {
    const elemento = region.current;
    if (!elemento) return;
    let marcoPendiente: number | undefined;
    const sincronizar = () => {
      if (marcoPendiente !== undefined) return;
      marcoPendiente = requestAnimationFrame(() => {
        marcoPendiente = undefined;
        sincronizarVista();
      });
    };
    const observador = new ResizeObserver(sincronizar);
    observador.observe(elemento);
    observador.observe(elemento.querySelector('.unifilar-rejilla')!);
    elemento.addEventListener('scroll', sincronizar, { passive: true });
    return () => {
      elemento.removeEventListener('scroll', sincronizar);
      observador.disconnect();
      if (marcoPendiente !== undefined) cancelAnimationFrame(marcoPendiente);
    };
  }, [sincronizarVista]);

  useLayoutEffect(() => {
    sincronizarVista();
  }, [zoom, sincronizarVista]);

  useEffect(() => {
    const elemento = region.current;
    if (!elemento) return;
    const alGirar = (evento: WheelEvent) => {
      const { deltaX, deltaY, deltaMode, shiftKey } = evento;
      if (!deltaX && !deltaY) return;
      const unidad = deltaMode === 1 ? 16 : deltaMode === 2 ? elemento.clientWidth : 1;
      if (shiftKey || !deltaY) {
        evento.preventDefault();
        cancelarViaje.current?.();
        ocultarAyuda();
        elemento.scrollLeft += (deltaX || deltaY) * unidad;
        return;
      }
      if (!evento.ctrlKey && !evento.metaKey) return;
      evento.preventDefault();
      const factor = Math.exp(-Math.max(-200, Math.min(200, deltaY * unidad)) / 240);
      aplicarZoom(factor, punto(evento));
    };
    elemento.addEventListener('wheel', alGirar, { passive: false });
    return () => elemento.removeEventListener('wheel', alGirar);
  }, [aplicarZoom, ocultarAyuda]);

  const irA = useCallback((destino: Punto) => {
    const elemento = region.current;
    if (!elemento) return;
    cancelarViaje.current?.();
    const { x, y } = encuadrar(elemento, destino);
    cancelarViaje.current = animarDesplazamiento(elemento, x, y);
  }, []);

  useEffect(() => {
    if (seleccion) irA(seleccion);
    return () => cancelarViaje.current?.();
  }, [irA, seleccion]);

  function desplazar(origen: Punto) {
    cancelarViaje.current?.();
    region.current?.scrollTo(origen.x, origen.y);
  }

  function teclado(evento: KeyboardEvent, soloTiempo = false) {
    const elemento = region.current;
    if (!elemento || evento.altKey || evento.ctrlKey || evento.metaKey) return;
    const vista = medir(elemento);
    let { x, y } = vista.origen;
    const horizontal = vista.visible.x / 5;
    const vertical = vista.visible.y / 5;
    switch (evento.key) {
      case 'ArrowLeft': x -= horizontal; break;
      case 'ArrowRight': x += horizontal; break;
      case 'ArrowUp': if (soloTiempo) return; y -= vertical; break;
      case 'ArrowDown': if (soloTiempo) return; y += vertical; break;
      case 'Home': if (!soloTiempo) return; x = 0; break;
      case 'End': if (!soloTiempo) return; x = vista.lienzo.x - vista.visible.x; break;
      case '+':
      case '=': evento.preventDefault(); aplicarZoom(PASO_ZOOM); return;
      case '-': evento.preventDefault(); aplicarZoom(1 / PASO_ZOOM); return;
      case '0': evento.preventDefault(); encajar(); return;
      default: return;
    }
    evento.preventDefault();
    desplazar({ x, y });
  }

  const punteros = useRef(new Map<number, Punto>());
  const arrastre = useRef<{ inicio: Punto; origen: Punto } | undefined>(undefined);
  const gesto = useRef(false);

  function presionar(evento: PointerEvent<HTMLDivElement>) {
    if (evento.button !== 0 || punteros.current.size >= 2) return;
    cancelarViaje.current?.();
    const posicion = punto(evento);
    if (punteros.current.size === 0) {
      gesto.current = false;
      arrastre.current = {
        inicio: posicion,
        origen: { x: evento.currentTarget.scrollLeft, y: evento.currentTarget.scrollTop },
      };
    }
    punteros.current.set(evento.pointerId, posicion);
    if (punteros.current.size === 2) {
      gesto.current = true;
      for (const id of punteros.current.keys()) evento.currentTarget.setPointerCapture(id);
    }
  }

  function mover(evento: PointerEvent<HTMLDivElement>) {
    const anterior = punteros.current.get(evento.pointerId);
    if (!anterior) return;
    const elemento = evento.currentTarget;
    const actual = punto(evento);
    punteros.current.set(evento.pointerId, actual);
    if (punteros.current.size === 2) {
      const otro = [...punteros.current.entries()].find(([id]) => id !== evento.pointerId)![1];
      const anteriorDistancia = distancia(anterior, otro);
      if (anteriorDistancia > 0) aplicarZoom(distancia(actual, otro) / anteriorDistancia, centro(anterior, otro), centro(actual, otro));
      return;
    }
    const base = arrastre.current;
    if (!base || (!gesto.current && distancia(base.inicio, actual) < limiteDeArrastre)) return;
    const dx = base.inicio.x - actual.x;
    const dy = base.inicio.y - actual.y;
    const desplazamientoNativo = evento.pointerType === 'touch' && zoomActual.current === ZOOM_MINIMO;
    if (!gesto.current) {
      if (desplazamientoNativo && Math.abs(dy) > Math.abs(dx)) return;
      gesto.current = true;
      ocultarAyuda();
      elemento.setPointerCapture(evento.pointerId);
      elemento.dataset.arrastrando = '';
    }
    desplazar({ x: base.origen.x + dx, y: desplazamientoNativo ? elemento.scrollTop : base.origen.y + dy });
  }

  function soltar(evento: PointerEvent<HTMLDivElement>) {
    if (!punteros.current.delete(evento.pointerId)) return;
    const elemento = evento.currentTarget;
    const siguiente = punteros.current.values().next().value;
    arrastre.current = siguiente ? { inicio: siguiente, origen: { x: elemento.scrollLeft, y: elemento.scrollTop } } : undefined;
    if (!siguiente) delete elemento.dataset.arrastrando;
  }

  return {
    region, minimapa, zoom, zoomAnunciado, mostrarAyuda, encuadre, encajar, aplicarZoom, teclado, desplazar, irA,
    medir: () => medir(region.current!),
    punteros: {
      onPointerDown: presionar,
      onPointerMove: mover,
      onPointerUp: soltar,
      onPointerCancel: soltar,
      onPointerLeave: (evento: PointerEvent<HTMLDivElement>) => {
        if (!evento.currentTarget.hasPointerCapture(evento.pointerId)) soltar(evento);
      },
      onLostPointerCapture: (evento: PointerEvent<HTMLDivElement>) => {
        if (evento.target === evento.currentTarget) soltar(evento);
      },
      onClickCapture: (evento: React.MouseEvent<HTMLDivElement>) => {
        if (gesto.current && evento.detail > 0) {
          evento.preventDefault();
          evento.stopPropagation();
        }
        gesto.current = false;
      },
    },
  };
}
