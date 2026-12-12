import { EVENTO_ABRIR_GUIA } from '../carcasa/atajos.js';

export type AperturaGuia = { origen: HTMLElement | null; pregunta: string };

export function abrirGuia(detalle: AperturaGuia) {
  window.dispatchEvent(new CustomEvent<AperturaGuia>(EVENTO_ABRIR_GUIA, { detail: detalle }));
}
