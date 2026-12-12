export function zonasComoLista(zonas: string | string[] | undefined): string[] | undefined {
  return typeof zonas === 'string' ? [zonas] : zonas;
}
