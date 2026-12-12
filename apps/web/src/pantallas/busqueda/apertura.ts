export const EVENTO_ABRIR_PALETA = 'pilas:abrir-paleta';

export function abrirPaletaBusqueda(origen: HTMLButtonElement) {
  window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_PALETA, { detail: origen }));
}
