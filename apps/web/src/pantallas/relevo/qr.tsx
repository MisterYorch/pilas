import { useMemo } from 'react';
import { encode } from 'uqr';

/**
 * Un cuadro del relevo como SVG nítido. Corrección M y borde de 4 módulos (la zona tranquila del estándar) para que
 * una webcam lo lea a 5 cuadros/s. Siempre oscuro sobre claro, también con el tema oscuro: un QR invertido falla en
 * muchos lectores.
 */
export function CodigoQR({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const { tamano, trazo } = useMemo(() => {
    const { data } = encode(texto, { ecc: 'M', border: 4 });
    let d = '';
    data.forEach((fila, y) => {
      let x = 0;
      while (x < fila.length) {
        if (!fila[x]) { x += 1; continue; }
        const inicio = x;
        while (x < fila.length && fila[x]) x += 1;
        d += `M${inicio} ${y}h${x - inicio}v1h-${x - inicio}z`;
      }
    });
    return { tamano: data.length, trazo: d };
  }, [texto]);
  return (
    <svg className="relevo-qr" viewBox={`0 0 ${tamano} ${tamano}`} role="img" aria-label={etiqueta} shapeRendering="crispEdges">
      <rect className="relevo-qr-fondo" width={tamano} height={tamano} />
      <path className="relevo-qr-modulos" d={trazo} />
    </svg>
  );
}
