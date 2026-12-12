import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Aviso } from '../../../../packages/dominio/src/avisos/contrato.js';
import { enlaceIntervencion, SeveridadAviso } from './presentacion';

export function AvisoEmergente({ aviso, ilustracion, pausado, onCerrar, onAbrir }: {
  aviso: Aviso;
  ilustracion?: ReactNode;
  pausado: boolean;
  onCerrar: () => void;
  onAbrir: () => void;
}) {
  const [punteroDentro, setPunteroDentro] = useState(false);
  const [focoDentro, setFocoDentro] = useState(false);
  const restante = useRef(aviso.severidad === 'critica' ? 8000 : 5000);
  const cerrarPorTiempo = useEffectEvent(onCerrar);

  useLayoutEffect(() => {
    if (pausado || punteroDentro || focoDentro) return;
    let reloj: number | undefined;
    let inicio = 0;

    function pausar() {
      if (reloj === undefined) return;
      window.clearTimeout(reloj);
      reloj = undefined;
      restante.current = Math.max(0, restante.current - (performance.now() - inicio));
    }

    function actualizar() {
      if (document.hidden) {
        pausar();
      } else if (reloj === undefined) {
        inicio = performance.now();
        reloj = window.setTimeout(() => {
          if (!document.hidden) cerrarPorTiempo();
          pausar();
        }, restante.current);
      }
    }

    actualizar();
    document.addEventListener('visibilitychange', actualizar);
    return () => {
      pausar();
      document.removeEventListener('visibilitychange', actualizar);
    };
  }, [focoDentro, pausado, punteroDentro]);

  return (
    <article
      className="aviso-emergente"
      data-aviso-id={aviso.id}
      data-severidad={aviso.severidad}
      onPointerEnter={(evento) => { if (evento.pointerType !== 'touch') setPunteroDentro(true); }}
      onPointerLeave={() => setPunteroDentro(false)}
      onFocus={() => setFocoDentro(true)}
      onBlur={(evento) => setFocoDentro(evento.currentTarget.contains(evento.relatedTarget))}
      onKeyDown={(evento) => {
        if (evento.key !== 'Escape') return;
        evento.preventDefault();
        evento.stopPropagation();
        onCerrar();
      }}
    >
      {ilustracion == null ? null : <span className="aviso-ilustracion" aria-hidden="true">{ilustracion}</span>}
      <div className="aviso-emergente-cuerpo">
        <SeveridadAviso severidad={aviso.severidad} />
        <p className="aviso-emergente-mensaje">{aviso.texto}</p>
        <Link className="avisos-enlace" to={enlaceIntervencion(aviso)} onClick={onAbrir}>
          <span>
            Abrir <span className="aviso-emergente-tipo-destino">intervención </span>
            <span className="aviso-emergente-referencia">{aviso.intervencion.referencia}</span>
          </span>
        </Link>
        <Link className="avisos-enlace aviso-emergente-ver" to="/avisos">Ver aviso</Link>
      </div>
      <button className="avisos-cerrar" type="button" onClick={onCerrar}
        aria-label={`Cerrar aviso ${aviso.intervencion.referencia}: ${aviso.texto}`}>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      </button>
    </article>
  );
}
