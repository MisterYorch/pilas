import { WarningIcon } from '@phosphor-icons/react/Warning';
import { zonasCercanas } from './ficha-linea';
import type { TrabajoTablero } from './modelo';

const VIA = { '1': 'Vía 1', '2': 'Vía 2', ambas: 'Ambas vías' } as const;

/**
 * Minilínea de estaciones (firma de Pilas, BRIEF v4): hace el papel del mapa de DePaso. Muestra las zonas con trabajo
 * esta noche en el orden de la línea, con la de este trabajo en pastilla y las de sus conflictos marcadas con texto.
 */
export function MiniLinea({ trabajo, trabajos }: { trabajo: TrabajoTablero; trabajos: readonly TrabajoTablero[] }) {
  const zonas = zonasCercanas(trabajo, trabajos);
  const via = trabajo.via ? VIA[trabajo.via] : 'vía no consta';
  return (
    <section className="tb-ficha-seccion fm-linea" aria-labelledby="fm-linea-titulo">
      <div className="fm-seccion-cabeza">
        <h2 id="fm-linea-titulo">Tramo</h2>
        <p className="fm-linea-zona"><strong>{trabajo.zona}</strong> · {via}</p>
      </div>
      {zonas ? (
        <ol className="fm-linea-zonas" aria-label="Zonas con trabajo esta noche, en el orden de la línea">
          {zonas.map((zona) => (
            <li
              key={zona.zona}
              className="fm-linea-parada"
              data-actual={zona.actual || undefined}
              data-conflicto={zona.conflicto || undefined}
              data-distancia={zona.distancia}
              aria-current={zona.actual ? 'location' : undefined}
            >
              <span className="fm-linea-punto" aria-hidden="true" />
              <span className="fm-linea-nombre" aria-hidden="true">{zona.corto}</span>
              <span className="visualmente-oculto">{zona.zona}{zona.actual ? ', este trabajo' : ''}</span>
              {zona.conflicto ? (
                <span className="fm-linea-marca"><WarningIcon aria-hidden focusable={false} weight="regular" size={14} />Conflicto</span>
              ) : null}
              {!zona.actual && zona.otros ? (
                <span className="fm-linea-otros">{zona.otros} {zona.otros === 1 ? 'trabajo' : 'trabajos'}</span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="tb-suave">La posición de esta zona en la línea no consta en el catálogo: dato pendiente.</p>
      )}
    </section>
  );
}
