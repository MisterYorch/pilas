import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router';
import { m } from 'motion/react';
// La capa de movimiento compartida vive en carcasa/movimiento (MOVIMIENTO.md §Uso en los cortes); no es la carcasa.
import { PildoraActiva, RESORTE_PILDORA } from '../carcasa/movimiento';
import { IconoFlechaDerecha, IconoVisto } from './iconos';

// Barra inferior flotante en pastilla (móvil): el destino activo va en pastilla pastel que se desliza.
// La carcasa usa estas mismas clases sobre su <nav>; este componente sirve a la galería y a vistas propias.
export function BarraInferior({ etiqueta, fija = true, children }: { etiqueta: string; fija?: boolean; children: ReactNode }) {
  return (
    <nav className="ui-barra-inferior" data-fija={fija ? '' : undefined} aria-label={etiqueta}>
      <ul className="ui-barra-inferior-lista">{children}</ul>
    </nav>
  );
}

export function ElementoBarraInferior({ texto, icono, activo = false, insignia, grupo = 'pildora-barra-inferior', ...accion }: {
  texto: string;
  icono?: ReactNode;
  activo?: boolean;
  insignia?: number;
  grupo?: string;
} & ({ to: string; onClick?: never } | { to?: never; onClick: () => void })) {
  const contenido = (
    <>
      {activo ? <PildoraActiva grupo={grupo} className="ui-barra-inferior-pildora" /> : null}
      {icono ? <span className="ui-barra-inferior-icono" aria-hidden="true">{icono}</span> : null}
      <span className="ui-barra-inferior-texto">{texto}</span>
      {insignia ? (
        <>
          <span className="ui-insignia ui-barra-inferior-insignia" aria-hidden="true">{insignia}</span>
          <span className="visualmente-oculto">, {insignia} sin ver</span>
        </>
      ) : null}
    </>
  );
  return (
    <li>
      {accion.to !== undefined ? (
        <Link className="ui-barra-inferior-enlace" to={accion.to} aria-current={activo ? 'page' : undefined}>{contenido}</Link>
      ) : (
        <button type="button" className="ui-barra-inferior-enlace" aria-pressed={activo} onClick={accion.onClick}>{contenido}</button>
      )}
    </li>
  );
}

// Barra flotante «En curso · Ver» que se apoya sobre la barra inferior, como «En camino · Ver» de la referencia.
export function BarraEnCurso({ estado = 'En curso', meta, titulo, icono, accion, fija = true }: {
  estado?: string;
  meta?: ReactNode;
  titulo: ReactNode;
  icono?: ReactNode;
  accion: { texto: string; to: string } | { texto: string; onClick: () => void };
  fija?: boolean;
}) {
  const ver = (
    <>
      <span>{accion.texto}</span>
      <IconoFlechaDerecha tamano={16} />
    </>
  );
  return (
    <m.aside
      className="ui-barra-en-curso"
      data-fija={fija ? '' : undefined}
      aria-label={estado}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={RESORTE_PILDORA}
    >
      {icono ? <span className="ui-barra-en-curso-icono" aria-hidden="true">{icono}</span> : null}
      <span className="ui-barra-en-curso-texto">
        <span className="ui-barra-en-curso-estado">
          <span className="ui-punto-vivo" aria-hidden="true" />
          {estado}
          {meta ? <span className="ui-barra-en-curso-meta"> · {meta}</span> : null}
        </span>
        <span className="ui-barra-en-curso-titulo">{titulo}</span>
      </span>
      {'to' in accion ? (
        <Link className="ui-barra-en-curso-ver" to={accion.to}>{ver}</Link>
      ) : (
        <button type="button" className="ui-barra-en-curso-ver" onClick={accion.onClick}>{ver}</button>
      )}
    </m.aside>
  );
}

// Barra de progreso de estados con la mascota encima del avance (prop marcador).
// La lista ordenada da el sentido a los lectores; la pista y el marcador son decorativos.
export function BarraProgreso({ pasos, actual, marcador, etiqueta }: {
  pasos: readonly string[];
  /** Índice del paso en curso (0 = primero). Los anteriores se marcan hechos. */
  actual: number;
  marcador?: ReactNode;
  etiqueta: string;
}) {
  const ultimo = Math.max(1, pasos.length - 1);
  const indice = Math.min(Math.max(actual, 0), pasos.length - 1);
  const avance = indice / ultimo;
  return (
    // Avance y marcador por CSS con --mov-progreso: con movimiento reducido saltan sin deslizarse.
    <div className="ui-progreso" style={{ '--avance': avance, '--pasos': pasos.length } as CSSProperties}>
      <div className="ui-progreso-pista" aria-hidden="true">
        <span className="ui-progreso-relleno" />
        {marcador ? <span className="ui-progreso-marcador">{marcador}</span> : null}
      </div>
      <ol className="ui-progreso-pasos" aria-label={etiqueta}>
        {pasos.map((paso, i) => (
          <li key={paso} data-estado={i < indice ? 'hecho' : i === indice ? 'actual' : 'pendiente'} aria-current={i === indice ? 'step' : undefined}>
            {i < indice ? <IconoVisto tamano={14} /> : null}
            <span>{paso}</span>
            {i < indice ? <span className="visualmente-oculto"> (hecho)</span> : null}
          </li>
        ))}
      </ol>
      <p className="ui-progreso-resumen" aria-hidden="true">
        <span className="dato">{indice + 1}</span> de <span className="dato">{pasos.length}</span> · {pasos[indice]}
      </p>
    </div>
  );
}
