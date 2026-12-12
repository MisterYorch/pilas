import { z } from 'zod';
import { ItemChecklistSchema } from '../contratos/index.js';

export const claveCatalogo = (valor: string) => valor.trim().normalize('NFC').toLowerCase();
export const claveActividad = (empresa: string, codigo: string) =>
  JSON.stringify([claveCatalogo(empresa), claveCatalogo(codigo)]);

export const ItemChecklistCatalogoSchema = ItemChecklistSchema.extend({ empresa: z.string().trim().min(1).optional() });
export type ItemChecklistCatalogo = z.infer<typeof ItemChecklistCatalogoSchema>;

type ReferenciaActividad = { empresa: string; codigo: string };

export function indexarActividades<T extends ReferenciaActividad>(actividades: Iterable<T>) {
  const porClave = new Map<string, T | null>();
  const porCodigo = new Map<string, T | null>();
  for (const actividad of actividades) {
    const codigo = claveCatalogo(actividad.codigo);
    if (!codigo || !claveCatalogo(actividad.empresa)) continue;
    const clave = claveActividad(actividad.empresa, codigo);
    porClave.set(clave, porClave.has(clave) ? null : actividad);
    porCodigo.set(codigo, porCodigo.has(codigo) ? null : actividad);
  }
  return { porClave, porCodigo };
}

export function vincularPunto<T extends ReferenciaActividad>(
  { empresa, ...punto }: ItemChecklistCatalogo, { porClave, porCodigo }: ReturnType<typeof indexarActividades<T>>,
) {
  const actividad = empresa === undefined
    ? porCodigo.get(claveCatalogo(punto.codigoActividad))
    : porClave.get(claveActividad(empresa, punto.codigoActividad));
  if (actividad) return { actividad, punto };
}

export function agruparPuntosPorActividad<T extends ReferenciaActividad>(
  items: Iterable<ItemChecklistCatalogo>, indice: ReturnType<typeof indexarActividades<T>>,
) {
  const porActividad = new Map<string, Array<z.infer<typeof ItemChecklistSchema>>>();
  for (const item of items) {
    const vinculo = vincularPunto(item, indice);
    if (!vinculo) continue;
    const { actividad, punto } = vinculo;
    const key = claveActividad(actividad.empresa, actividad.codigo);
    const agrupados = porActividad.get(key) ?? [];
    agrupados.push(punto);
    porActividad.set(key, agrupados);
  }
  return porActividad;
}
