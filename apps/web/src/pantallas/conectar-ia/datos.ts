import { useCallback, useEffect, useState } from 'react';
import { useRolSimulado, useSesionSimulada } from '../../carcasa/rol-simulado.js';
import type { SesionV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';

export function usarSesionIA() {
  const rol = useRolSimulado();
  const sesion = useSesionSimulada();
  return sesion?.actor.rol === rol ? sesion : undefined;
}

export function claveDeSesionIA({ actor, servidorId, revisionPermisos, cuenta }: SesionV2) {
  return JSON.stringify([actor.id, actor.rol, actor.empresa, servidorId, revisionPermisos, cuenta?.usuario]);
}

export async function pedirIA<T>(sesion: SesionV2, ruta: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('X-Actor-Id', sesion.actor.id);
  headers.set('X-Servidor-Id', sesion.servidorId);
  headers.set('X-Revision-Permisos', sesion.revisionPermisos);
  if (init?.body) headers.set('Content-Type', 'application/json');
  const signal = init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000);
  const respuesta = await fetch(`/api/v2/ia${ruta}`, { ...init, signal, headers, cache: 'no-store' });
  if (!respuesta.ok) {
    const datos = await respuesta.json().catch(() => null) as { error?: { codigo?: string; mensaje?: string } } | null;
    throw Object.assign(new Error(datos?.error?.mensaje ?? 'Se perdió la conexión con Pilas. Intenta de nuevo.'), {
      codigo: datos?.error?.codigo,
    });
  }
  return respuesta.status === 204 ? undefined as T : respuesta.json() as Promise<T>;
}

export function usarLecturaIA<T>(sesion: SesionV2, ruta: string) {
  const [datos, setDatos] = useState<T>();
  const [fallo, setFallo] = useState('');
  const [noDisponible, setNoDisponible] = useState(false);
  const [version, setVersion] = useState(0);
  const refrescar = useCallback(() => setVersion((n) => n + 1), []);

  useEffect(() => {
    const control = new AbortController();
    let pendiente = false;
    let cerrada = false;
    async function leer() {
      if (document.hidden || pendiente || cerrada) return;
      pendiente = true;
      try {
        const resultado = await pedirIA<T>(sesion, ruta, { signal: control.signal });
        if (!control.signal.aborted) {
          setDatos(resultado);
          setFallo('');
        }
      } catch (error) {
        if (control.signal.aborted) return;
        // Sin cuentas ni ensayo declarado, la instalación no ofrece la IA: se deja de consultar.
        if ((error as { codigo?: string }).codigo === 'IA_NO_DISPONIBLE') {
          cerrada = true;
          setNoDisponible(true);
          clearInterval(intervalo);
          return;
        }
        setFallo(error instanceof Error && error.name === 'Error'
          ? error.message : 'Se perdió la conexión con Pilas. Intenta de nuevo.');
      } finally {
        pendiente = false;
      }
    }

    const intervalo = window.setInterval(() => void leer(), 3_000);
    void leer();
    document.addEventListener('visibilitychange', leer);
    return () => {
      control.abort();
      clearInterval(intervalo);
      document.removeEventListener('visibilitychange', leer);
    };
  }, [sesion, ruta, version]);

  return { datos, fallo, noDisponible, refrescar };
}
