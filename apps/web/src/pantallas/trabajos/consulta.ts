import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import type { Trabajo } from '../../../../../packages/dominio/src/sincronizacion/trabajos.js';
import type { RolSimulado } from '../../carcasa/rol-simulado.js';
import { prepararPropuesta, registrarEnComun } from '../entrega/cliente.js';
import { useFlujoEventos } from '../../sincronizacion/flujo.js';
import { consultarTurno } from './cliente.js';

type LecturaTurno = Awaited<ReturnType<typeof consultarTurno>> & { movidos: ReadonlySet<string> };

const SIN_MOVIDOS: ReadonlySet<string> = new Set();

/** `reducido`: preferencia de movimiento reducido en vivo (`usarMovimientoReducido` de la carcasa, MOVIMIENTO.md). */
export function useTurno(noche: string, rol: RolSimulado, reducido: boolean) {
  const [datos, guardarDatos] = useState<LecturaTurno>();
  const [enLinea, setEnLinea] = useState(() => navigator.onLine);
  const [fallo, setFallo] = useState('');
  const [mensaje, setMensaje] = useState('');
  const { ultimoEvento, inicio } = useFlujoEventos({
    actorId: rol,
    aceptar: ({ intervencionId, tipo, version }) => {
      if (datos?.cola.noche !== noche || datos.cola.rol !== rol) return true;
      for (const { trabajos } of datos.cola.grupos) {
        const trabajo = trabajos.find(({ id }) => id === intervencionId);
        if (trabajo) return version > trabajo.version;
      }
      return tipo === 'intervencion-planificada' || tipo === 'intervencion-replanificada';
    },
  });
  const peticion = useRef<AbortController | null>(null);
  const montada = useRef(false);
  const reintentos = useRef(new Map<string, Awaited<ReturnType<typeof prepararPropuesta>>>());
  const foco = useRef<{ fila: string; elemento: HTMLElement } | undefined>(undefined);
  const reducidoAhora = useRef(reducido);

  const actualizar = useCallback(async (prioritaria = false) => {
    if (!montada.current || !navigator.onLine || (peticion.current && !prioritaria)) return;
    peticion.current?.abort();
    const actual = new AbortController();
    peticion.current = actual;
    try {
      const respuesta = await consultarTurno(noche, rol, AbortSignal.any([actual.signal, AbortSignal.timeout(10_000)]));
      if (actual.signal.aborted) return;
      const elemento = document.activeElement;
      const fila = elemento?.closest<HTMLElement>('[data-trabajo]');
      foco.current = fila && elemento instanceof HTMLElement ? { fila: fila.id, elemento } : undefined;
      guardarDatos((anterior) => {
        const estadosPrevios = new Map(anterior?.cola.grupos.flatMap(({ estado, trabajos }) =>
          trabajos.map(({ id }) => [id, estado] as const)));
        // r3 P2-2: con movimiento reducido no se encola ninguna marca. Su animationend nunca llegaría y la fila se
        // animaría tarde, ya en su grupo, al volver al movimiento normal.
        if (reducidoAhora.current) return { ...respuesta, movidos: SIN_MOVIDOS };
        const movidos = new Set<string>();
        for (const { estado, trabajos } of respuesta.cola.grupos) {
          for (const { id } of trabajos) {
            const previo = estadosPrevios.get(id);
            // r2 P2-4: una relectura idéntica (red, foco, SSE) no borra la marca de una fila que acaba de cambiar de
            // grupo, o su animación se cortaría a medias. La retira `olvidarMovido` al terminar la animación.
            if (previo && (previo !== estado || anterior?.movidos.has(id))) movidos.add(id);
          }
        }
        return { ...respuesta, movidos };
      });
      setFallo('');
    } catch (error) {
      if (actual.signal.aborted) return;
      setFallo(error instanceof Error && error.name === 'Error' ? error.message : 'No se pudieron consultar los trabajos.');
    } finally {
      if (peticion.current === actual) peticion.current = null;
    }
  }, [noche, rol]);

  useEffect(() => {
    montada.current = true;
    const red = () => {
      setEnLinea(navigator.onLine);
      if (navigator.onLine) void actualizar(true);
      else peticion.current?.abort();
    };
    const visible = () => {
      if (document.visibilityState === 'visible') void actualizar();
    };
    red();
    window.addEventListener('online', red);
    window.addEventListener('offline', red);
    document.addEventListener('visibilitychange', visible);
    return () => {
      montada.current = false;
      peticion.current?.abort();
      window.removeEventListener('online', red);
      window.removeEventListener('offline', red);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [actualizar]);

  const actualizarPorFlujo = useEffectEvent((hayCambio: boolean) => {
    if (hayCambio || !fallo) void actualizar(true);
  });
  useEffect(() => {
    if (inicio || ultimoEvento) actualizarPorFlujo(ultimoEvento !== undefined);
  }, [inicio, ultimoEvento]);

  // r3 P2-2: si la preferencia pasa a reducida durante un movimiento, su marca se descarta por el mismo motivo.
  useEffect(() => {
    reducidoAhora.current = reducido;
    if (reducido) guardarDatos((anterior) => (anterior?.movidos.size ? { ...anterior, movidos: SIN_MOVIDOS } : anterior));
  }, [reducido]);

  useLayoutEffect(() => {
    const anterior = foco.current;
    foco.current = undefined;
    if (anterior && !anterior.elemento.isConnected && document.activeElement === document.body) {
      const fila = document.getElementById(anterior.fila);
      (fila?.querySelector<HTMLElement>('h3') ?? document.getElementById('trabajos-titulo'))?.focus();
    }
  }, [datos]);

  async function iniciar(trabajo: Trabajo) {
    if (!datos || !enLinea || fallo) return;
    setMensaje('');
    try {
      let propuesta = reintentos.current.get(trabajo.id);
      if (!propuesta || propuesta.versionBase !== trabajo.version) {
        propuesta = await prepararPropuesta(trabajo.id, trabajo.version, 'intervencion-iniciada', {});
        reintentos.current.set(trabajo.id, propuesta);
      }
      await registrarEnComun(propuesta, datos.cabeceras);
      reintentos.current.delete(trabajo.id);
      if (montada.current) setMensaje(`Inicio de ${trabajo.referencia} confirmado por el servidor.`);
    } catch (error) {
      if (montada.current) setMensaje(error instanceof Error && error.name === 'Error'
        ? error.message : 'No se pudo confirmar el inicio. Revisa el estado antes de reintentar.');
    } finally {
      await actualizar(true);
    }
  }

  /** Fin de la animación de una fila movida: su marca ya no hace falta (una relectura no la vuelve a animar). */
  const olvidarMovido = useCallback((id: string) => guardarDatos((anterior) => {
    if (!anterior?.movidos.has(id)) return anterior;
    const movidos = new Set(anterior.movidos);
    movidos.delete(id);
    return { ...anterior, movidos };
  }), []);

  return { cola: datos?.cola, movidos: datos?.movidos, olvidarMovido, enLinea, fallo, mensaje, actualizar, iniciar };
}
