import { Asistente } from '../asistente';
import { alternarPausaAnimaciones, usarPausaAnimaciones } from '../marca/pausa-animaciones';
import { PaletaBusqueda } from '../pantallas/busqueda/PaletaBusqueda';
import { Boton } from '../ui/Boton';
import type { RolSimulado } from './rol-simulado';

export function HerramientasCarcasa({ rol, buscarEnTablero }: { rol: RolSimulado; buscarEnTablero: boolean }) {
  return (
    <div className="barra-herramientas">
      <PaletaBusqueda actor={rol} ocultarDisparador={buscarEnTablero} icono={
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
          strokeLinecap="round" aria-hidden="true" focusable="false">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m15.4 15.4 4.6 4.6" />
        </svg>
      } />
      <Asistente />
    </div>
  );
}

export function usarRotuloPausaAnimaciones() {
  return usarPausaAnimaciones() ? 'Reanudar animaciones' : 'Pausar animaciones';
}

export function PausaAnimaciones() {
  const rotulo = usarRotuloPausaAnimaciones();
  return <Boton className="pausa-animaciones" onClick={alternarPausaAnimaciones}>{rotulo}</Boton>;
}

export function AtajosCarcasa() {
  return (
    <ul className="hoja-lista etiqueta atajos-carcasa" aria-label="Atajos de teclado">
      <li>Buscar con <kbd>Ctrl+K</kbd> o <kbd>Cmd+K</kbd></li>
      <li>Abrir guía con <kbd>Ctrl+J</kbd> o <kbd>Cmd+J</kbd></li>
    </ul>
  );
}

