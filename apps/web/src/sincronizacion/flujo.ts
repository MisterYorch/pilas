import { useEffect, useEffectEvent, useState } from 'react';
import { z } from 'zod';
import { CursorV2Schema, PaginaV2Schema, SesionV2Schema } from '../../../../packages/dominio/src/sincronizacion/contrato.js';

const EventoFlujoSchema = z.strictObject({
  id: z.uuidv4(), tipo: z.string().min(1), intervencionId: z.uuidv4(),
  version: z.number().int().positive(), momento: z.iso.datetime({ precision: 3 }),
});

export type EventoFlujo = z.infer<typeof EventoFlujoSchema>;
export type FiltroFlujo = {
  actorId: string;
  intervencionId?: string;
  aceptar?: (evento: EventoFlujo) => boolean;
};

type Sesion = z.infer<typeof SesionV2Schema>;
type Oyente = { cambio: (evento: EventoFlujo) => void; listo: () => void; sesion?: (sesion: Sesion) => void };
const canales = new Map<string, ReturnType<typeof abrirCanal>>();
const SONDEO_MS = 2000;
const RETRASO_MAX_MS = 15_000;

function abrirCanal(actorId: string) {
  const oyentes = new Set<Oyente>();
  let sesion: Sesion | undefined;
  let contexto: string | undefined;
  let cursor: string | undefined;
  let red: AbortController | undefined;
  let fuente: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reintentarSseEn = 0;
  let esperaSse = 1000;
  let esperaSondeo = SONDEO_MS;
  /** Señal del ciclo que tiene una lectura en curso: un ciclo abortado no la libera por otro. */
  let leyendo: AbortSignal | undefined;

  function programar(accion: () => void, demora: number) {
    clearTimeout(timer);
    timer = setTimeout(accion, demora);
  }

  function marcarListo(seq: string) {
    const inicial = cursor === undefined;
    cursor = seq;
    if (inicial) for (const oyente of oyentes) oyente.listo();
  }

  function entregar(seq: string, evento: EventoFlujo) {
    if (cursor !== undefined && BigInt(seq) <= BigInt(cursor)) return;
    cursor = seq;
    for (const oyente of oyentes) oyente.cambio(evento);
  }

  function desconectar() {
    clearTimeout(timer);
    fuente?.close();
    fuente = undefined;
    red?.abort();
    red = undefined;
  }

  function conectar() {
    if (!navigator.onLine) return;
    if (red) {
      // Con el canal ya abierto pero en espera (sondeo con retroceso o SSE caído), volver la red lo reanuda ya desde el
      // mismo cursor: no espera hasta 15 s ni pierde eventos. Con una lectura en curso no se lanza otra: si falla,
      // se reprograma con la espera ya reiniciada.
      if (fuente) return;
      esperaSondeo = SONDEO_MS;
      esperaSse = 1000;
      reintentarSseEn = 0;
      const { signal } = red;
      if (leyendo !== signal) programar(() => void ciclo(signal), 0);
      return;
    }
    red = new AbortController();
    sesion = undefined;
    reintentarSseEn = 0;
    void ciclo(red.signal);
  }

  function abrirFuente(actual: Sesion, signal: AbortSignal) {
    const query = new URLSearchParams({ actorId, servidorId: actual.servidorId, revisionPermisos: actual.revisionPermisos });
    if (cursor !== undefined) query.set('despues', cursor);
    const actualFuente = new EventSource('/api/v2/flujo?' + query);
    fuente = actualFuente;
    const activa = () => fuente === actualFuente && !signal.aborted;
    const fallar = () => {
      if (!activa()) return;
      actualFuente.close();
      fuente = undefined;
      reintentarSseEn = Date.now() + esperaSse;
      esperaSse = Math.min(esperaSse * 2, RETRASO_MAX_MS);
      programar(() => void ciclo(signal), 0);
    };
    const vigilar = () => programar(fallar, 35_000); // Dos latidos consecutivos perdidos.
    actualFuente.onerror = fallar;
    actualFuente.addEventListener('listo', (evento: MessageEvent<string>) => {
      if (!activa()) return;
      const seq = CursorV2Schema.safeParse(evento.lastEventId);
      if (!seq.success) return fallar();
      marcarListo(seq.data);
      vigilar();
    });
    actualFuente.addEventListener('latido', () => {
      if (!activa()) return;
      esperaSse = 1000;
      vigilar();
    });
    actualFuente.onmessage = (evento) => {
      if (!activa()) return;
      const seq = CursorV2Schema.safeParse(evento.lastEventId);
      try {
        const datos = EventoFlujoSchema.safeParse(JSON.parse(evento.data));
        if (!seq.success || !datos.success) return fallar();
        entregar(seq.data, datos.data);
        vigilar();
      } catch {
        fallar();
      }
    };
    programar(fallar, 5000);
  }

  async function ciclo(signal: AbortSignal) {
    if (signal.aborted) return;
    const pedir = (ruta: string, headers: HeadersInit) => fetch('/api/v2/' + ruta, {
      headers, cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    let proximo = SONDEO_MS;
    leyendo = signal;
    try {
      if (!sesion) {
        const respuesta = await pedir('sesion', { 'X-Actor-Id': actorId });
        if (!respuesta.ok) throw new Error('La sesión de sincronización no está disponible.');
        const actual = SesionV2Schema.parse(await respuesta.json());
        if (signal.aborted) return;
        if (actual.actor.id !== actorId) throw new Error('La sesión corresponde a otro actor.');
        const clave = JSON.stringify([actual.servidorId, actual.revisionPermisos]);
        if (contexto !== clave) cursor = undefined;
        contexto = clave;
        sesion = actual;
        for (const oyente of oyentes) oyente.sesion?.(actual);
      }

      if (typeof EventSource === 'function' && Date.now() >= reintentarSseEn) {
        try {
          abrirFuente(sesion, signal);
          return;
        } catch {
          reintentarSseEn = Date.now() + esperaSse;
          esperaSse = Math.min(esperaSse * 2, RETRASO_MAX_MS);
        }
      }

      const despues = cursor;
      const query = despues === undefined ? 'limite=1' : `limite=50&despues=${despues}`;
      const respuesta = await pedir('eventos?' + query, {
        'X-Actor-Id': actorId, 'X-Servidor-Id': sesion.servidorId, 'X-Revision-Permisos': sesion.revisionPermisos,
      });
      if (signal.aborted) return;
      if (!respuesta.ok) {
        if (respuesta.status === 401 || respuesta.status === 409) sesion = undefined;
        if (respuesta.status === 400 && despues !== undefined) cursor = undefined;
        throw new Error('El feed de eventos no está disponible.');
      }
      const pagina = PaginaV2Schema.parse(await respuesta.json());
      if (signal.aborted) return;
      if (despues === undefined) {
        marcarListo(pagina.hasta);
      } else {
        for (const { seq, id, tipo, intervencionId, version, sincronizadoEnServidor: momento } of pagina.eventos) {
          entregar(seq, { id, tipo, intervencionId, version, momento });
        }
        // El cursor solo avanza: una lectura que llega tarde no hace repetir eventos ya entregados.
        if (cursor === undefined || BigInt(pagina.siguiente) > BigInt(cursor)) cursor = pagina.siguiente;
        if (pagina.hayMas) proximo = 0;
      }
      esperaSondeo = SONDEO_MS;
    } catch {
      proximo = esperaSondeo;
      esperaSondeo = Math.min(esperaSondeo * 2, RETRASO_MAX_MS);
    } finally {
      if (leyendo === signal) leyendo = undefined;
    }
    if (!signal.aborted) {
      const hastaSse = reintentarSseEn - Date.now();
      programar(() => void ciclo(signal), hastaSse > 0 ? Math.min(proximo, hastaSse) : proximo);
    }
  }

  window.addEventListener('online', conectar);
  window.addEventListener('offline', desconectar);
  conectar();
  return {
    agregar(oyente: Oyente) {
      oyentes.add(oyente);
      if (sesion) oyente.sesion?.(sesion);
      if (cursor !== undefined) oyente.listo();
      return () => {
        if (!oyentes.delete(oyente) || oyentes.size) return;
        desconectar();
        window.removeEventListener('online', conectar);
        window.removeEventListener('offline', desconectar);
        canales.delete(actorId);
      };
    },
  };
}

export function suscribirFlujoEventos(actorId: string, cambio: Oyente['cambio'], listo: Oyente['listo'], sesion?: Oyente['sesion']) {
  const canal = canales.get(actorId) ?? abrirCanal(actorId);
  canales.set(actorId, canal);
  return canal.agregar({ cambio, listo, sesion });
}

// inicio cambia al establecer el primer corte de lectura o al recuperar un contexto nuevo.
export function useFlujoEventos(filtro: FiltroFlujo | null, alLeerSesion?: Oyente['sesion']) {
  const actorId = filtro?.actorId;
  const intervencionId = filtro?.intervencionId;
  const aceptar = useEffectEvent((evento: EventoFlujo) => filtro?.aceptar?.(evento) ?? true);
  const guardarSesion = useEffectEvent((sesion: Sesion) => alLeerSesion?.(sesion));
  const [estado, cambiar] = useState<{ actorId: string; intervencionId?: string; evento?: EventoFlujo; inicio: number }>();
  useEffect(() => {
    if (!actorId) return;
    let inicio = 0;
    return suscribirFlujoEventos(actorId, (evento) => {
      if ((intervencionId !== undefined && intervencionId !== evento.intervencionId) || !aceptar(evento)) return;
      cambiar({ actorId, intervencionId, evento, inicio });
    }, () => {
      inicio++;
      cambiar({ actorId, intervencionId, inicio });
    }, (sesion) => guardarSesion(sesion));
  }, [actorId, intervencionId]);
  const vigente = estado?.actorId === actorId && estado?.intervencionId === intervencionId ? estado : undefined;
  return { ultimoEvento: vigente?.evento, inicio: vigente?.inicio ?? 0 };
}
