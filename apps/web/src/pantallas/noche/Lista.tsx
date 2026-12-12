import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { NocheApi } from './datos';
import type { IdentidadEmpresa } from './empresas';
import { ventanaVisible } from './geometria';
import { conflictosPorTrabajo, contar, horarioDe, Placa, textoVia, type Seleccion } from './piezas';

const ALTO_FILA = 48;
const ALTO_FILA_ESTRECHA = 184;
const UMBRAL_VIRTUAL = 80;
const ALTO_VISIBLE = 560;

interface Props {
  noche: NocheApi;
  identidades: ReadonlyMap<string, IdentidadEmpresa>;
  seleccion: Seleccion;
  estrecho: boolean;
  onSeleccionar: (seleccion: Seleccion) => void;
}

/** Lista equivalente a la unifilar: mismos trabajos y choques, en orden de hora, operable con teclado. */
export function Lista({ noche, identidades, seleccion, estrecho, onSeleccionar }: Props) {
  const [desplazamiento, setDesplazamiento] = useState(0);
  const marco = useRef<HTMLDivElement>(null);
  const altoFila = estrecho ? ALTO_FILA_ESTRECHA : ALTO_FILA;
  useLayoutEffect(() => {
    if (!marco.current) return;
    marco.current.scrollTop = 0;
    setDesplazamiento(0);
  }, [estrecho, noche.fecha]);
  const zonas = new Map(noche.zonas.map((zona) => [zona.codigo, zona]));
  const conflictosDe = conflictosPorTrabajo(noche.conflictos);
  const total = noche.trabajos.length;
  const virtual = total > UMBRAL_VIRTUAL;
  const { desde, hasta } = virtual ? ventanaVisible(total, desplazamiento, ALTO_VISIBLE, altoFila) : { desde: 0, hasta: total };
  const elegidos = new Set(
    seleccion?.tipo === 'conflicto'
      ? noche.conflictos.find((conflicto) => conflicto.codigo === seleccion.codigo)?.trabajos ?? []
      : seleccion?.tipo === 'trabajo' ? [seleccion.id] : [],
  );

  return (
    <section className="noche-lista" aria-labelledby="titulo-lista" id="lista-trabajos">
      <h2 id="titulo-lista" className="noche-subtitulo">Intervenciones de la noche en lista</h2>
      <p className="noche-suave">La misma información que la línea, ordenada por hora de inicio{virtual ? `. Se dibujan solo las filas visibles de ${contar(total, 'intervención', 'intervenciones')}` : ''}.</p>
      <div
        className="noche-tabla-marco"
        ref={marco}
        data-virtual={virtual ? '' : undefined}
        tabIndex={virtual ? 0 : undefined}
        role={virtual ? 'region' : undefined}
        aria-label={virtual ? `Lista de ${contar(total, 'intervención', 'intervenciones')}; desplázate para ver más` : undefined}
        onScroll={virtual ? (evento) => setDesplazamiento(evento.currentTarget.scrollTop) : undefined}
      >
        <table role="table" className="noche-tabla" style={{ '--alto-fila-lista': `${altoFila}px` } as React.CSSProperties} aria-rowcount={total + 1}>
          <thead role="rowgroup">
            <tr role="row" aria-rowindex={1}>
              <th role="columnheader" scope="col">Hora</th>
              <th role="columnheader" scope="col">Intervención</th>
              <th role="columnheader" scope="col">Empresa</th>
              <th role="columnheader" scope="col">Zona y vía</th>
              <th role="columnheader" scope="col">Conflictos</th>
              <th role="columnheader" scope="col"><span className="visualmente-oculto">Acciones</span></th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {virtual && desde > 0 ? <tr aria-hidden="true" style={{ blockSize: desde * altoFila }} /> : null}
            {noche.trabajos.slice(desde, hasta).map((trabajo, posicion) => {
              const identidad = identidades.get(trabajo.empresa);
              const propios = conflictosDe.get(trabajo.id) ?? [];
              return (
                <tr key={trabajo.id} role="row" aria-rowindex={desde + posicion + 2} data-elegido={elegidos.has(trabajo.id) ? '' : undefined}>
                  <td role="cell" className="noche-dato">{horarioDe(trabajo)}</td>
                  <td role="cell" className="noche-dato">{trabajo.orden}{trabajo.confianza === 'baja' ? <span className="noche-suave"> · confianza baja</span> : null}</td>
                  <td role="cell"><Placa identidad={identidad} /> {trabajo.empresa}</td>
                  <td role="cell">{zonas.get(trabajo.zona)?.nombre ?? trabajo.zona} · {textoVia(trabajo.via)}</td>
                  <td role="cell"><span className="noche-lista-campo" aria-hidden="true">Conflictos</span>
                    {propios.length ? propios.map((conflicto) => (
                      <button key={conflicto.clave} type="button" className="noche-enlace" onClick={() => onSeleccionar({ tipo: 'conflicto', codigo: conflicto.codigo })}>
                        {conflicto.codigo}
                      </button>
                    )) : <span className="noche-suave">Ninguno</span>}
                  </td>
                  <td role="cell"><Link className="noche-enlace" to={`/inspeccion/${encodeURIComponent(trabajo.id)}`}>Ver<span className="visualmente-oculto"> la intervención {trabajo.orden}</span></Link></td>
                </tr>
              );
            })}
            {virtual && hasta < total ? <tr aria-hidden="true" style={{ blockSize: (total - hasta) * altoFila }} /> : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
