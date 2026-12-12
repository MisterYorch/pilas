import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import { useFlujoEventos } from '../../sincronizacion/flujo.js';
import { leerTablero, MENSAJE_RECHAZO, observarAlcances, vigenciaDe, type LecturaTablero } from './fuente.js';
import type { Estado, Rol } from './modelo.js';

const CARGANDO: LecturaTablero = { estado: 'cargando' };

/** Espera tras un evento del flujo antes de releer: una ráfaga (entrega, recepción, verificación) cuesta una sola lectura. */
const ESPERA_FLUJO_MS = 250;

function mismaLectura(vigente: LecturaTablero, nueva: LecturaTablero): boolean {
  if (vigente.estado !== 'lista' || nueva.estado !== 'lista') return false;
  // Una copia sin red o un cambio de ámbito debe verse aunque los trabajos sigan iguales.
  if (vigente.alcance.vigencia !== nueva.alcance.vigencia || vigente.origen !== nueva.origen
    || vigente.guardadaEn !== nueva.guardadaEn || vigente.aviso !== nueva.aviso
    || vigente.admiteComentarios !== nueva.admiteComentarios) return false;
  const anterior = vigente.tablero;
  const siguiente = nueva.tablero;
  return anterior.generadoEn === siguiente.generadoEn && anterior.desde === siguiente.desde
    && anterior.hasta === siguiente.hasta && anterior.rol === siguiente.rol
    && anterior.trabajos.length === siguiente.trabajos.length
    && anterior.trabajos.every(({ id, version, comentarios, actualizadoEn }, i) => {
      const trabajo = siguiente.trabajos[i]!;
      return id === trabajo.id && version === trabajo.version
        && comentarios === trabajo.comentarios && actualizadoEn === trabajo.actualizadoEn;
    });
}

/**
 * `activo: false` no lee nada: con Mi turno incrustado en «Míos», que trae sus datos
 * en vivo por el flujo, el tablero no debe pedir el registro por su cuenta.
 * `vivo: true` se suscribe a `GET /v2/flujo` (TIEMPO-REAL, TMP-84): al llegar un evento relee y devuelve en
 * `recientes` los trabajos que cambiaron de estado, para que su tarjeta entre animada en la columna nueva.
 */
export function usarTablero(
  rol: Rol, desde: string | null = null, hasta: string | null = null, { activo = true, vivo = false } = {},
) {
  const clave = JSON.stringify([rol, desde, hasta]);
  const vigencia = useSyncExternalStore(observarAlcances, () => vigenciaDe(rol));
  const [resultado, setResultado] = useState<{ clave: string; lectura: LecturaTablero }>();
  const [intento, setIntento] = useState(0);
  const actual = resultado?.clave === clave ? resultado.lectura : CARGANDO;
  const lectura: LecturaTablero = actual.estado === 'lista' && actual.alcance.vigencia !== vigencia
    ? { estado: 'error', mensaje: MENSAJE_RECHAZO } : actual;

  const { ultimoEvento, inicio } = useFlujoEventos(activo && vivo ? { actorId: rol } : null);
  const leerInicio = useEffectEvent(() => inicio);
  const corteCubierto = useRef<{ clave: string; inicio: number } | undefined>(undefined);
  useEffect(() => {
    if (!activo) return;
    const control = new AbortController();
    const corte = { clave, inicio: 0 };
    leerTablero(rol, control.signal, {
      desde, hasta,
      alConsultar: () => {
        // Si la consulta sale después de conocer el cursor inicial, el servidor ya lo cubre.
        corte.inicio = leerInicio();
        corteCubierto.current = corte;
      },
    }).then((nueva) => {
      if (control.signal.aborted) return;
      if (corteCubierto.current === corte && (nueva.estado !== 'lista' || nueva.origen !== 'servidor')) {
        corteCubierto.current = undefined;
      }
      setResultado((previo) => previo?.clave === clave && mismaLectura(previo.lectura, nueva)
        ? previo : { clave, lectura: nueva });
    }).catch(() => undefined);
    return () => {
      control.abort();
      if (corteCubierto.current === corte) corteCubierto.current = undefined;
    };
  }, [rol, desde, hasta, clave, intento, activo]);

  // Tras conectar el flujo, cierra el intervalo entre la primera lectura y la suscripción. Después relee por ráfaga.
  const refrescarPorFlujo = useEffectEvent(() => {
    const corte = corteCubierto.current;
    if (ultimoEvento || corte?.clave !== clave || corte.inicio !== inicio) setIntento((n) => n + 1);
  });
  useEffect(() => {
    if (!inicio && !ultimoEvento) {
      corteCubierto.current = undefined;
      return;
    }
    const temporizador = setTimeout(() => refrescarPorFlujo(), ESPERA_FLUJO_MS);
    return () => clearTimeout(temporizador);
  }, [ultimoEvento, inicio]);

  // Trabajos que cambiaron de estado entre la lectura anterior y esta: su tarjeta «aterriza» en la columna nueva.
  const anterior = useRef<Map<string, Estado> | null>(null);
  const [recientes, setRecientes] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (lectura.estado !== 'lista') return;
    const actual = new Map(lectura.tablero.trabajos.map(({ id, estado }) => [id, estado] as const));
    const previa = anterior.current;
    anterior.current = actual;
    if (!previa) return;
    const movidos = [...actual].filter(([id, estado]) => previa.has(id) && previa.get(id) !== estado).map(([id]) => id);
    if (!movidos.length) return;
    setRecientes(new Set(movidos));
    const temporizador = setTimeout(() => setRecientes(new Set()), 1600);
    return () => clearTimeout(temporizador);
  }, [lectura]);

  useEffect(() => {
    const alVolverRed = () => setIntento((n) => n + 1);
    window.addEventListener('online', alVolverRed);
    return () => window.removeEventListener('online', alVolverRed);
  }, []);

  const recargar = useCallback(() => setIntento((n) => n + 1), []);
  return { lectura, recargar, recientes };
}
