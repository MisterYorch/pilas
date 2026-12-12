import { useId } from 'react';
import { Link } from 'react-router';
import type { Aviso } from '../../../../packages/dominio/src/avisos/contrato.js';
import { Mascota } from '../marca/Mascota';
import { enlaceIntervencion, SeveridadAviso } from './presentacion';
import type { useAvisos } from './useAvisos';

const horaLocal = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

const textoEstado = {
  cargando: 'Consultando avisos…',
  'sin-red': 'Sin conexión. Los avisos se actualizarán al volver la red.',
  error: 'No se pudieron actualizar los avisos. Se reintentará automáticamente.',
  'al-dia': '',
};

export type DatosAvisos = Pick<ReturnType<typeof useAvisos>, 'avisos' | 'estado' | 'leidos' | 'marcarLeidos'>;
type AccionesFila = Pick<DatosAvisos, 'leidos' | 'marcarLeidos'> & { alAbrir?: () => void };

function FilaAviso({ aviso, leidos, marcarLeidos, alAbrir }: AccionesFila & { aviso: Aviso }) {
  const leido = leidos.has(aviso.id);
  const { referencia } = aviso.intervencion;
  return (
    <li className="avisos-fila" data-severidad={aviso.severidad} data-sin-leer={!leido || undefined}>
      <span className="visualmente-oculto">{leido ? 'Aviso leído' : 'Aviso sin leer'}</span>
      <div className="avisos-fila-meta">
        {aviso.severidad !== 'info' && <SeveridadAviso severidad={aviso.severidad} />}
        <time dateTime={aviso.momento}>{horaLocal.format(new Date(aviso.momento))}</time>
      </div>
      <p>{aviso.texto}</p>
      <div className="avisos-fila-acciones">
        <Link className="avisos-enlace" to={enlaceIntervencion(aviso)} onClick={() => {
          marcarLeidos([aviso.id]);
          alAbrir?.();
        }}>
          Abrir intervención {referencia}
        </Link>
        <button className="avisos-boton avisos-lectura" type="button" aria-disabled={leido}
          tabIndex={leido ? -1 : undefined}
          aria-label={leido ? 'Leído' : `Marcar como leído: ${referencia} · ${aviso.texto}`}
          onClick={() => { if (!leido) marcarLeidos([aviso.id]); }}>
          {leido ? 'Leído' : 'Marcar como leído'}
        </button>
      </div>
    </li>
  );
}

export function ContenidoAvisos({
  avisos, estado, leidos, marcarLeidos, alAbrir, tamanoMascota = 72, tituloGrupo: TituloGrupo = 'h2',
}: DatosAvisos & {
  alAbrir?: () => void;
  tamanoMascota?: number;
  tituloGrupo?: 'h2' | 'h3';
}) {
  const sinLeer = avisos.filter(({ id }) => !leidos.has(id));
  const vacio = estado === 'al-dia' && avisos.length === 0;
  const ordenados = [...avisos].sort((a, b) => Date.parse(b.momento) - Date.parse(a.momento));
  const criticos = ordenados.filter(({ severidad }) => severidad === 'critica');
  const advertencias = ordenados.filter(({ severidad }) => severidad === 'advertencia');
  const porTrabajo = new Map<string, Aviso[]>();
  for (const aviso of ordenados) {
    if (aviso.severidad !== 'info') continue;
    const id = aviso.intervencion.id;
    const grupo = porTrabajo.get(id);
    if (grupo) grupo.push(aviso);
    else porTrabajo.set(id, [aviso]);
  }
  const tituloInformacion = useId();
  const filas = (lista: Aviso[]) => lista.map((aviso) => (
    <FilaAviso key={aviso.id} aviso={aviso} leidos={leidos} marcarLeidos={marcarLeidos} alAbrir={alAbrir} />
  ));

  return (
    <>
      <p className="avisos-estado" data-vacio={vacio || undefined} role="status">
        {vacio ? (
          <>
            <Mascota estado="reposo" tamano={tamanoMascota} decorativa />
            <span>Sin avisos. Aquí llegan los cambios de los trabajos de tu rol.</span>
          </>
        ) : textoEstado[estado]}
      </p>
      {avisos.length > 0 && (
        <div role="group" aria-label="Lista de avisos">
          <button type="button" className="avisos-boton avisos-marcar-todos"
            aria-disabled={sinLeer.length === 0}
            onClick={() => { if (sinLeer.length > 0) marcarLeidos(sinLeer.map(({ id }) => id)); }}>
            Marcar todos como leídos
          </button>
          {criticos.length > 0 && (
            <section className="avisos-grupo">
              <TituloGrupo>Necesitan atención <span className="avisos-grupo-cuenta">({criticos.length})</span></TituloGrupo>
              <ul className="avisos-lista" aria-label="Necesitan atención">{filas(criticos)}</ul>
            </section>
          )}
          {advertencias.length > 0 && (
            <section className="avisos-grupo">
              <TituloGrupo>Advertencias</TituloGrupo>
              <ul className="avisos-lista" aria-label="Advertencias">{filas(advertencias)}</ul>
            </section>
          )}
          {porTrabajo.size > 0 && (
            <section className="avisos-grupo" aria-labelledby={tituloInformacion}>
              <TituloGrupo id={tituloInformacion}>Información por trabajo</TituloGrupo>
              {[...porTrabajo].map(([id, cambios]) => {
                const { referencia } = cambios[0]!.intervencion;
                if (cambios.length === 1) {
                  return <ul key={id} className="avisos-lista" aria-label={referencia}>{filas(cambios)}</ul>;
                }
                const pendientes = cambios.filter(({ id }) => !leidos.has(id)).length;
                return (
                  <details className="avisos-trabajo" key={id}>
                    <summary data-sin-leer={pendientes > 0 || undefined}>
                      {referencia} · {cambios.length} cambios
                      {pendientes > 0 && <span className="visualmente-oculto">. {pendientes} sin leer</span>}
                    </summary>
                    <ul className="avisos-lista" aria-label={referencia}>{filas(cambios)}</ul>
                  </details>
                );
              })}
            </section>
          )}
        </div>
      )}
    </>
  );
}
