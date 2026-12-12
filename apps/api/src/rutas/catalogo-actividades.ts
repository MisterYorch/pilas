import { ActividadSchema } from '@compufest/dominio';
import {
  claveActividad, indexarActividades, vincularPunto, type ItemChecklistCatalogo,
} from '@compufest/dominio/importacion';

const ActividadCatalogoSchema = ActividadSchema.pick({
  codigo: true, empresa: true, descripcion: true, sistema: true, requisitosSeguridad: true,
}).partial({ descripcion: true, sistema: true }).strip();

export function leerActividadesCatalogo(entradas: readonly unknown[]) {
  return indexarActividades(entradas.flatMap((entrada) => {
    const actividad = ActividadCatalogoSchema.safeParse(entrada);
    return actividad.success ? [actividad.data] : [];
  }));
}

export function puntosDeActividad(
  indice: ReturnType<typeof leerActividadesCatalogo>, checklist: readonly ItemChecklistCatalogo[], key: string,
) {
  return checklist.flatMap((item) => {
    const vinculo = vincularPunto(item, indice);
    if (vinculo && claveActividad(vinculo.actividad.empresa, vinculo.actividad.codigo) === key) return [vinculo.punto];
    return [];
  }).sort((a, b) => a.orden - b.orden);
}
