import { memo } from 'react';
import { MINUTOS_FRANJA, nivelDeOcupacion, type Escala, type FilaZona, type Franja, type RectanguloConflicto } from './geometria';

interface Props {
  franjas: readonly Franja[];
  escala: Escala;
  filas: ReadonlyMap<string, FilaZona>;
  alto: number;
  lente?: RectanguloConflicto;
  zonasIluminadas: ReadonlySet<string>;
}

/** Un trazado por intensidad y estado de la lente mantiene estable el coste del desplazamiento. */
export const Ocupacion = memo(function Ocupacion({ franjas, escala, filas, alto, lente, zonasIluminadas }: Props) {
  const maximo = franjas.reduce((mayor, franja) => Math.max(mayor, franja.cantidad), 0);
  const capas = new Map<number, { nivel: number; iluminada: boolean; segmentos: string[] }>();
  for (const franja of franjas) {
    const fila = filas.get(franja.zona);
    if (!fila) continue;
    const x = escala.x(franja.inicio);
    const fin = escala.x(franja.inicio + MINUTOS_FRANJA * 60_000);
    const iluminada = Boolean(lente && zonasIluminadas.has(franja.zona) && x < lente.izquierda + lente.ancho && fin > lente.izquierda);
    const nivel = nivelDeOcupacion(franja.cantidad, maximo);
    const clave = nivel + (iluminada ? 4 : 0);
    const capa = capas.get(clave) ?? { nivel, iluminada, segmentos: [] };
    const arriba = fila.arriba + 3;
    capa.segmentos.push(`M${x.toFixed(3)} ${arriba}H${fin.toFixed(3)}V${arriba + fila.alto - 6}H${x.toFixed(3)}Z`);
    capas.set(clave, capa);
  }

  return (
    <svg className="unifilar-ocupacion" viewBox={`0 0 100 ${Math.max(1, alto)}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {[...capas].map(([clave, { nivel, iluminada, segmentos }]) => (
        <path key={clave} className="unifilar-franja" data-nivel={nivel} data-iluminada={iluminada ? '' : undefined} d={segmentos.join('')} />
      ))}
    </svg>
  );
});
