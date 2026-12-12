export const formas = ['cuadrado', 'rombo', 'barras', 'cruz', 'te', 'escalon'] as const;
export type Forma = typeof formas[number];

export interface IdentidadEmpresa {
  nombre: string;
  sigla: string;
  forma: Forma;
}

const genericas = new Set(['empresa', 'compania', 'cia', 'de', 'del', 'la', 'el', 'los', 'las', 'y', 'sa', 'ltda']);

function letras(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function palabras(nombre: string): string[] {
  const todas = nombre.split(/[\s.·,-]+/).map(letras).filter(Boolean);
  const propias = todas.filter((palabra) => !genericas.has(palabra.toLowerCase()));
  return propias.length ? propias : todas;
}

/**
 * Placa de empresa de dos letras (DESIGN.md, TMP-21) y una forma propia: la empresa nunca se
 * distingue solo por color. Si dos empresas chocan en la sigla, se busca otra pareja de letras.
 */
export function identidadesDeEmpresas(empresas: readonly string[]): Map<string, IdentidadEmpresa> {
  const usadas = new Set<string>();
  const resultado = new Map<string, IdentidadEmpresa>();
  [...empresas].sort((a, b) => a.localeCompare(b, 'es')).forEach((nombre, posicion) => {
    const partes = palabras(nombre);
    const texto = partes.join('') || 'XX';
    const candidatas = [
      partes.length > 1 ? `${partes[0]![0]}${partes[1]![0]}` : texto.slice(0, 2),
      ...[...texto.slice(1)].map((letra) => `${texto[0]}${letra}`),
    ];
    let sigla = candidatas.find((candidata) => candidata.length === 2 && !usadas.has(candidata));
    for (let sufijo = 2; !sigla; sufijo++) if (!usadas.has(`${texto[0]}${sufijo}`)) sigla = `${texto[0]}${sufijo}`;
    usadas.add(sigla);
    resultado.set(nombre, { nombre, sigla, forma: formas[posicion % formas.length]! });
  });
  return resultado;
}
