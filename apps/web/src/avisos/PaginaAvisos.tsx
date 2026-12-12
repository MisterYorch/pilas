import { ContenidoAvisos } from './ContenidoAvisos';
import { usarBandejaAvisos } from './ProveedorAvisos';

export function ListaAvisos() {
  return <ContenidoAvisos {...usarBandejaAvisos()} />;
}

export default function PaginaAvisos() {
  return (
    <div className="pantalla">
      <h1>Avisos</h1>
      <ListaAvisos />
    </div>
  );
}
