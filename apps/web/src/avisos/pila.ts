import { useLayoutEffect, useState, type RefObject } from 'react';

function seSolapan(a: DOMRect, b: DOMRect) {
  return a.width > 0 && a.height > 0 && a.bottom > b.top && a.top < b.bottom
    && a.right > b.left && a.left < b.right;
}

const FORMULARIO = 'form, fieldset, [role="form"]';
const FORMULARIO_MOVIL = [
  'form:has(textarea)', 'fieldset:has(textarea)', '[role="form"]:has(textarea)',
  '.inspeccion', '.fm-ficha:has(.inspeccion) .fm-barra',
].join(', ');

export function usarPilaSinTapar(
  pila: RefObject<HTMLElement | null>,
  cabecera?: RefObject<HTMLElement | null>,
  avisoId?: string,
  detalle = false,
) {
  const [protegida, setProtegida] = useState(false);

  useLayoutEffect(() => {
    const superficie = pila.current;
    if (!superficie || !avisoId) return;
    const barra = cabecera?.current;
    const contenido = document.querySelector('main');
    const esMovil = window.matchMedia('(max-width: 720px)');
    let dock: Element | null = null;

    const medir = () => {
      const dockActual = document.querySelector('.navegacion.ui-barra-inferior[data-fija]');
      if (dockActual !== dock) {
        if (dock) cambios.unobserve(dock);
        dock = dockActual;
        if (dock) cambios.observe(dock);
      }
      if (barra) superficie.style.setProperty('--avisos-alto-cabecera', `${barra.getBoundingClientRect().height}px`);
      let caja = superficie.getBoundingClientRect();
      const compactar = (esMovil.matches && window.innerHeight <= 520)
        || (detalle && (window.innerHeight <= 700 || caja.height > window.innerHeight / 3));
      if (compactar && !superficie.hasAttribute('data-compacta')) {
        superficie.setAttribute('data-compacta', '');
        caja = superficie.getBoundingClientRect();
        // Si el enlace desaparece al compactar, el aviso conserva un control enfocado.
        const activo = document.activeElement;
        if (activo && superficie.contains(activo) && !activo.getClientRects().length) {
          superficie.querySelector<HTMLElement>('.aviso-emergente-ver')?.focus({ preventScroll: true });
        }
      }
      const foco = document.activeElement;
      const focoExterno = foco instanceof HTMLElement && foco !== document.body
        && foco !== contenido && !superficie.contains(foco);
      const formulario = focoExterno ? foco.closest(FORMULARIO) : null;
      const focoProtegido = focoExterno && seSolapan(foco.getBoundingClientRect(), caja);
      const formularioEnUso = formulario !== null && seSolapan(formulario.getBoundingClientRect(), caja);
      // En el teléfono también se protegen las superficies de captura antes del primer toque.
      const capturaMovil = esMovil.matches && Array.from(contenido?.querySelectorAll(FORMULARIO_MOVIL) ?? [])
        .some((region) => seSolapan(region.getBoundingClientRect(), caja));
      const cede = focoProtegido || formularioEnUso || capturaMovil;
      if (cede && foco instanceof HTMLElement && superficie.contains(foco)) {
        contenido?.focus({ preventScroll: true });
      }
      setProtegida(cede);
    };

    const alCambiarVentana = () => {
      // Volver a medir la tarjeta completa al cambiar la ventana, sin alternar tamaños en ResizeObserver.
      superficie.removeAttribute('data-compacta');
      medir();
    };

    let cuadro = 0;
    const medirEnCuadro = () => {
      if (cuadro) return;
      cuadro = requestAnimationFrame(() => {
        cuadro = 0;
        medir();
      });
    };
    const cambios = new ResizeObserver(medirEnCuadro);
    if (barra) cambios.observe(barra);
    if (contenido) cambios.observe(contenido);
    cambios.observe(superficie);
    const mutaciones = new MutationObserver(medirEnCuadro);
    const carcasa = contenido?.closest('.carcasa');
    if (carcasa) mutaciones.observe(carcasa, { childList: true });
    if (contenido) mutaciones.observe(contenido, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'style', 'class', 'inert'] });
    mutaciones.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-modo'] });
    window.addEventListener('resize', alCambiarVentana);
    window.addEventListener('scroll', medirEnCuadro, { capture: true, passive: true });
    document.addEventListener('focusin', medir);
    // Durante focusout el navegador aún puede conservar el control anterior como activo.
    document.addEventListener('focusout', medirEnCuadro);
    medir();
    return () => {
      cambios.disconnect();
      mutaciones.disconnect();
      window.removeEventListener('resize', alCambiarVentana);
      window.removeEventListener('scroll', medirEnCuadro, true);
      document.removeEventListener('focusin', medir);
      document.removeEventListener('focusout', medirEnCuadro);
      cancelAnimationFrame(cuadro);
      superficie.removeAttribute('data-compacta');
      superficie.style.removeProperty('--avisos-alto-cabecera');
    };
  }, [pila, cabecera, avisoId, detalle]);

  return protegida;
}
