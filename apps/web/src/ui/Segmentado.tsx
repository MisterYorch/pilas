import { useId, type ReactNode } from 'react';
import { Radio, RadioGroup } from '@ui-sdk/react/radio';
import { PildoraActiva } from '../carcasa/movimiento';

export type OpcionSegmentado<V extends string> = { valor: V; texto: ReactNode; icono?: ReactNode; detalle?: ReactNode };

// Pestañas segmentadas en pastilla: un carril hundido y la elegida en pastilla blanca (o pastel en «activo»)
// que se desliza con el muelle de la carcasa. Es un grupo de radios: una parada de tabulador y flechas.
export function Segmentado<V extends string>({
  etiqueta, etiquetaVisible = false, opciones, valor, alCambiar, tono = 'blanco', tamano = 'md', grupo, className,
}: {
  etiqueta: string;
  etiquetaVisible?: boolean;
  opciones: readonly OpcionSegmentado<V>[];
  valor: V;
  alCambiar: (valor: V) => void;
  /** «blanco» como las pestañas de la referencia; «activo» con la pastilla verde pastel. */
  tono?: 'blanco' | 'activo';
  tamano?: 'sm' | 'md';
  /** Nombre del layoutId de la pastilla; único por grupo visible. */
  grupo?: string;
  className?: string;
}) {
  const id = useId();
  const pildora = grupo ?? `segmentado-${id}`;
  return (
    <div className={['ui-segmentado-campo', className].filter(Boolean).join(' ')}>
      <span id={`${id}-rotulo`} className={etiquetaVisible ? 'ui-segmentado-rotulo' : 'visualmente-oculto'}>{etiqueta}</span>
      <RadioGroup
        className="segmentado ui-segmentado"
        data-tono={tono}
        data-tamano={tamano}
        aria-labelledby={`${id}-rotulo`}
        value={valor}
        onValueChange={(nuevo) => {
          const elegida = opciones.find((opcion) => opcion.valor === nuevo);
          if (elegida) alCambiar(elegida.valor);
        }}
      >
        {opciones.map((opcion) => (
          <Radio className="segmento ui-segmento" value={opcion.valor} key={opcion.valor}>
            {valor === opcion.valor ? <PildoraActiva grupo={pildora} className="pildora-segmento" /> : null}
            {opcion.icono ? <span className="segmento-texto ui-segmento-icono">{opcion.icono}</span> : null}
            <span className="segmento-texto">{opcion.texto}</span>
            {opcion.detalle !== undefined ? <span className="segmento-texto ui-segmento-detalle">{opcion.detalle}</span> : null}
          </Radio>
        ))}
      </RadioGroup>
    </div>
  );
}
