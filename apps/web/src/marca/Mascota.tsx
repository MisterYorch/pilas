import type { ReactNode } from 'react';
import { CABINA, LIBREA_MASCOTA, PARABRISAS } from './geometria';
import { useIdSvg } from './idSvg';
import { colorMarca as c, MARCA } from './paleta';
import './pausa-animaciones';
import './marca.css';

/**
 * Mascota de Pilas v3 (TMP-73): el tren del símbolo visto de frente, con la cara en el parabrisas.
 * Mismo frente, mismo parabrisas y misma librea que el logo; aquí la cabina está entera y tiene pantógrafo,
 * cápsulas de faros, enganche y riel.
 *
 * Sobria: la expresión vive en ojos y párpados; la boca es un trazo corto. Cada estado se distingue quieto
 * (forma de los ojos, faros, insignia) antes que por el movimiento, que solo lo refuerza.
 */
export const ESTADOS_MASCOTA = ['reposo', 'trabajando', 'alerta', 'exito', 'sin-senal', 'en-camino', 'sincronizando'] as const;
export type EstadoMascota = (typeof ESTADOS_MASCOTA)[number];

export const ETIQUETA_ESTADO: Record<EstadoMascota, string> = {
  reposo: 'en reposo',
  trabajando: 'trabajando',
  alerta: 'en alerta',
  exito: 'con éxito',
  'sin-senal': 'sin señal',
  'en-camino': 'en camino',
  sincronizando: 'sincronizando',
};

export const MOVIMIENTOS_MASCOTA = ['breve', 'continuo', 'quieto'] as const;
export type MovimientoMascota = (typeof MOVIMIENTOS_MASCOTA)[number];

export interface PropsMascota {
  estado: EstadoMascota;
  /** Lado en px. 16–24 en filas de lista, 24–40 en avisos y barras, 48–96 en estados vacíos. */
  tamano: number;
  /** Nombre accesible. Por defecto, «Pilas sincronizando». */
  etiqueta?: string;
  /** Si el estado ya se dice en texto al lado, la mascota se oculta a lectores de pantalla. */
  decorativa?: boolean;
  /**
   * WCAG 2.2.2. «breve» (por defecto): todo termina en 5 s o menos. «continuo» equivale a «breve»
   * por compatibilidad. «quieto»: pose fija, la que deja el control de pausa.
   * Con prefers-reduced-motion siempre queda quieta.
   */
  movimiento?: MovimientoMascota;
}

/** Ojos y párpados (dentro del parabrisas) y boca (debajo) de cada estado, en la rejilla de 48. */
function cara(estado: EstadoMascota): { ojos: ReactNode; boca: ReactNode } {
  const ojo = { fill: c('ojos') };
  const parpado = { className: 'm-parpado', fill: c('vidrio') };
  const trazo = { fill: 'none', stroke: c('contorno'), strokeWidth: 1.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (estado) {
    case 'trabajando':
      // Concentrado: mira abajo, hacia la tarea, con los párpados un poco bajos y rectos.
      return {
        ojos: (
          <g className="m-ojos">
            <rect x="18.1" y="13" width="4.2" height="7" rx="2.1" {...ojo} />
            <rect x="26.9" y="13" width="4.2" height="7" rx="2.1" {...ojo} />
            <path {...parpado} d="M16.6 10.4H32V14.3H16.6Z" />
          </g>
        ),
        boca: <path className="m-boca" d="M22.4 26.6Q24 27.4 25.6 26.6" {...trazo} />,
      };
    case 'alerta':
      // Ojos muy abiertos con la pupila chica: el respingo.
      return {
        ojos: (
          <g className="m-ojos">
            <rect x="16.9" y="10.2" width="5.2" height="9.6" rx="2.6" {...ojo} />
            <rect x="25.9" y="10.2" width="5.2" height="9.6" rx="2.6" {...ojo} />
            <circle cx="19.5" cy="15" r="1.15" fill={c('vidrio')} />
            <circle cx="28.5" cy="15" r="1.15" fill={c('vidrio')} />
          </g>
        ),
        boca: <ellipse className="m-boca" cx="24" cy="26.9" rx="1.2" ry="1.5" {...trazo} strokeWidth={1.3} />,
      };
    case 'exito':
      // Ojos que sonríen y boca abierta.
      return {
        ojos: (
          <g className="m-ojos" fill="none" stroke={c('ojos')} strokeWidth="2.2" strokeLinecap="round">
            <path d="M17.4 16.6Q19.6 12.6 21.8 16.6" />
            <path d="M26.2 16.6Q28.4 12.6 30.6 16.6" />
          </g>
        ),
        boca: <path className="m-boca" d="M21.3 25.3H26.7Q26.5 28.7 24 28.7Q21.5 28.7 21.3 25.3Z" fill={c('contorno')} />,
      };
    case 'sin-senal':
      // Párpados a media asta: ahorra energía hasta que vuelva la señal.
      return {
        ojos: (
          <g className="m-ojos">
            <rect x="17.5" y="11.2" width="4.2" height="7.6" rx="2.1" {...ojo} />
            <rect x="26.3" y="11.2" width="4.2" height="7.6" rx="2.1" {...ojo} />
            <rect {...parpado} className="m-parpado m-parpado-bajo" x="16.4" y="10" width="15.2" height="5.4" />
          </g>
        ),
        boca: <path className="m-boca" d="M21.6 26.9Q22.8 25.9 24 26.9T26.4 26.9" {...trazo} />,
      };
    case 'en-camino':
      // Mira al frente con brillo en los ojos.
      return {
        ojos: (
          <g className="m-ojos">
            <rect x="17.3" y="11" width="4.6" height="7.8" rx="2.3" {...ojo} />
            <rect x="26.1" y="11" width="4.6" height="7.8" rx="2.3" {...ojo} />
            <circle cx="18.9" cy="12.9" r="0.8" fill={c('vidrio')} />
            <circle cx="27.7" cy="12.9" r="0.8" fill={c('vidrio')} />
          </g>
        ),
        boca: <path className="m-boca" d="M21.2 25.8Q24 28.6 26.8 25.8" {...trazo} />,
      };
    case 'sincronizando':
      // Mira arriba a la derecha, hacia las barras de señal.
      return {
        ojos: (
          <g className="m-ojos">
            <rect x="18.4" y="10.4" width="4.2" height="7.2" rx="2.1" {...ojo} />
            <rect x="27.2" y="10.4" width="4.2" height="7.2" rx="2.1" {...ojo} />
          </g>
        ),
        boca: <path className="m-boca" d="M22 26.3Q24 27.7 26 26.3" {...trazo} />,
      };
    default:
      return {
        ojos: (
          <g className="m-ojos">
            <rect x="17.5" y="11.2" width="4.2" height="7.6" rx="2.1" {...ojo} />
            <rect x="26.3" y="11.2" width="4.2" height="7.6" rx="2.1" {...ojo} />
          </g>
        ),
        boca: <path className="m-boca" d="M21.6 26.2Q24 28.2 26.4 26.2" {...trazo} />,
      };
  }
}

/** Insignia del estado, fuera de la cabina (arriba a la derecha, rejilla de 64). */
function Insignia({ estado }: { estado: EstadoMascota }) {
  switch (estado) {
    case 'trabajando':
      return (
        <g className="m-insignia" fill={c('tinta')}>
          <circle className="m-paso" cx="52.4" cy="6.5" r="1.7" />
          <circle className="m-paso" cx="57.2" cy="6.5" r="1.7" />
          <circle className="m-paso" cx="62" cy="6.5" r="1.7" />
        </g>
      );
    case 'alerta':
      return (
        <g className="m-insignia">
          <path d="M57 1L63.2 11.8H50.8Z" fill={c('ambarFondo')} stroke={c('ambar')} strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M57 4.8V8" stroke={c('ambar')} strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="57" cy="10" r="0.9" fill={c('ambar')} />
        </g>
      );
    case 'exito':
      return (
        <g className="m-insignia">
          <circle cx="57" cy="6.6" r="5.6" fill={c('verdeFondo')} stroke={c('verde')} strokeWidth="1.2" />
          <path className="m-visto" d="M54.2 6.8L56.2 8.8L59.9 4.7" fill="none" stroke={c('verde')} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" pathLength={1} />
        </g>
      );
    case 'sin-senal':
    case 'sincronizando': {
      const sinSenal = estado === 'sin-senal';
      return (
        <g className="m-insignia" fill={c('tinta')}>
          <rect className="m-barra m-barra-1" x="51.2" y="8.6" width="2.8" height="3.4" rx="1" opacity={sinSenal ? 0.3 : undefined} />
          <rect className="m-barra m-barra-2" x="55.6" y="5.6" width="2.8" height="6.4" rx="1" opacity={sinSenal ? 0.3 : undefined} />
          <rect className="m-barra m-barra-3" x="60" y="2.4" width="2.8" height="9.6" rx="1" opacity={sinSenal ? 0.3 : undefined} />
          {sinSenal && <path d="M50.4 1.6L63.4 12.6" stroke={c('ambar')} strokeWidth="1.6" strokeLinecap="round" />}
        </g>
      );
    }
    default:
      return null;
  }
}

/** Placa de faros de una esquina, como en el CAF MQ117: lente roja arriba y luz blanca abajo. */
function Capsula({ cx, encendida }: { cx: number; encendida: boolean }) {
  return (
    <g className="m-capsula">
      <rect x={cx - 2.7} y="34.2" width="5.4" height="8" rx="2.7" fill={c('capsula')} stroke={c('contorno')} strokeWidth="0.9" />
      <circle cx={cx} cy="36.6" r="1.05" fill={c('piloto')} />
      {encendida && <circle className="m-halo" cx={cx} cy="39.7" r="3.4" fill={c('faro')} opacity="0.45" />}
      <circle className="m-faro" cx={cx} cy="39.7" r="1.6" fill={encendida ? c('faro') : c('apagado')} />
    </g>
  );
}

export function Mascota({ estado, tamano, etiqueta, decorativa = false, movimiento = 'breve' }: PropsMascota) {
  const recorte = useIdSvg('pilas-cabina');
  const recorteVidrio = useIdSvg('pilas-vidrio');
  const encendida = estado !== 'sin-senal';
  const rostro = cara(estado);
  const accesible = decorativa
    ? { 'aria-hidden': true as const }
    : { role: 'img', 'aria-label': etiqueta ?? `${MARCA.nombre} ${ETIQUETA_ESTADO[estado]}` };
  return (
    <svg
      className="pilas-mascota"
      data-estado={estado}
      data-movimiento={movimiento === 'quieto' ? 'quieto' : 'breve'}
      width={tamano}
      height={tamano}
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      focusable="false"
      {...accesible}
    >
      <defs>
        <clipPath id={recorte}>
          <path d={CABINA} />
        </clipPath>
        <clipPath id={recorteVidrio}>
          <path d={PARABRISAS} />
        </clipPath>
      </defs>
      {estado === 'en-camino' && (
        <g className="m-velocidad" stroke={c('tinta')} strokeWidth="1.4" strokeLinecap="round" opacity="0.45">
          <path className="m-raya m-raya-1" d="M3 22V27" />
          <path className="m-raya m-raya-2" d="M61 22V27" />
          <path className="m-raya m-raya-3" d="M5 33V37" />
          <path className="m-raya m-raya-4" d="M59 33V37" />
        </g>
      )}
      <g transform="translate(5.6 5.3) scale(1.1)">
        <path d="M1.5 49.8H46.5" stroke={c('exterior')} strokeWidth="1.3" strokeLinecap="round" />
        <g className="m-postura">
          <g className="m-figura">
            <g className="m-pantografo" fill="none" stroke={c('exterior')} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 3.2L24 -0.6L30 3.2" />
              <path d="M20.6 -1.9H27.4" />
            </g>
            <rect x="9.5" y="43.4" width="29" height="4.6" rx="2" fill={c('bogie')} />
            <rect x="21.6" y="45" width="4.8" height="4.2" rx="1.1" fill={c('bogie')} />
            <path d={CABINA} fill={c('cuerpo')} />
            <g clipPath={`url(#${recorte})`}>
              <rect x="0" y="0" width="48" height="7.4" fill={c('techo')} />
              <path d={LIBREA_MASCOTA.base} fill={c('rojo')} />
              {LIBREA_MASCOTA.sombra.map((d) => <path key={d} d={d} fill={c('rojoSombra')} />)}
              {LIBREA_MASCOTA.luz.map((d) => <path key={d} d={d} fill={c('rojoLuz')} />)}
              <rect x="0" y="42.6" width="48" height="0.9" fill={c('cuerpo')} />
            </g>
            <path d={CABINA} fill="none" stroke={c('contorno')} strokeWidth="1.7" strokeLinejoin="round" />
            <path d={PARABRISAS} fill={c('vidrio')} />
            <g clipPath={`url(#${recorteVidrio})`}>
              <rect x="12" y="8.6" width="24" height="1.9" fill={c('ojos')} opacity="0.12" />
              <path d="M28.5 8L32.5 8L25.8 22.5H21.8Z" fill={c('ojos')} opacity="0.07" />
              {rostro.ojos}
            </g>
            {rostro.boca}
            <Capsula cx={11.1} encendida={encendida} />
            <Capsula cx={36.9} encendida={encendida} />
          </g>
        </g>
      </g>
      <Insignia estado={estado} />
    </svg>
  );
}
