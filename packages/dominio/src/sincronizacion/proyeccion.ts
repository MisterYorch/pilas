import { z } from 'zod';
import { ItemChecklistSchema, ZonaSchema } from '../contratos/index.js';
import { PlanEntradaConfirmadaV2Schema, type EventoConfirmadoV2, type ProyeccionV2 } from './contrato.js';

const PlanConfirmado = z.object({
  planResuelto: z.strictObject({
    entrada: PlanEntradaConfirmadaV2Schema,
    zona: ZonaSchema,
    inicioUtc: z.iso.datetime({ precision: 3 }).nullable(),
    finUtc: z.iso.datetime({ precision: 3 }).nullable(),
    supuestos: z.array(z.string()),
  }),
  checklist: z.array(ItemChecklistSchema),
  versionCatalogo: z.number().int().nonnegative(),
});

export const etapas = {
  'entrega-registrada': 'entregada',
  'recepcion-registrada': 'recibida',
  'verificacion-registrada': 'verificada',
  'aprobacion-registrada': 'aprobada',
} as const;

export function esEtapa(tipo: string): tipo is keyof typeof etapas {
  return Object.hasOwn(etapas, tipo);
}

// El contenido de confirmación lo emite el registro. La proyección se deriva del histórico en orden de seq.
export function reducirEventoV2(anterior: ProyeccionV2 | undefined, evento: EventoConfirmadoV2): ProyeccionV2 {
  const { id, seq, version: versionRegistro, tipo, datos, actor, capturadoEnDispositivo, sincronizadoEnServidor } = evento;
  const operativaAnterior = anterior?.version ?? 0;
  if ((anterior?.versionRegistro ?? operativaAnterior) + 1 !== versionRegistro) {
    throw new Error('Falta un evento anterior de la intervención.');
  }
  // Los comentarios que ya estaban en el histórico consumían una versión.
  const comentarioSinCambio = tipo === 'comentario-agregado' && datos.versionOperativa !== undefined;
  const version = comentarioSinCambio ? operativaAnterior : operativaAnterior + 1;
  if (datos.versionOperativa !== undefined && datos.versionOperativa !== version) {
    throw new Error('La versión operativa no corresponde al evento.');
  }
  const revision = version === versionRegistro ? { version } : { version, versionRegistro };
  if (tipo === 'intervencion-planificada' || tipo === 'intervencion-replanificada') {
    if (!!anterior !== (tipo === 'intervencion-replanificada')) throw new Error('El evento no corresponde a la planificación previa.');
    const plan = PlanConfirmado.parse(datos);
    return {
      id: evento.intervencionId, ...revision, ultimoSeq: seq, estado: 'planificada',
      ...plan,
      comentarios: anterior?.comentarios ?? 0,
      respuestas: [], hallazgos: [], custodia: [], evaluacionUltima: null,
    };
  }
  if (!anterior) throw new Error('Falta la planificación para proyectar la intervención.');
  const proyectada = { ...anterior, ...revision, ultimoSeq: seq };
  if (tipo === 'comentario-agregado') {
    return { ...proyectada, comentarios: (anterior.comentarios ?? 0) + 1 };
  }
  if (esEtapa(tipo)) {
    return {
      ...proyectada,
      estado: etapas[tipo],
      custodia: [...proyectada.custodia, { eventoId: id, tipo, actor, capturadoEnDispositivo, sincronizadoEnServidor }],
      evaluacionUltima: tipo === 'aprobacion-registrada'
        ? datos.evaluacion as unknown as ProyeccionV2['evaluacionUltima']
        : anterior.evaluacionUltima,
    };
  }
  if (tipo === 'intervencion-iniciada') return { ...proyectada, estado: 'en_curso' };
  if (tipo === 'intervencion-cancelada') return { ...proyectada, estado: 'cancelada' };

  // Una nueva inspección invalida la verificación previa. El histórico de etapas se conserva.
  if (proyectada.estado === 'verificada' || proyectada.estado === 'aprobada') {
    proyectada.estado = 'recibida';
  }
  switch (tipo) {
    case 'respuesta-checklist': {
      const { orden, valor } = datos as { orden: number; valor: boolean | number | string };
      proyectada.respuestas = anterior.respuestas.filter((item) => item.orden !== orden || item.actorId !== actor.id);
      proyectada.respuestas.push({ orden, valor, actorId: actor.id, rol: actor.rol, eventoId: id });
      break;
    }
    case 'hallazgo-registrado': {
      const registro = datos as unknown as Pick<ProyeccionV2['hallazgos'][number],
        'hallazgoId' | 'clase' | 'severidad' | 'descripcion' | 'ordenChecklist' | 'evidencias'>;
      proyectada.hallazgos = [...anterior.hallazgos, {
        ...registro, abierto: true, registradoEn: sincronizadoEnServidor, correccionEventoId: null,
        cierreEventoId: null, cerradoEn: null,
      }];
      break;
    }
    case 'hallazgo-corregido':
      proyectada.hallazgos = anterior.hallazgos.map((hallazgo) => hallazgo.hallazgoId === datos.hallazgoId
        ? { ...hallazgo, correccionEventoId: id }
        : hallazgo);
      break;
    case 'hallazgo-cerrado':
      proyectada.hallazgos = anterior.hallazgos.map((hallazgo) => hallazgo.hallazgoId === datos.hallazgoId
        ? { ...hallazgo, abierto: false, cierreEventoId: id, cerradoEn: sincronizadoEnServidor }
        : hallazgo);
      break;
    default:
      throw new Error('Tipo de evento sin reductor v2.');
  }
  return proyectada;
}
