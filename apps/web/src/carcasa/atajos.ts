import { useEffect, useRef, type RefObject } from 'react';

// Evento con el que la carcasa abre la guía cuando su disparador no está en pantalla (cabecera móvil, TMP-72).
export const EVENTO_ABRIR_GUIA = 'pilas:abrir-guia';

// `abrir` se usa cuando el disparador está montado pero oculto (display: none): ui-sdk no abre su diálogo con un
// clic sobre un disparador sin caja, así que el atajo abre el diálogo controlado directamente.
export function usarAtajoDialogo(tecla: 'K' | 'J', disparador: RefObject<HTMLButtonElement | null>, abrir?: () => void) {
  const abrirOculto = useRef(abrir);
  abrirOculto.current = abrir;
  useEffect(() => {
    function pulsar(evento: KeyboardEvent) {
      if (evento.ctrlKey === evento.metaKey || evento.altKey || evento.shiftKey || evento.repeat ||
        evento.isComposing || evento.defaultPrevented || evento.key.toUpperCase() !== tecla) return;
      if (evento.composedPath().some((elemento) => elemento instanceof HTMLElement && (
        elemento.isContentEditable || elemento.matches('input, textarea, select, [role="textbox"], [role="combobox"]')
      ))) return;
      if (document.querySelector('dialog[open], [aria-modal="true"][data-open]')) return;
      const boton = disparador.current;
      if (!boton || boton.disabled) return;
      evento.preventDefault();
      if (!boton.getClientRects().length && abrirOculto.current) abrirOculto.current();
      else boton.click();
    }

    window.addEventListener('keydown', pulsar);
    return () => window.removeEventListener('keydown', pulsar);
  }, [tecla, disparador]);

  return `Control+${tecla} Meta+${tecla}`;
}
