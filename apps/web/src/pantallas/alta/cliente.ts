import {
  CatalogoPlanificacionSchema, EventoPropuestoV2Schema, PlanEntradaV2Schema, type PlanEntradaV2,
} from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import { instanteCivil, nocheDeInstante, sumarDias } from '../../../../../packages/dominio/src/conflictos/tiempo.js';
import { abrirBaseLocal } from '../../datos/base-local.js';
import {
  guardarCaptura, leerAck, leerIncidencia, obtenerAlcance, reintentarSincronizacion, type AlcanceLocal,
} from '../../datos/outbox.js';
import { claveDeAlcance } from '../../sincronizacion/transporte.js';

export async function obtenerCatalogo(signal: AbortSignal) {
  const alcance = await obtenerAlcance('supervisor');
  const db = await abrirBaseLocal();
  const clave = `alta:catalogo:${claveDeAlcance(alcance)}`;
  const red = await fetch('/api/v2/catalogo-planificacion', {
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    headers: {
      'X-Actor-Id': alcance.actorId,
      'X-Servidor-Id': alcance.servidorId,
      'X-Revision-Permisos': alcance.revisionPermisos,
    },
  }).catch(() => undefined);
  if (signal.aborted) throw signal.reason;
  if (!red || red.status >= 500) {
    const copia = CatalogoPlanificacionSchema.safeParse(await db.get('offline', clave));
    if (copia.success) return { alcance, catalogo: copia.data };
    throw new Error('Abre el formulario con conexión para descargar las zonas y actividades.');
  }
  if (!red.ok) throw new Error('No se pudo consultar el catálogo. Actualiza la sesión e inténtalo de nuevo.');
  const catalogo = CatalogoPlanificacionSchema.parse(await red.json());
  await db.put('offline', catalogo, clave);
  return { alcance, catalogo };
}

export async function guardarPlan(alcance: AlcanceLocal, id: string, plan: PlanEntradaV2) {
  const propuesta = EventoPropuestoV2Schema.parse({
    id,
    intervencionId: id,
    dispositivoId: alcance.dispositivoId,
    versionBase: 0,
    capturadoEnDispositivo: new Date().toISOString(),
    tipo: 'intervencion-planificada',
    datos: { plan },
  });
  await guardarCaptura(alcance, propuesta, []);
  if (navigator.onLine) void reintentarSincronizacion(alcance).catch(() => undefined);
}

export async function consultarAlta(alcance: AlcanceLocal, id: string) {
  const db = await abrirBaseLocal();
  const captura = await db.get('outbox', [claveDeAlcance(alcance), id]);
  if (captura?.propuesta.tipo === 'intervencion-planificada') {
    const incidencia = await leerIncidencia(alcance, id);
    return { estado: incidencia?.revision ? 'revision' : 'pendiente', plan: PlanEntradaV2Schema.parse(captura.propuesta.datos.plan) } as const;
  }
  const ack = await leerAck(alcance, id);
  if (ack?.tipo !== 'intervencion-planificada') return { estado: 'ausente' } as const;
  const plan = PlanEntradaV2Schema.parse(ack.datos.plan);
  return { estado: 'confirmada', ruta: `/trabajo/${ack.intervencionId}?${consultaDeNoche(plan.inicio)}` } as const;
}

export function nocheDelPlan({ fecha, hora }: PlanEntradaV2['inicio']) {
  return hora ? nocheDeInstante(instanteCivil(fecha, hora)) : fecha;
}

export function consultaDeNoche(inicio: PlanEntradaV2['inicio']) {
  const desde = nocheDelPlan(inicio);
  const consulta = new URLSearchParams({ seccion: 'todos', desde, hasta: sumarDias(desde, 1) });
  return consulta.toString();
}
