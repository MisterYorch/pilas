import type { CSSProperties, ReactNode } from 'react';
import { IconoVisto } from '../ui/iconos';
import { MascotaAnimada, type EstadoAnimado } from './MascotaAnimada';
import type { MovimientoMascota } from './Mascota';
import './rieles.css';

/**
 * Rieles (OF-MASCOTA, TMP-116): la vía con traviesas de la cadena de entrega, la firma propia de Pilas (ADR 0010).
 * Cada paso es una estación con su rótulo debajo; la mascota va en el paso actual y rueda entre estaciones.
 * Ancho: horizontal, un rótulo por columna sin solaparse. Estrecho (o texto ampliado): la vía pasa a vertical y
 * los rótulos quedan a su derecha, enteros. La vía y la mascota son decorativas: el estado lo dice la lista.
 */
export interface PasoRiel {
  rotulo: string;
  /** Debajo del rótulo: hora, persona o «hora no consta». */
  detalle?: ReactNode;
}

export interface PropsRieles {
  pasos: readonly (string | PasoRiel)[];
  /** Índice del paso actual (0 = primero). Los anteriores quedan hechos. */
  actual: number;
  /** Nombre accesible de la lista de pasos. */
  etiqueta: string;
  /** Estado de la mascota en el paso actual: «marcha» por defecto; «celebra» al aprobar, «alerta» si se bloquea. */
  estadoMascota?: EstadoAnimado;
  /** Movimiento de la mascota. «continuo» equivale a un gesto breve. */
  movimiento?: MovimientoMascota;
  className?: string;
}

function TramoConMascota({ actual, estado, tamano, movimiento }: {
  actual: number; estado: EstadoAnimado; tamano: 'sm' | 'md'; movimiento?: MovimientoMascota;
}) {
  return (
    <>
      <span className="pilas-rieles__tramo" />
      <span className="pilas-rieles__tren">
        <MascotaAnimada key={actual} estado={estado} tamano={tamano} movimiento={movimiento} />
      </span>
    </>
  );
}

export function RielesCompactos({ pasos, actual, estadoMascota }: {
  pasos: number; actual: number; estadoMascota: EstadoAnimado;
}) {
  const estilo = { '--pasos': pasos, '--actual': actual } as CSSProperties;
  return (
    <span className="pilas-rieles pilas-rieles--compactos" style={estilo} aria-hidden="true">
      <span className="pilas-rieles__via">
        <TramoConMascota actual={actual} estado={estadoMascota} tamano="sm" />
      </span>
    </span>
  );
}

export function Rieles({ pasos, actual, etiqueta, estadoMascota = 'marcha', movimiento, className }: PropsRieles) {
  const lista = pasos.map((paso) => (typeof paso === 'string' ? { rotulo: paso } : paso));
  const indice = Math.min(Math.max(Math.trunc(actual), 0), Math.max(lista.length - 1, 0));
  const estilo = { '--pasos': lista.length, '--actual': indice } as CSSProperties;
  return (
    <div className={className ? `pilas-rieles ${className}` : 'pilas-rieles'} style={estilo}>
      <div className="pilas-rieles__marco">
        <div className="pilas-rieles__via" aria-hidden="true">
          <TramoConMascota actual={indice} estado={estadoMascota} tamano="md" movimiento={movimiento} />
        </div>
        <ol className="pilas-rieles__pasos" aria-label={etiqueta}>
          {lista.map((paso, i) => {
            const estado = i < indice ? 'hecho' : i === indice ? 'actual' : 'pendiente';
            return (
              <li key={`${i}-${paso.rotulo}`} data-estado={estado} aria-current={estado === 'actual' ? 'step' : undefined}>
                <span className="pilas-rieles__estacion" aria-hidden="true">
                  {estado === 'hecho' ? <IconoVisto tamano={12} /> : null}
                </span>
                <span className="pilas-rieles__texto">
                  <span className="pilas-rieles__rotulo">{paso.rotulo}</span>
                  {estado === 'hecho' ? <span className="visualmente-oculto"> (hecho)</span> : null}
                  {paso.detalle ? <span className="pilas-rieles__detalle">{paso.detalle}</span> : null}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
