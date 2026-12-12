import { createContext, useContext } from 'react';
import { Button } from '@ui-sdk/react/button';
import { CameraIcon } from '@phosphor-icons/react/Camera';
import type { RolSimulado } from '../../carcasa/rol-simulado';
import { idBotonEvidencia, idFormularioEvidencia } from '../entrega/subir-evidencia';
import { irASeccion } from './ficha-barra';
import { pideEvidencia } from './ficha-evidencia';

/**
 * Hallazgo con evidencia pendiente que la entrega de esta ficha deja subir al rol actual (null: ninguno). Lo publica
 * `Entrega` y lo lee el atajo de los comentarios (OF-FICHA r2, P2-2).
 */
export const ContextoDestinoEvidencia = createContext<string | null>(null);

/**
 * Atajo «Subir evidencia» en un comentario que la pide (OF-FICHA, TMP-121). Abre el formulario del hallazgo de destino
 * dentro de la ficha, con el foco en la foto; si ya está abierto, lleva el foco a la foto.
 */
export function irAEvidencia(hallazgoId: string) {
  const boton = document.getElementById(idBotonEvidencia(hallazgoId));
  if (!(boton instanceof HTMLButtonElement)) {
    irASeccion('entrega');
    return;
  }
  if (boton.getAttribute('aria-expanded') === 'true') {
    const campo = document.getElementById(idFormularioEvidencia(hallazgoId))?.querySelector<HTMLInputElement>('input[type="file"]');
    if (campo) irASeccion(campo);
    return;
  }
  // El propio botón abre su formulario y lleva el foco a la foto.
  boton.click();
}

/**
 * Solo ante un pedido (no ante una negación ni una mención), solo a quien puede subir la corrección con su foto
 * (mantenedor y supervisor, guardas del registro v2) y solo si hay un hallazgo con evidencia pendiente.
 */
export function AtajoEvidencia({ texto, rol }: { texto: string | null; rol: RolSimulado }) {
  const destino = useContext(ContextoDestinoEvidencia);
  if (rol === 'operador' || !destino || !pideEvidencia(texto)) return null;
  return (
    <Button className="tb-boton fm-atajo-evidencia" onClick={() => irAEvidencia(destino)}>
      <CameraIcon aria-hidden focusable={false} size={16} className="tb-ph" />
      Subir evidencia
    </Button>
  );
}
