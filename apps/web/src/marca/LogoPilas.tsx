import { ANCHO_LOGOTIPO, CABINA, CARA_FAROS, CARA_LIBREA, CARA_LIBREA_LUZ, DESPLAZAMIENTO_ILAS, LETRA_P_GEIST, LETRAS_ILAS, PARABRISAS } from './geometria';
import { useIdSvg } from './idSvg';
import { colorMarca as c, MARCA } from './paleta';
import './marca.css';

export type VarianteLogo = 'completo' | 'simbolo';

export interface PropsLogoPilas {
  /** «simbolo»: la cara del tren sola (icono, favicon, avatar). «completo»: la cara y «Pilas» al lado. */
  variante: VarianteLogo;
  /** Alto en px. 32 en la cabecera; el símbolo nunca por debajo de 16. */
  alto?: number;
  /** Si al lado ya está escrito «Pilas» (o el logo va dentro de un enlace con nombre), ocúltalo a lectores. */
  decorativo?: boolean;
}

/** Desde este alto en px se dibujan la faceta de la librea y el brillo del parabrisas; por debajo serían ruido. */
export const ALTO_DETALLE = 24;

/**
 * Logo v5 (MARCA-Y-BURBUJA, TMP-163, feedback v7 punto 4): la cara frontal del tren de la mascota, sin ojos.
 * Frente redondeado con contorno, parabrisas oscuro, librea roja abajo y dos faros. A 16 px queda la silueta,
 * el parabrisas, la librea y los faros, más gruesos; desde 24 px, también la faceta y el brillo.
 */
export function SimboloPilas({ idRecorte, detalle = true }: { idRecorte: string; detalle?: boolean }) {
  const radioFaro = detalle ? 2.5 : 3.2;
  return (
    <g className="pilas-simbolo">
      <defs>
        <clipPath id={idRecorte}>
          <path d={CABINA} />
        </clipPath>
      </defs>
      <path d={CABINA} fill={c('cuerpo')} />
      <g clipPath={`url(#${idRecorte})`}>
        <path d={CARA_LIBREA} fill={c('rojo')} />
        {detalle && <path d={CARA_LIBREA_LUZ} fill={c('rojoLuz')} />}
      </g>
      <path d={PARABRISAS} fill={c('vidrio')} />
      {detalle && <path className="pilas-brillo" d="M16.4 11.2H22.6L18.6 18.6H16.2Z" fill={c('ojos')} opacity="0.22" />}
      {CARA_FAROS.map(({ cx, cy }) => (
        <circle key={cx} className="pilas-faro" cx={cx} cy={cy} r={radioFaro} fill={c('faro')}
          stroke={c('contorno')} strokeWidth={detalle ? 0.9 : 1.1} />
      ))}
      <path d={CABINA} fill="none" stroke={c('contorno')} strokeWidth={detalle ? 2 : 2.8} strokeLinejoin="round" />
    </g>
  );
}

export function LogoPilas({ variante, alto = 32, decorativo = false }: PropsLogoPilas) {
  const id = useIdSvg('pilas-cara');
  const ancho = variante === 'completo' ? ANCHO_LOGOTIPO : 48;
  const accesible = decorativo ? { 'aria-hidden': true as const } : { role: 'img', 'aria-label': MARCA.nombre };
  return (
    <svg
      className="pilas-logo"
      data-variante={variante}
      viewBox={`0 0 ${ancho} 48`}
      height={alto}
      width={(alto * ancho) / 48}
      xmlns="http://www.w3.org/2000/svg"
      focusable="false"
      {...accesible}
    >
      {variante === 'completo' ? (
        <>
          <g transform="translate(-5 0)">
            <SimboloPilas idRecorte={id} detalle={alto >= ALTO_DETALLE} />
          </g>
          {/* «Pilas» en la misma tinta, a la altura de la cara: el ancho total no cambia (no mueve la cabecera). */}
          <g className="pilas-palabra" transform="translate(46 8.25) scale(0.75)" fill={c('tinta')}>
            <path d={LETRA_P_GEIST} fillRule="evenodd" />
            <path d={LETRAS_ILAS} transform={`translate(${DESPLAZAMIENTO_ILAS} 0)`} />
          </g>
        </>
      ) : (
        <SimboloPilas idRecorte={id} detalle={alto >= ALTO_DETALLE} />
      )}
    </svg>
  );
}
