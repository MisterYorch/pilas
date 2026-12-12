import { esFecha, nocheActual, sumarDias, type InformeCumplimiento, type RangoCumplimiento } from '@compufest/dominio';
import type { SesionV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';

export const zonaCumplimiento = 'America/Guayaquil';
const actor = 'supervisor';

export function periodoInicial(nocheDemo?: string): RangoCumplimiento {
  const desde = esFecha(nocheDemo) ? nocheDemo : nocheActual(new Date());
  return { desde, hasta: sumarDias(desde, 2) };
}

const mensajesConsulta = new Map([
  ['SOLICITUD_INVALIDA', 'Elige un período de 1 a 31 días. Pulsa Consultar período para usar el último corte.'],
  ['ACTOR_NO_RECONOCIDO', 'Vuelve a seleccionar Supervisor en la cabecera.'],
  ['ACCION_NO_PERMITIDA', 'La consulta y la exportación requieren el rol Supervisor.'],
  ['CONTEXTO_CAMBIO', 'La sesión cambió. Vuelve a consultar el período.'],
  ['LIMITE_EXCEDIDO', 'El informe supera las 10 000 filas. Consulta un período más corto.'],
]);

export class ErrorConsulta extends Error {
  constructor(mensaje: string, readonly estado: number) {
    super(mensaje);
  }
}

async function comprobar(respuesta: Response, mensaje = 'El servidor no devolvió el informe. Vuelve a consultar el período.'): Promise<Response> {
  if (respuesta.ok) return respuesta;
  const cuerpo: { error?: { codigo?: string } } | null = await respuesta.json().catch(() => null);
  throw new ErrorConsulta(mensajesConsulta.get(cuerpo?.error?.codigo ?? '') ?? mensaje, respuesta.status);
}

export async function consultarPeriodo(solicitado: RangoCumplimiento | undefined, signal: AbortSignal, corte?: string) {
  const base = { 'X-Actor-Id': actor };
  const sesion = await comprobar(await fetch('/api/v2/sesion', { headers: base, signal, cache: 'no-store' }));
  const { servidorId, revisionPermisos, nocheDemo }: SesionV2 = await sesion.json();
  const periodo = solicitado ?? periodoInicial(nocheDemo);
  const cabeceras = { ...base, 'X-Servidor-Id': servidorId, 'X-Revision-Permisos': revisionPermisos };
  const parametros = new URLSearchParams({ ...periodo });
  if (corte !== undefined) parametros.set('corte', corte);
  const respuesta = await comprobar(await fetch(`/api/v2/indicadores?${parametros}`, { headers: cabeceras, signal, cache: 'no-store' }));
  const informe: InformeCumplimiento = await respuesta.json();
  return { informe, cabeceras, periodo };
}

export type ConsultaConfirmada = Awaited<ReturnType<typeof consultarPeriodo>>;

export async function exportarPeriodo({ informe, cabeceras, periodo }: ConsultaConfirmada, signal: AbortSignal) {
  const parametros = new URLSearchParams({ ...periodo, corte: informe.metadatos.corteSeq });
  const mensaje = 'El servidor no devolvió el archivo de Excel. Vuelve a pulsar Exportar a Excel.';
  const respuesta = await comprobar(await fetch(`/api/v2/exportar?${parametros}`, { headers: cabeceras, signal, cache: 'no-store' }), mensaje);
  const archivo = await respuesta.blob();
  if (signal.aborted) return;
  if (archivo.type !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
    throw new Error(mensaje);
  }
  const url = URL.createObjectURL(archivo);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = `pilas-cumplimiento-${periodo.desde}.xlsx`;
  enlace.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return enlace.download;
}
