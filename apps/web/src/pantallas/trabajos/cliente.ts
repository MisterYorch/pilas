import {
  ColaTrabajosSchema, type ColaTrabajos,
} from '../../../../../packages/dominio/src/sincronizacion/trabajos.js';
import type { RolSimulado } from '../../carcasa/rol-simulado.js';
import { cabecerasRegistro, exigirRespuesta } from '../entrega/cliente.js';

export async function consultarTurno(
  noche: string, rol: RolSimulado, signal: AbortSignal,
): Promise<{ cola: ColaTrabajos; cabeceras: Record<string, string> }> {
  const cabeceras = await cabecerasRegistro(rol, signal);
  const consulta = new URLSearchParams({ noche, rol });
  const respuesta = await exigirRespuesta(await fetch(`/api/v2/trabajos?${consulta}`, {
    headers: cabeceras, cache: 'no-store', signal,
  }));
  const cola = ColaTrabajosSchema.parse(await respuesta.json());
  if (cola.rol !== rol || cola.noche !== noche) throw new Error('La respuesta corresponde a otra noche o a otro rol. Vuelve a consultar.');
  return { cola, cabeceras };
}
