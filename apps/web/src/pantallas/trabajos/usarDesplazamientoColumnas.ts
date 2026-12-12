import { useEffect, useRef, useState, type DragEvent, type PointerEvent } from 'react';

const BORDE = 64;
const MAX_PIXELES_POR_SEGUNDO = 1000;
const ESTADO_INICIAL = { anterior: false, siguiente: false };
const INTERACTIVO = 'a, button, input, textarea, select, label, [contenteditable], [tabindex], span, svg';

export function usarDesplazamientoColumnas(varias: boolean) {
  const panel = useRef<HTMLDivElement>(null);
  const [extremos, setExtremos] = useState(ESTADO_INICIAL);
  const [arrastrandoTarjeta, setArrastrandoTarjeta] = useState(false);
  const destinoFlecha = useRef<number | null>(null);
  const mano = useRef<{ id: number; x: number; origen: number } | null>(null);
  const arrastre = useRef({ tarjeta: false, velocidad: 0, cuadro: 0, anterior: 0 });

  function pararBorde() {
    const estado = arrastre.current;
    cancelAnimationFrame(estado.cuadro);
    estado.cuadro = estado.velocidad = estado.anterior = 0;
  }

  function terminarTarjeta() {
    arrastre.current.tarjeta = false;
    pararBorde();
  }

  useEffect(() => {
    const caja = panel.current;
    if (!caja || !varias) return;
    const actualizar = () => {
      const anterior = caja.scrollLeft > 1;
      const siguiente = caja.scrollLeft < caja.scrollWidth - caja.clientWidth - 1;
      setExtremos((actual) => actual.anterior === anterior && actual.siguiente === siguiente ? actual : { anterior, siguiente });
    };
    const olvidarDestino = () => { destinoFlecha.current = null; };
    const terminarGesto = () => {
      terminarTarjeta();
      setArrastrandoTarjeta(false);
    };
    const alGirar = (evento: WheelEvent) => {
      olvidarDestino();
      if (!evento.shiftKey || evento.ctrlKey || evento.metaKey || caja.scrollWidth <= caja.clientWidth) return;
      const paso = evento.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : evento.deltaMode === WheelEvent.DOM_DELTA_PAGE ? caja.clientWidth : 1;
      evento.preventDefault();
      caja.scrollLeft += (evento.deltaX || evento.deltaY) * paso;
    };

    actualizar();
    const observar = new ResizeObserver(actualizar);
    observar.observe(caja);
    if (caja.firstElementChild) observar.observe(caja.firstElementChild);
    caja.addEventListener('scroll', actualizar, { passive: true });
    caja.addEventListener('scrollend', olvidarDestino);
    caja.addEventListener('wheel', alGirar, { passive: false });
    window.addEventListener('dragend', terminarGesto);
    window.addEventListener('blur', terminarGesto);
    return () => {
      observar.disconnect();
      caja.removeEventListener('scroll', actualizar);
      caja.removeEventListener('scrollend', olvidarDestino);
      caja.removeEventListener('wheel', alGirar);
      window.removeEventListener('dragend', terminarGesto);
      window.removeEventListener('blur', terminarGesto);
      olvidarDestino();
      terminarTarjeta();
    };
  }, [varias]);

  function saltar(direccion: -1 | 1) {
    const caja = panel.current;
    if (!caja) return;
    const origen = caja.getBoundingClientRect().left + caja.clientLeft;
    const anterior = destinoFlecha.current ?? caja.scrollLeft;
    const limites = Array.from(caja.querySelectorAll('[role="columnheader"]'), (columna) => columna.getBoundingClientRect().left - origen + caja.scrollLeft);
    const limite = direccion > 0 ? limites.find((x) => x > anterior + 1) : limites.findLast((x) => x < anterior - 1);
    const maximo = caja.scrollWidth - caja.clientWidth;
    const destino = Math.max(0, Math.min(maximo, limite ?? anterior + direccion * caja.clientWidth));
    const inmediato = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      || document.documentElement.hasAttribute('data-animaciones-pausadas');
    destinoFlecha.current = inmediato ? null : destino;
    caja.scrollBy({ left: destino - caja.scrollLeft, behavior: inmediato ? 'instant' : 'smooth' });
  }

  function iniciarMano(evento: PointerEvent<HTMLDivElement>) {
    const caja = evento.currentTarget;
    destinoFlecha.current = null;
    const control = (evento.target as Element).closest(INTERACTIVO);
    if (evento.pointerType !== 'mouse' || evento.button !== 0 || caja.scrollWidth <= caja.clientWidth
      || evento.clientX >= caja.getBoundingClientRect().left + caja.clientWidth
      || evento.clientY >= caja.getBoundingClientRect().top + caja.clientHeight
      || (control && caja.contains(control))) return;
    evento.preventDefault();
    mano.current = { id: evento.pointerId, x: evento.clientX, origen: caja.scrollLeft };
    caja.setPointerCapture(evento.pointerId);
    caja.dataset.arrastrandoFondo = '';
  }

  function moverMano(evento: PointerEvent<HTMLDivElement>) {
    if (mano.current?.id !== evento.pointerId) return;
    evento.currentTarget.scrollLeft = mano.current.origen + mano.current.x - evento.clientX;
  }

  function terminarMano(evento: PointerEvent<HTMLDivElement>) {
    if (mano.current?.id !== evento.pointerId) return;
    mano.current = null;
    delete evento.currentTarget.dataset.arrastrandoFondo;
  }

  function moverBorde(ahora: number) {
    const caja = panel.current;
    const estado = arrastre.current;
    if (!caja || !estado.velocidad) return;
    const lapso = estado.anterior ? Math.min(ahora - estado.anterior, 50) : 16;
    caja.scrollLeft += estado.velocidad * lapso / 1000;
    estado.anterior = ahora;
    estado.cuadro = requestAnimationFrame(moverBorde);
  }

  function iniciarTarjeta(evento: DragEvent<HTMLDivElement>) {
    if (!(evento.target as Element).closest('.tb-tarjeta')) return;
    arrastre.current.tarjeta = true;
    setArrastrandoTarjeta(true);
    // Arrastrar deja recorrer el panel. Los cambios de estado conservan su flujo de custodia.
    evento.dataTransfer.effectAllowed = 'none';
  }

  function sobrePanel(evento: DragEvent<HTMLDivElement>) {
    if (!arrastre.current.tarjeta) return;
    const { left, right } = evento.currentTarget.getBoundingClientRect();
    const izquierda = evento.clientX - left;
    const derecha = right - evento.clientX;
    const factor = izquierda < BORDE ? (izquierda - BORDE) / BORDE : Math.max(0, 1 - derecha / BORDE);
    if (!factor) {
      pararBorde();
      return;
    }
    const estado = arrastre.current;
    estado.velocidad = factor * MAX_PIXELES_POR_SEGUNDO;
    if (!estado.cuadro) estado.cuadro = requestAnimationFrame(moverBorde);
  }

  function salirPanel(evento: DragEvent<HTMLDivElement>) {
    if (!evento.currentTarget.contains(evento.relatedTarget as Node | null)) pararBorde();
  }

  return {
    panel, extremos, saltar, arrastrandoTarjeta,
    gestos: varias ? {
      onPointerDown: iniciarMano, onPointerMove: moverMano, onLostPointerCapture: terminarMano,
      onDragStart: iniciarTarjeta, onDragOver: sobrePanel, onDragLeave: salirPanel,
    } : {},
  };
}
