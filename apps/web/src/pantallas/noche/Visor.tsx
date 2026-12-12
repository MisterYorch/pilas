import { useCallback, useId, type ReactNode } from 'react';
import { Button } from '@ui-sdk/react/button';
import { PASO_ZOOM, ZOOM_MAXIMO, ZOOM_MINIMO, type Punto } from './encuadre';
import { Icono } from './iconos';
import { Miniatura, type DatosMinimapa } from './Miniatura';
import { useEncuadre } from './useEncuadre';

interface Props {
  nombre: string;
  seleccion?: Punto;
  inicio?: Punto;
  controles?: ReactNode;
  minimapa: DatosMinimapa;
  children: ReactNode;
}

export function Visor({ nombre, seleccion, inicio, controles, minimapa, children }: Props) {
  const idAyuda = useId();
  const vista = useEncuadre(seleccion, inicio);
  const { irA, region } = vista;
  const { elegido, onSeleccionar } = minimapa;
  const irAConflicto = useCallback((codigo: string) => {
    if (codigo === elegido && seleccion) irA(seleccion);
    else onSeleccionar(codigo);
    region.current?.focus({ preventScroll: true });
    region.current?.scrollIntoView({ block: 'nearest' });
  }, [elegido, irA, onSeleccionar, region, seleccion]);
  return (
    <div className="unifilar-visor">
      <div
        className="unifilar-desplazable"
        data-ampliado={vista.zoom > ZOOM_MINIMO ? '' : undefined}
        ref={vista.region}
        tabIndex={0}
        role="region"
        aria-label={nombre}
        aria-describedby={idAyuda}
        onKeyDown={(evento) => vista.teclado(evento)}
        {...vista.punteros}
      >
        {children}
      </div>
      <p className="visualmente-oculto" id={idAyuda}>Usa Ctrl o Cmd con la rueda, o las teclas más y menos, para ampliar el tiempo. Arrastra, usa Mayús y rueda o pulsa las flechas para desplazarte. Pulsa cero para volver al inicio.</p>
      <div className="unifilar-herramientas">
        <div className="unifilar-mandos">
          {vista.mostrarAyuda ? (
            <p className="unifilar-ayuda">
              <span className="unifilar-ayuda-raton">Ctrl o Cmd + rueda para acercar · arrastra para mover</span>
              <span className="unifilar-ayuda-tacto">Pellizca para acercar · arrastra para mover</span>
            </p>
          ) : null}
          {controles}
          <div className="unifilar-zoom" role="group" aria-label="Controles de zoom">
            <Button aria-label="Acercar" title="Acercar" disabled={vista.zoom === ZOOM_MAXIMO} focusableWhenDisabled onClick={() => vista.aplicarZoom(PASO_ZOOM)}><Icono nombre="mas" /></Button>
            <Button aria-label="Alejar" title="Alejar" disabled={vista.zoom === ZOOM_MINIMO} focusableWhenDisabled onClick={() => vista.aplicarZoom(1 / PASO_ZOOM)}><Icono nombre="menos" /></Button>
            <Button aria-label="Encajar la noche" title="Encajar la noche" onClick={vista.encajar}><Icono nombre="encajar" /></Button>
            <span className="unifilar-porcentaje noche-dato" aria-hidden="true">{Math.round(vista.zoom * 100)} %</span>
            <span className="visualmente-oculto" role="status" aria-label="Nivel de zoom">{vista.zoomAnunciado} %</span>
          </div>
        </div>
        {vista.zoom > ZOOM_MINIMO && vista.encuadre ? (
          <Miniatura
            datos={minimapa}
            encuadre={vista.encuadre}
            region={vista.minimapa}
            medir={vista.medir}
            desplazar={vista.desplazar}
            alPulsar={(evento) => vista.teclado(evento, true)}
            irAConflicto={irAConflicto}
          />
        ) : null}
      </div>
    </div>
  );
}
