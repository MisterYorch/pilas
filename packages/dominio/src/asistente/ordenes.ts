export type OrdenAsistente =
  | { tipo: 'parte' | 'choques' | 'exportar' }
  | { tipo: 'buscar' | 'via' | 'aprobar' | 'consulta'; texto: string };

export const LIMITE_ORDEN = 320;
export const LIMITE_BUSQUEDA = 300;

export function normalizarOrden(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();
}

const catalogo = [
  { tipo: 'parte', ejemplo: 'Qué miro esta noche', entrada: 'Qué miro esta noche', alias: ['que miro esta noche', 'parte de la noche', 'resumen de la noche'] },
  { tipo: 'choques', ejemplo: 'Choques de esta noche', entrada: 'Choques de esta noche', alias: ['choques de esta noche', 'conflictos de esta noche', 'choques de la noche', 'conflictos de la noche'] },
  { tipo: 'buscar', ejemplo: 'Busca texto', entrada: 'Busca ', alias: ['busca', 'buscar', 'encuentra'], argumento: true },
  { tipo: 'via', ejemplo: 'Estado de la zona…', entrada: 'Estado de la zona ', alias: ['estado de la zona', 'estado de zona'], argumento: true },
  { tipo: 'aprobar', ejemplo: 'Qué falta para aprobar una intervención', entrada: 'Qué falta para aprobar ', alias: ['que falta para aprobar', 'requisitos para aprobar'], argumento: true },
  { tipo: 'exportar', ejemplo: 'Exporta el cumplimiento', entrada: 'Exporta el cumplimiento', alias: ['exporta el cumplimiento', 'exportar cumplimiento', 'descarga el cumplimiento'] },
] as const;

function limpiar(texto: string): string {
  return texto.trim().replace(/^[¿¡]+\s*|\s*[?!]+$/gu, '').trim();
}

export function reconocerOrden(texto: string): OrdenAsistente | null {
  if (texto.length > LIMITE_ORDEN) return null;
  const limpio = limpiar(texto);
  const normalizado = normalizarOrden(limpio);
  for (const orden of catalogo) {
    if ('argumento' in orden) {
      const alias = orden.alias.find((prefijo) => normalizado.startsWith(prefijo + ' '));
      if (!alias) continue;
      const cantidad = alias.split(' ').length;
      const argumento = limpio.split(/\s+/u).slice(cantidad).join(' ');
      if (argumento.length <= LIMITE_BUSQUEDA) return { tipo: orden.tipo, texto: argumento };
    } else if (orden.alias.some((alias) => alias === normalizado)) {
      return { tipo: orden.tipo };
    }
  }
  return null;
}

export function interpretarPregunta(texto: string): OrdenAsistente | null {
  const orden = reconocerOrden(texto);
  if (orden) return orden;
  const pregunta = texto.trim();
  return pregunta && pregunta.length <= LIMITE_BUSQUEDA ? { tipo: 'consulta', texto: pregunta } : null;
}

type TipoSugerencia = typeof catalogo[number]['tipo'];
type ContextoSugerencias = { rol: 'supervisor' | 'operador' | 'mantenedor'; pantalla: string };

const porPantalla = new Map<string, TipoSugerencia[]>([
  ['noche', ['parte', 'choques']], ['auditar', ['choques', 'parte']], ['inspeccion', ['buscar', 'aprobar']],
  ['entrega', ['via', 'aprobar']], ['cumplimiento', ['exportar', 'parte']],
]);
const porRol: Record<ContextoSugerencias['rol'], TipoSugerencia[]> = {
  supervisor: ['aprobar', 'parte', 'choques'], operador: ['via', 'choques', 'parte'],
  mantenedor: ['buscar', 'aprobar', 'parte'],
};

export function sugerirOrdenes(texto: string, contexto?: ContextoSugerencias) {
  const prefijo = normalizarOrden(limpiar(texto));
  const permitidas = catalogo.filter(({ tipo }) => tipo !== 'exportar' || !contexto || contexto.rol === 'supervisor');
  const coincidencias = permitidas.filter((orden) => orden.alias.some((alias) =>
    alias.startsWith(prefijo) || ('argumento' in orden && prefijo.startsWith(alias + ' '))));
  const opciones = coincidencias.length ? coincidencias : permitidas;
  const prioridad = contexto && [...new Set([...(porPantalla.get(contexto.pantalla) ?? []), ...porRol[contexto.rol]])];
  const ordenadas = prioridad
    ? [...prioridad.flatMap((tipo) => opciones.filter((opcion) => opcion.tipo === tipo)),
      ...opciones.filter(({ tipo }) => !prioridad.includes(tipo))].slice(0, 3)
    : opciones;
  return ordenadas.map(({ tipo, ejemplo, entrada }) => ({ tipo, ejemplo, entrada }));
}
