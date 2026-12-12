import { Toggle } from '@ui-sdk/react/toggle';
import { useIdSvg } from './idSvg';
import { colorMarca as c } from './paleta';
import './marca.css';

export interface PropsTrenToggle {
  /** Modo Túnel encendido. */
  activo: boolean;
  onCambio: (activo: boolean) => void;
  /** Muestra «Modo Túnel» al lado del tren (ajustes, galería). En la cabecera va solo el tren (36 px). */
  conEtiqueta?: boolean;
}

/** El tren de la mascota visto de lado: caja con la nariz redondeada a la derecha (rejilla del toggle). */
const CUERPO_LADO = 'M11 15H32.6C36.2 15 38.9 18.1 39.6 22.4L39.8 24C39.9 25.1 39.1 26 38 26H11C9.9 26 9 25.1 9 24V17C9 15.9 9.9 15 11 15Z';

/** Nombre estable: no cambia con el estado; el estado lo dice aria-pressed. */
export const NOMBRE_TREN_TOGGLE = 'Modo Túnel';

/**
 * Interruptor del Modo Túnel v3 (TMP-73): la base de la propuesta B (riel y boca de túnel) con el tren de
 * la mascota visto de lado: misma librea facetada, techo gris, parabrisas con su ojo y pantógrafo.
 *
 * Claro: el tren espera fuera con el faro encendido y suelta vapor unos segundos (finito).
 * Túnel: el tren entra en la boca y sus ventanas quedan encendidas en rojo cálido y tenue.
 * Hover (nuevo, sin vaivén): en claro se enciende el haz del faro, el ojo mira al túnel y sale una bocanada;
 * en Túnel las ventanas brillan un poco más. Nada se desplaza hasta que se pulsa.
 */
export function TrenToggle({ activo, onCambio, conEtiqueta = false }: PropsTrenToggle) {
  const recorte = useIdSvg('pilas-toggle');
  return (
    // Primitiva Toggle de ui-sdk (DESIGN.md, ADR 0004; dictamen MARCA-V3, P2-5): pone aria-pressed y el teclado.
    <Toggle
      className="pilas-tren-toggle"
      data-con-etiqueta={conEtiqueta || undefined}
      pressed={activo}
      onPressedChange={onCambio}
      aria-label={conEtiqueta ? undefined : NOMBRE_TREN_TOGGLE}
      title={conEtiqueta ? undefined : NOMBRE_TREN_TOGGLE}
    >
      <svg className="pilas-tren-toggle__dibujo" viewBox="4 4.5 64 27" width="78" height="33" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={recorte}>
            <path d={CUERPO_LADO} />
          </clipPath>
        </defs>
        <path className="t-riel" d="M5 28.6H67" stroke={c('apagado')} strokeWidth="1.3" strokeLinecap="round" />
        <path className="t-boca" d="M50.4 28.6V16.2C50.4 12.4 53.2 9.4 56.6 9.4C60 9.4 62.8 12.4 62.8 16.2V28.6Z" fill={c('boca')} />
        <g className="t-tren">
          <g className="t-vapor" fill={c('vapor')}>
            <circle className="t-vapor-1" cx="24" cy="11.2" r="1.8" />
            <circle className="t-vapor-2" cx="27.8" cy="8.4" r="2.3" />
            <circle className="t-vapor-3" cx="22" cy="7.2" r="1.5" />
          </g>
          <path className="t-haz" d="M39.6 22.6L47 20.2V27.6L39.6 24.8Z" fill={c('faro')} />
          <path d="M15 15L17.5 12.2L20 15M16 11.8H19" fill="none" stroke={c('exterior')} strokeWidth="0.9" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="11.5" y="25.4" width="9" height="2.2" rx="1.1" fill={c('bogie')} />
          <rect x="28.5" y="25.4" width="9" height="2.2" rx="1.1" fill={c('bogie')} />
          <path d={CUERPO_LADO} fill={c('cuerpo')} />
          <g clipPath={`url(#${recorte})`}>
            <rect x="0" y="14" width="48" height="2.6" fill={c('techo')} />
            <path d="M8 22.8L19 22.2L30 23.4L41 21.8V27H8Z" fill={c('rojo')} />
            <path d="M8 22.8L19 22.2L12 27H8Z" fill={c('rojoSombra')} />
            <path d="M30 23.4L41 21.8V27H36Z" fill={c('rojoLuz')} />
          </g>
          <path d={CUERPO_LADO} fill="none" stroke={c('contorno')} strokeWidth="1.1" strokeLinejoin="round" />
          <g className="t-ventanas">
            <rect className="t-ventana" x="12.2" y="17.3" width="4.6" height="3.5" rx="0.9" />
            <rect className="t-ventana" x="18.6" y="17.3" width="4.6" height="3.5" rx="0.9" />
            <rect className="t-ventana" x="25" y="17.3" width="4.6" height="3.5" rx="0.9" />
          </g>
          <path d="M32.4 16.6C35.3 16.8 37.3 18.8 38.2 21.6H33.4C32.8 21.6 32.4 21.2 32.4 20.6Z" fill={c('vidrio')} />
          <rect className="t-ojo" x="35" y="18.1" width="1.5" height="2.5" rx="0.75" fill={c('ojos')} />
          <circle className="t-faro" cx="38.6" cy="23.9" r="0.95" fill={c('faro')} />
        </g>
        <path
          className="t-portal"
          d="M47 28.6V15.2C47 9.6 51.3 5.6 56.6 5.6C61.9 5.6 66.2 9.6 66.2 15.2V28.6ZM50.4 28.6V16.2C50.4 12.4 53.2 9.4 56.6 9.4C60 9.4 62.8 12.4 62.8 16.2V28.6Z"
          fillRule="evenodd"
          strokeLinejoin="round"
        />
      </svg>
      {conEtiqueta && <span className="pilas-tren-toggle__texto">{NOMBRE_TREN_TOGGLE}</span>}
    </Toggle>
  );
}
