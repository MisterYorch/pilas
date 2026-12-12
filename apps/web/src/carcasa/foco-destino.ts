import { useCallback, useEffect, useRef, type RefObject } from 'react';

// WCAG 2.4.3 (dictamen V4-SISTEMA P1-5). Al cambiar de pantalla el foco pasa a <main> y la vista saliente queda
// inerte mientras se va (movimiento.tsx). Un Tab hacia delante pulsado en esa espera no puede caer en la vista
// que se va ni saltar a los créditos del pie: se retiene y, en cuanto el destino tiene su primer control, el foco
// va ahí. Si el destino no ofrece ninguno en 2 s, el foco se queda en <main> y el siguiente Tab sigue el orden normal.

const ENFOCABLES = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])', 'select:not([disabled])',
  'textarea:not([disabled])', 'summary', '[tabindex]:not([tabindex="-1"])', '[contenteditable="true"]',
].join(', ');

const ESPERA_MAXIMA_MS = 2000;
// Tope desde que empieza la navegación: si el destino no llega a montarse (ida y vuelta rápida, en la que motion
// reutiliza la vista sin volver a montarla), la retención caduca sola y Tab vuelve a su orden normal.
const CADUCIDAD_MS = 3000;

function visible(elemento: HTMLElement) {
  if (typeof elemento.checkVisibility === 'function') return elemento.checkVisibility({ visibilityProperty: true });
  return elemento.getClientRects().length > 0;
}

// Primer control que alcanzaría Tab dentro de `raiz`: sin inertes ni ocultos y, en un grupo de radios, el marcado.
export function primerEnfocable(raiz: HTMLElement): HTMLElement | null {
  for (const elemento of raiz.querySelectorAll<HTMLElement>(ENFOCABLES)) {
    if (elemento.tabIndex < 0 || elemento.closest('[inert]') || !visible(elemento)) continue;
    if (elemento instanceof HTMLInputElement && elemento.type === 'radio' && !elemento.checked && elemento.name) {
      const grupo = raiz.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${CSS.escape(elemento.name)}"]`);
      if ([...grupo].some((radio) => radio.checked)) continue;
    }
    return elemento;
  }
  return null;
}

type Espera = { tab: boolean; caduca: number };

export function usarTabHaciaDestino(contenido: RefObject<HTMLElement | null>) {
  const espera = useRef<Espera | null>(null);

  useEffect(() => {
    const alTeclear = (evento: KeyboardEvent) => {
      const actual = espera.current;
      if (actual && performance.now() > actual.caduca) espera.current = null;
      if (!espera.current || !actual || evento.key !== 'Tab' || evento.shiftKey || evento.altKey || evento.ctrlKey || evento.metaKey) return;
      const activo = document.activeElement;
      if (activo !== contenido.current && activo !== document.body) return;
      evento.preventDefault();
      actual.tab = true;
    };
    // Un clic o un toque durante la espera es una decisión de la persona: ya no se le mueve el foco.
    const alPulsar = () => { espera.current = null; };
    document.addEventListener('keydown', alTeclear, true);
    document.addEventListener('pointerdown', alPulsar, true);
    return () => {
      document.removeEventListener('keydown', alTeclear, true);
      document.removeEventListener('pointerdown', alPulsar, true);
    };
  }, [contenido]);

  // La carcasa la llama al cambiar de ruta, justo antes de enfocar <main>, y también en el clic de un destino de
  // la hoja «Más» (dictamen REV2-V4 P1-1): la hoja devuelve el foco a <main> al cerrarse, antes de que la ruta nueva
  // se confirme y de que la vista anterior quede inerte. Si ya había una espera vigente, el Tab que retuvo se
  // conserva: la segunda llamada, la del cambio de ruta, solo renueva el plazo.
  const empezarEspera = useCallback(() => {
    const ahora = performance.now();
    const previa = espera.current;
    const tab = previa !== null && ahora <= previa.caduca && previa.tab;
    espera.current = { tab, caduca: ahora + CADUCIDAD_MS };
  }, []);

  // Pantalla la llama al montar la vista de destino, que en modo «wait» llega cuando la saliente ya se fue.
  const alMontarVista = useCallback((vista: HTMLElement) => {
    const actual = espera.current;
    if (!actual) return;
    const limite = performance.now() + ESPERA_MAXIMA_MS;
    const buscar = () => {
      if (espera.current !== actual) return; // otra navegación tomó el relevo
      const primero = vista.isConnected ? primerEnfocable(vista) : null;
      if (!primero && vista.isConnected && performance.now() < limite) {
        requestAnimationFrame(buscar);
        return;
      }
      espera.current = null;
      const activo = document.activeElement;
      if (primero && actual.tab && (activo === contenido.current || activo === document.body)) primero.focus();
    };
    buscar();
  }, [contenido]);

  return { empezarEspera, alMontarVista };
}
