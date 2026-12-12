import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { SesionV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import { claveDeSesionIA, usarLecturaIA, usarSesionIA } from './datos';
import './sugerencia-tablero.css';

const Sugerencias = createContext<ReadonlySet<string> | undefined>(undefined);

function CargarSugerencias({ sesion, children }: { sesion: SesionV2; children: ReactNode }) {
  const { datos, fallo } = usarLecturaIA<{ trabajos: string[] }>(sesion, '/trabajos-con-sugerencias');
  const trabajos = useMemo(() => new Set(datos?.trabajos), [datos?.trabajos]);
  return <Sugerencias value={fallo ? undefined : trabajos}>{children}</Sugerencias>;
}

export function ConSugerenciasIA({ children }: { children: ReactNode }) {
  const sesion = usarSesionIA();
  return sesion?.cuenta ? <CargarSugerencias key={claveDeSesionIA(sesion)} sesion={sesion}>{children}</CargarSugerencias> : children;
}

export function SugerenciaTablero({ trabajoId }: { trabajoId: string }) {
  return useContext(Sugerencias)?.has(trabajoId)
    ? <span className="ia-distintivo-tablero">Sugerencia de IA · pendiente de revisión</span>
    : null;
}
