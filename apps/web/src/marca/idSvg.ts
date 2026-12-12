import { useId } from 'react';

/** Identificador único y válido en SVG (url(#…)) para los recortes de cada instancia de la marca. */
export const useIdSvg = (prefijo: string) => `${prefijo}-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
