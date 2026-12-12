import { useEffect, useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { esFecha } from '@compufest/dominio';
import { SesionV2Schema } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import type { RolSimulado } from '../../carcasa/rol-simulado';
import { leerNoche, type Lectura, type NocheApi } from '../noche/datos';
import { exigirRespuesta } from './cliente';

async function leerLista(rol: RolSimulado, fecha: string | undefined, signal: AbortSignal): Promise<Lectura> {
  const consulta = new URLSearchParams({ confianza: 'baja', ...(fecha ? { fecha } : {}) });
  const empresa = rol === 'mantenedor' ? fetch('/api/v2/sesion', {
    headers: { 'X-Actor-Id': rol }, cache: 'no-store', signal,
  }).then(exigirRespuesta).then((respuesta) => respuesta.json()).then((sesion: unknown) => {
    const { actor } = SesionV2Schema.parse(sesion);
    if (!actor.empresa) throw new Error('La sesión no identifica la empresa del mantenedor.');
    return actor.empresa;
  }) : undefined;
  const [lectura, alcance] = await Promise.all([leerNoche(consulta.toString(), rol, signal), empresa]);
  if (lectura.estado !== 'lista') return lectura;
  if (fecha && lectura.noche.fecha !== fecha) {
    return { estado: 'error', mensaje: 'Esta noche no está guardada. Recupera la conexión y vuelve a cargar.', recuperable: true };
  }
  if (!alcance) return lectura;
  const trabajos = lectura.noche.trabajos.filter(({ empresa }) => empresa.trim().normalize('NFC').toLowerCase() === alcance);
  return { ...lectura, noche: { ...lectura.noche, trabajos } };
}

export function ListaEntrega({ rol }: { rol: RolSimulado }) {
  const nocheId = useId();
  const [parametros, cambiarParametros] = useSearchParams();
  const nocheSolicitada = parametros.get('noche');
  const fecha = esFecha(nocheSolicitada) ? nocheSolicitada : undefined;
  const [intento, reintentar] = useState(0);
  const [carga, setCarga] = useState<{ fecha?: string; intento: number; lectura: Lectura; ultima?: NocheApi }>();
  const lectura = carga?.fecha === fecha && carga?.intento === intento ? carga.lectura : undefined;
  const noche = lectura?.estado === 'lista' ? lectura.noche : undefined;
  const ultima = carga?.ultima;

  useEffect(() => {
    const control = new AbortController();
    void leerLista(rol, fecha, control.signal).catch((): Lectura => ({
      estado: 'error', mensaje: 'No se pudo cargar la lista de Entrega. Revisa la conexión y vuelve a cargar.', recuperable: true,
    })).then((lectura) => {
      if (!control.signal.aborted) setCarga((anterior) => ({
        fecha, intento, lectura, ultima: lectura.estado === 'lista' ? lectura.noche : anterior?.ultima,
      }));
    });
    return () => control.abort();
  }, [rol, fecha, intento]);

  const fechas = ultima ? [...new Set([...ultima.noches, fecha ?? ultima.fecha])].sort() : [];

  return (
    <section className="pantalla entrega">
      <h1>Entrega de vía</h1>
      {ultima && fechas.length > 0 && (
        <div className="entrega-campo">
          <label htmlFor={nocheId}>Noche</label>
          <select id={nocheId} className="entrega-boton" value={fecha ?? ultima.fecha} onChange={(evento) => {
            cambiarParametros({ noche: evento.target.value }, { replace: true });
          }}>
            {fechas.map((opcion) => <option key={opcion} value={opcion}>{opcion}</option>)}
          </select>
        </div>
      )}
      <p className="entrega-estado" role="status">
        {!lectura ? 'Cargando los trabajos de la noche…'
          : lectura.estado === 'lista' && lectura.origen === 'dispositivo' ? 'Mostrando la planificación guardada en este dispositivo.' : ''}
      </p>
      <p className="entrega-estado" role="alert">{lectura?.estado === 'error' ? lectura.mensaje : ''}</p>
      {lectura?.estado === 'error' && <div>
        <button className="entrega-boton" type="button" onClick={() => reintentar((valor) => valor + 1)}>Volver a cargar</button>
      </div>}
      <p className="entrega-estado" role="status">{noche?.trabajos.length === 0 ? 'Esta noche no tiene trabajos en tu alcance.' : ''}</p>
      {noche && noche.trabajos.length > 0 && (
        <ul className="hoja-lista" aria-label="Intervenciones de la noche">
          {noche.trabajos.map(({ id, orden, descripcion, empresa }) => (
            <li key={id}>
              <Link className="hoja-enlace" to={`/entrega/${encodeURIComponent(id)}`}>
                {orden} · {descripcion || empresa}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
