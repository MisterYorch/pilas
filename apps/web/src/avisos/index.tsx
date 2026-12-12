import { PanelAvisos } from './CampanaAvisos';
import PaginaAvisos from './PaginaAvisos';
import { ProveedorAvisos, type OpcionesAvisos } from './ProveedorAvisos';

export { AvisoEmergente } from './AvisoEmergente';
export { CampanaAvisos, PanelAvisos } from './CampanaAvisos';
export { ProveedorAvisos } from './ProveedorAvisos';
export { useAvisos } from './useAvisos';
export { ListaAvisos, default as PaginaAvisos } from './PaginaAvisos';

export function CentroAvisos({ vista = 'panel', mostrarEtiqueta, ...opciones }: OpcionesAvisos & {
  vista?: 'panel' | 'pagina';
  mostrarEtiqueta?: boolean;
}) {
  return (
    <ProveedorAvisos {...opciones} bandejaVisible={vista === 'pagina'}>
      {vista === 'panel' ? <PanelAvisos mostrarEtiqueta={mostrarEtiqueta} /> : <PaginaAvisos />}
    </ProveedorAvisos>
  );
}
