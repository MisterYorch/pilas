import type { Zona } from '@compufest/dominio';

const claveDeNombre = (nombre: string) => nombre.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
// Solo las grafías de fixtures/publicos/estaciones-linea-1.json. La prueba comprueba su correspondencia.
const nombresPublicos = new Map([
  'Quitumbe', 'Morán Valverde', 'Solanda', 'Cardenal de la Torre', 'El Recreo',
  'La Magdalena', 'San Francisco', 'La Alameda', 'El Ejido', 'Universidad Central',
  'La Pradera', 'La Carolina', 'Iñaquito', 'Jipijapa', 'El Labrador',
].map((nombre) => [claveDeNombre(nombre), nombre]));
const abreviaturas = new Map([
  ['Cardenal de la Torre', 'Cardenal'],
  ['Universidad Central', 'U. Central'],
]);

export function rotuloDeZona(zona: Pick<Zona, 'nombre' | 'tipo'>): { corto: string; completo: string } {
  const nombre = zona.nombre.trim().replace(/\s+/g, ' ');
  const corto = nombre.replace(/^(Estaci[oó]n|Interestaci[oó]n|Pozo)\s+(?=\S)/iu,
    (prefijo) => /^[\p{Lu}\d]/u.test(nombre.slice(prefijo.length)) ? '' : prefijo);
  const publico = zona.tipo === 'estacion' ? nombresPublicos.get(claveDeNombre(corto)) : undefined;
  return publico ? { corto: abreviaturas.get(publico) ?? publico, completo: publico } : { corto, completo: zona.nombre };
}
