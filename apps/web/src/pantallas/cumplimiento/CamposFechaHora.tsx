import { useId, type ComponentProps } from 'react';
import { DateInput, DateInputSegment } from '@ui-sdk/react/date-input';
import { TimeInput, TimeInputSegment } from '@ui-sdk/react/time-input';
import './campos-fecha-hora.css';

type PropsFecha = Omit<ComponentProps<typeof DateInput>, 'children' | 'locale' | 'granularity' | 'hourCycle'> & { error?: string };
type PropsHora = Omit<ComponentProps<typeof TimeInput>, 'children' | 'locale' | 'granularity' | 'hourCycle'>;

// El atributo directo del segmento no sustituye el anuncio «Empty» de UI SDK.
const segmentoVacio = <input aria-valuetext="vacío" />;

export const errorFechaIncompleta = 'Completa el día, el mes y el año.';

export function enfocarFechaInvalida(campo: HTMLDivElement | null) {
  const vacio = campo?.querySelector<HTMLInputElement>('input[role="spinbutton"][data-empty]');
  (vacio ?? campo?.querySelector<HTMLInputElement>('input[role="spinbutton"]'))?.focus();
}

export function CampoFecha({ className, error, ...props }: PropsFecha) {
  const idError = useId();
  const descripcion = [props['aria-describedby'], error && idError].filter(Boolean).join(' ') || undefined;
  const invalida = error ? true : props['aria-invalid'];
  return (
    <>
      <DateInput {...props} locale="es-EC" className={className ? `campo-fecha-hora ${className}` : 'campo-fecha-hora'}
        aria-describedby={descripcion} aria-invalid={invalida}>
        {({ segments }) => segments.map((segmento) => (
          <DateInputSegment key={segmento.key} segment={segmento}
            render={segmento.editable && segmento.empty ? segmentoVacio : undefined}
            aria-describedby={segmento.editable ? descripcion : undefined}
            aria-invalid={segmento.editable ? invalida : undefined} />
        ))}
      </DateInput>
      {error !== undefined && <p id={idError} className="campo-fecha-error" role="alert">{error}</p>}
    </>
  );
}

export function CampoHora({ className, ...props }: PropsHora) {
  return (
    <TimeInput {...props} locale="es-EC" hourCycle={24}
      className={className ? `campo-fecha-hora ${className}` : 'campo-fecha-hora'}>
      {({ segments }) => segments.map((segmento) => (
        <TimeInputSegment key={segmento.key} segment={segmento}
          render={segmento.editable && segmento.empty ? segmentoVacio : undefined}
          aria-describedby={segmento.editable ? props['aria-describedby'] : undefined}
          aria-invalid={segmento.editable ? props['aria-invalid'] : undefined} />
      ))}
    </TimeInput>
  );
}
