import type { ReactNode } from 'react';
import { m } from 'motion/react';
import { RESORTE_PILDORA } from '../carcasa/movimiento';
import type { TonoPastilla } from './Pastilla';
import { IconoCerrar } from './iconos';

// Aviso emergente con ilustración (la mascota en el estado que toca). Flota con sombra suave, entra con el
// muelle de la carcasa y, con movimiento reducido, solo se funde (MotionConfig de la carcasa).
// Con `urgente` usa role=alert; lo demás, role=status (cortés).
export function Aviso({ titulo, children, ilustracion, tono = 'neutro', accion, alCerrar, urgente = false, flotante = false }: {
  titulo: ReactNode;
  children?: ReactNode;
  ilustracion?: ReactNode;
  tono?: TonoPastilla;
  accion?: ReactNode;
  alCerrar?: () => void;
  urgente?: boolean;
  flotante?: boolean;
}) {
  return (
    <m.div
      className="ui-aviso"
      data-tono={tono}
      data-flotante={flotante ? '' : undefined}
      role={urgente ? 'alert' : 'status'}
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.98 }}
      transition={RESORTE_PILDORA}
    >
      {ilustracion ? <div className="ui-aviso-ilustracion" aria-hidden="true">{ilustracion}</div> : null}
      <div className="ui-aviso-cuerpo">
        <p className="ui-aviso-titulo">{titulo}</p>
        {children ? <div className="ui-aviso-texto">{children}</div> : null}
        {accion ? <div className="ui-aviso-acciones">{accion}</div> : null}
      </div>
      {alCerrar ? (
        <button type="button" className="ui-aviso-cerrar" aria-label="Cerrar aviso" onClick={alCerrar}>
          <IconoCerrar tamano={16} />
        </button>
      ) : null}
    </m.div>
  );
}
