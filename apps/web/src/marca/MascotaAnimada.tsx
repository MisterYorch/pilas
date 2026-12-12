import { Mascota, type EstadoMascota, type MovimientoMascota } from './Mascota';
import { colorMarca as c } from './paleta';
import './mascota-animada.css';

/**
 * Mascota animada de Pilas (OF-MASCOTA, TMP-116): el tren de frente de MARCA-V3 con los estados que usan los
 * avisos, la guía, la cadena de entrega y los estados vacíos. Reúne la mascota de la marca, quieta, y le añade
 * el movimiento y una capa propia (humo y chispas de la marcha). Solo SVG y CSS con los tokens de movimiento.
 *
 * Cada estado se lee quieto (cara, insignia, humo) y el movimiento solo lo refuerza. Con
 * `prefers-reduced-motion: reduce` todo queda en su pose, sin animar.
 */
export const ESTADOS_ANIMADOS = ['reposo', 'marcha', 'alerta', 'pensando', 'celebra', 'sin-red'] as const;
export type EstadoAnimado = (typeof ESTADOS_ANIMADOS)[number];

/** Lado en px: sm en filas, chips y burbujas; md en avisos y rieles; lg en estados vacíos. */
export const TAMANOS_MASCOTA = { sm: 24, md: 40, lg: 72 } as const;
export type TamanoMascota = keyof typeof TAMANOS_MASCOTA;

/** Cara de MARCA-V3 que lleva cada estado. */
const CARA: Record<EstadoAnimado, EstadoMascota> = {
  reposo: 'reposo',
  marcha: 'en-camino',
  alerta: 'alerta',
  pensando: 'trabajando',
  celebra: 'exito',
  'sin-red': 'sin-senal',
};

export interface PropsMascotaAnimada {
  estado: EstadoAnimado;
  /** sm 24, md 40 (por defecto) o lg 72 px. */
  tamano?: TamanoMascota;
  /**
   * Nombre accesible. Sin él la mascota es decorativa (`aria-hidden`): el estado ya lo dice el texto de al lado.
   * Con él es una imagen con ese nombre; quien la usa lo actualiza al cambiar de estado.
   */
  etiqueta?: string;
  /**
   * «breve» (por defecto): un gesto y luego la pose fija. «quieto»: solo la pose.
   * «continuo» se conserva por compatibilidad y equivale a «breve» (WCAG 2.2.2).
   * La pausa global y la preferencia de movimiento reducido dejan la pose fija.
   */
  movimiento?: MovimientoMascota;
  className?: string;
}

/** Humo suave sobre el pantógrafo y chispas en las ruedas (rejilla de 64, la misma de la mascota). */
function CapaMarcha() {
  return (
    <>
      <g className="pa-humo" fill={c('vapor')} stroke={c('apagado')} strokeWidth="0.5">
        <circle className="pa-humo-1" cx="29.5" cy="-1.5" r="2.6" />
        <circle className="pa-humo-2" cx="34" cy="-5.5" r="3.2" />
        <circle className="pa-humo-3" cx="29" cy="-10" r="3.8" />
      </g>
      <g className="pa-chispas" fill={c('faro')} stroke={c('ambar')} strokeWidth="0.5" strokeLinejoin="round">
        <path className="pa-chispa pa-chispa-1" d="M12.6 56.6L13.5 58.5L15.4 59.4L13.5 60.3L12.6 62.2L11.7 60.3L9.8 59.4L11.7 58.5Z" />
        <path className="pa-chispa pa-chispa-2" d="M51.4 56.6L52.3 58.5L54.2 59.4L52.3 60.3L51.4 62.2L50.5 60.3L48.6 59.4L50.5 58.5Z" />
      </g>
    </>
  );
}

export function MascotaAnimada({ estado, tamano = 'md', etiqueta, movimiento = 'breve', className }: PropsMascotaAnimada) {
  const lado = TAMANOS_MASCOTA[tamano];
  const accesible = etiqueta ? { role: 'img', 'aria-label': etiqueta } : { 'aria-hidden': true as const };
  return (
    <span
      className={className ? `pilas-animada ${className}` : 'pilas-animada'}
      data-estado={estado}
      data-tamano={tamano}
      data-movimiento-animado={movimiento === 'quieto' ? 'quieto' : 'breve'}
      {...accesible}
    >
      <Mascota estado={CARA[estado]} tamano={lado} decorativa movimiento="quieto" />
      {estado === 'marcha' ? (
        <svg
          className="pa-capa"
          width={lado}
          height={lado}
          viewBox="0 0 64 64"
          xmlns="http://www.w3.org/2000/svg"
          focusable="false"
          aria-hidden="true"
        >
          <CapaMarcha />
        </svg>
      ) : null}
    </span>
  );
}
