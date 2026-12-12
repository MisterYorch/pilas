import type { ReactNode } from 'react';
import type { MoonIcon } from '@phosphor-icons/react/Moon';
import { ArrowUDownLeftIcon } from '@phosphor-icons/react/ArrowUDownLeft';
import { BuildingsIcon } from '@phosphor-icons/react/Buildings';
import { ChartBarIcon } from '@phosphor-icons/react/ChartBar';
import { CircleHalfIcon } from '@phosphor-icons/react/CircleHalf';
import { ClockIcon } from '@phosphor-icons/react/Clock';
import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/ClockCounterClockwise';
import { FileTextIcon } from '@phosphor-icons/react/FileText';
import { GearSixIcon } from '@phosphor-icons/react/GearSix';
import { HashIcon } from '@phosphor-icons/react/Hash';
import { MapPinIcon } from '@phosphor-icons/react/MapPin';
import { TagIcon } from '@phosphor-icons/react/Tag';
import { TimerIcon } from '@phosphor-icons/react/Timer';
import type { TrabajoTablero } from './modelo';
import { dia, EstadoChip, Etiqueta, haceCuanto, hora, Hora, Prioridad, Responsable } from './piezas';

/**
 * Panel de propiedades de la ficha al estilo Dex (OF-FICHA, TMP-121; FLUJOS-DEX §1 «Página» y §2 «Edición en línea»):
 * icono por propiedad, rótulo y valor sin partir palabras ni nombres, y orden por importancia para la operación de la
 * noche (estado y riesgo antes que empresa, ventana y zona). Las piezas de un valor («23:00–23:28», «mié, 9 dic») no se
 * parten: si no caben juntas, saltan enteras. Solo lectura: el contrato no publica una operación autorizada para editar
 * estas propiedades desde la ficha, y el estado avanza con las acciones de la inspección y de la entrega (por rol).
 */
export const CLAVES_PROPIEDADES = [
  'estado', 'prioridad', 'empresa', 'ventana', 'devolver', 'estimado', 'zona', 'sistema', 'etiquetas', 'fuente', 'referencia', 'actualizado',
] as const;
type ClavePropiedad = typeof CLAVES_PROPIEDADES[number];

const ICONO: Record<ClavePropiedad, typeof MoonIcon> = {
  estado: CircleHalfIcon,
  prioridad: ChartBarIcon,
  empresa: BuildingsIcon,
  ventana: ClockIcon,
  devolver: ArrowUDownLeftIcon,
  estimado: TimerIcon,
  zona: MapPinIcon,
  sistema: GearSixIcon,
  etiquetas: TagIcon,
  fuente: FileTextIcon,
  referencia: HashIcon,
  actualizado: ClockCounterClockwiseIcon,
};

const ROTULO: Record<ClavePropiedad, string> = {
  estado: 'Estado',
  prioridad: 'Prioridad y riesgo',
  empresa: 'Empresa y cuadrilla',
  ventana: 'Ventana',
  devolver: 'Devolver la vía',
  estimado: 'Estimado',
  zona: 'Zona y vía',
  sistema: 'Sistema',
  etiquetas: 'Etiquetas',
  fuente: 'Fuente del plan',
  referencia: 'IOT u orden',
  actualizado: 'Actualizado',
};

const pendiente = (texto = 'dato pendiente') => <span className="tb-suave">{texto}</span>;

/** Piezas de un valor que no se parten; entre ellas, un punto medio que puede saltar de línea. */
function Piezas({ children }: { children: ReactNode[] }) {
  const piezas = children.filter((pieza) => pieza !== null && pieza !== undefined && pieza !== false);
  return (
    <>
      {piezas.map((pieza, indice) => (
        <span key={indice} className="fm-prop-pieza">
          {indice > 0 ? <span className="tb-suave" aria-hidden="true">· </span> : null}
          {pieza}
        </span>
      ))}
    </>
  );
}

function valor(clave: ClavePropiedad, trabajo: TrabajoTablero): ReactNode {
  switch (clave) {
    case 'estado': return <EstadoChip estado={trabajo.estado} />;
    case 'prioridad': return (
      <Piezas>{[
        <Prioridad key="p" prioridad={trabajo.prioridad} />,
        trabajo.puntajeRiesgo === null
          ? <span key="r" className="tb-suave">riesgo sin datos</span>
          : <span key="r">riesgo <span className="tb-dato">{trabajo.puntajeRiesgo}</span></span>,
      ]}</Piezas>
    );
    case 'empresa': return <Responsable empresa={trabajo.empresa} cuadrilla={trabajo.cuadrilla} />;
    case 'ventana': return <Piezas>{[<Hora key="h" trabajo={trabajo} />, <span key="d" className="tb-dato">{dia(`${trabajo.fecha}T17:00:00Z`)}</span>]}</Piezas>;
    case 'devolver': return trabajo.venceA ? <span className="tb-dato">{hora(trabajo.venceA)}</span> : pendiente('no consta');
    case 'estimado': return trabajo.estimadoMin === null ? pendiente('no consta') : <span className="tb-dato">{trabajo.estimadoMin} min</span>;
    case 'zona': return (
      <Piezas>{[
        trabajo.zona,
        trabajo.via === null ? pendiente('vía: dato pendiente') : trabajo.via === 'ambas' ? 'Ambas vías' : `Vía ${trabajo.via}`,
      ]}</Piezas>
    );
    case 'sistema': return trabajo.sistema ?? pendiente();
    case 'etiquetas': return trabajo.etiquetas.length
      ? <span className="tb-etiquetas">{trabajo.etiquetas.map((etiqueta) => <Etiqueta key={etiqueta} etiqueta={etiqueta} />)}</span>
      : pendiente('ninguna');
    case 'fuente': return trabajo.fuente
      ? <Piezas>{[trabajo.fuente.plan, trabajo.fuente.pagina ? `p. ${trabajo.fuente.pagina}` : null]}</Piezas>
      : pendiente();
    case 'referencia': return <span className="tb-ref">{trabajo.referencia}</span>;
    case 'actualizado': return <time dateTime={trabajo.actualizadoEn}>{haceCuanto(trabajo.actualizadoEn)}</time>;
  }
}

export function PanelPropiedades({ trabajo }: { trabajo: TrabajoTablero }) {
  return (
    <aside className="tb-propiedades fm-propiedades" aria-labelledby="tb-propiedades">
      <h2 id="tb-propiedades" tabIndex={-1}>Propiedades</h2>
      <dl>
        {CLAVES_PROPIEDADES.map((clave) => {
          const IconoPropiedad = ICONO[clave];
          return (
            <div key={clave} data-propiedad={clave}>
              <dt>
                <IconoPropiedad aria-hidden focusable={false} weight="regular" size={16} className="tb-ph fm-prop-icono" />
                <span>{ROTULO[clave]}</span>
              </dt>
              <dd>{valor(clave, trabajo)}</dd>
            </div>
          );
        })}
      </dl>
    </aside>
  );
}
