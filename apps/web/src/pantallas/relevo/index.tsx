import { Link, useParams } from 'react-router';
import { useRolSimulado, useSesionSimulada } from '../../carcasa/rol-simulado';
import { IconoInfo, Pastilla } from '../../ui';
import { Emisor } from './emisor';
import { Receptor } from './receptor';
import './relevo.css';

/**
 * Relevo QR (TMP-128): `/relevo` en el teléfono sin red y `/relevo/recibir` en la laptop de la estación.
 * Los dos equipos preparan sus claves con red antes de usar el relevo.
 */
export default function PantallaRelevo() {
  const { modo } = useParams();
  const recibir = modo === 'recibir';
  const rol = useRolSimulado();
  const sesion = useSesionSimulada();
  const contexto = sesion?.actor.id === rol ? sesion : undefined;
  const alcance = JSON.stringify([rol, contexto?.servidorId, contexto?.revisionPermisos, contexto?.actor.empresa]);
  if (modo !== undefined && !recibir) {
    return (
      <section className="pantalla relevo">
        <h1>Pantalla no disponible</h1>
        <p className="relevo-suave">El relevo QR tiene dos pantallas: la del teléfono y la de la laptop.</p>
        <p className="relevo-cambio"><Link to="/relevo">Abrir la del teléfono</Link></p>
        <p className="relevo-cambio"><Link to="/relevo/recibir">Abrir la de la laptop</Link></p>
      </section>
    );
  }
  return (
    <section className="pantalla relevo" data-modo-relevo={recibir ? 'recibir' : 'emitir'}>
      <header className="relevo-encabezado">
        <Pastilla tono="pendiente" icono={<IconoInfo tamano={14} />}>Prototipo con identidad simulada</Pastilla>
        <h1>{recibir ? 'Recibir registros por QR' : 'Pasar registros sin red'}</h1>
        <p className="relevo-suave">
          {recibir
            ? 'La laptop inscrita puede leer el sobre cifrado sin red. Para registrar, debe alcanzar el servidor de la estación.'
            : 'Pasa tus registros cifrados a la laptop inscrita. Las fotos viajan después por Wi-Fi.'}
        </p>
        <p className="relevo-cambio">
          {recibir ? <Link to="/relevo">Soy el teléfono: mostrar mis registros</Link> : <Link to="/relevo/recibir">Soy la laptop: recibir registros</Link>}
        </p>
      </header>
      {recibir ? <Receptor key={alcance} /> : <Emisor key={alcance} />}
    </section>
  );
}
