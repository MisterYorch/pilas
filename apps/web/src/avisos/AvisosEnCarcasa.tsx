import { useState, type ReactNode, type RefObject } from 'react';
import type { SesionV2 } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import { ContextoRolSimulado, ContextoSesionSimulada, type RolSimulado } from '../carcasa/rol-simulado';
import { useFlujoEventos } from '../sincronizacion/flujo';
import { ProveedorAvisos } from './ProveedorAvisos';

export function AvisosEnCarcasa({ rol, cabecera, children }: {
  rol: RolSimulado;
  cabecera: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const [sesion, guardarSesion] = useState<SesionV2>();
  const flujo = useFlujoEventos({ actorId: rol }, guardarSesion);
  return (
    <ContextoRolSimulado value={rol}>
      <ContextoSesionSimulada value={sesion}>
        <ProveedorAvisos cabecera={cabecera} flujo={flujo}>{children}</ProveedorAvisos>
      </ContextoSesionSimulada>
    </ContextoRolSimulado>
  );
}
