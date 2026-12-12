import { useEffect, useRef, useState } from 'react';
import { SesionV2Schema, type SesionV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';

export const rutaEntrada = '/iniciar-sesion';
const claveLocal = 'pilas:cuenta-abierta';
const claveSimulada = 'pilas:sesion-simulada';
const url = '/api/v2/sesion';
/** En línea, la app consulta la sesión cada media hora; el servidor la renueva si queda menos de medio turno. */
const REVISION_MS = 30 * 60_000;

export function pedirSesion(ruta = '', init?: RequestInit) {
  return fetch(url + ruta, { cache: 'no-store', signal: AbortSignal.timeout(8_000), ...init });
}

// Sin red, la cuenta guardada sigue abierta aunque su turno haya vencido: el técnico en el túnel
// sigue capturando y la cola espera. El reingreso solo se pide cuando el servidor responde 401.
function sesionSinRed() {
  try {
    const guardada = SesionV2Schema.safeParse(JSON.parse(localStorage.getItem(claveLocal) ?? 'null'));
    if (guardada.success && guardada.data.cuenta) return guardada.data;
  } catch {
    // Una copia ilegible o inaccesible no permite abrir el portal.
  }
  try {
    // Solo una sesión que la API devolvió en modo simulado se conserva para el arranque en frío.
    const simulada = SesionV2Schema.safeParse(JSON.parse(localStorage.getItem(claveSimulada) ?? 'null'));
    if (simulada.success && simulada.data.modo === 'simulado' && !simulada.data.cuenta) return simulada.data;
  } catch {
    // Una copia ilegible o inaccesible no permite abrir el portal.
  }
  return null;
}

function guardarSesion(sesion: SesionV2 | null) {
  try {
    if (sesion?.cuenta) {
      const json = JSON.stringify(sesion);
      if (localStorage.getItem(claveLocal) !== json) localStorage.setItem(claveLocal, json);
    } else {
      localStorage.removeItem(claveLocal);
    }
  } catch {
    // La sesión en línea puede continuar con la cookie aunque el almacenamiento esté bloqueado.
  }
  try {
    if (sesion?.modo === 'simulado' && !sesion.cuenta) {
      localStorage.setItem(claveSimulada, JSON.stringify(sesion));
    } else {
      localStorage.removeItem(claveSimulada);
    }
  } catch {
    // El modo simulado conserva el estado actual en memoria.
  }
}

export function usarSesion(rolDeFixture: string) {
  const [sesion, actualizar] = useState<SesionV2 | null>();
  const turno = useRef(0);

  function establecer(valor: SesionV2 | null) {
    turno.current++;
    guardarSesion(valor);
    actualizar(valor);
  }

  useEffect(() => {
    const vida = new AbortController();
    async function verificar() {
      const actual = ++turno.current;
      let resultado = sesionSinRed();
      if (navigator.onLine) {
        try {
          const respuesta = await pedirSesion('', {
            headers: { 'X-Actor-Id': rolDeFixture },
            signal: AbortSignal.any([vida.signal, AbortSignal.timeout(8_000)]),
          });
          if (respuesta.ok) resultado = SesionV2Schema.parse(await respuesta.json());
          else if (respuesta.status === 401) resultado = null;
        } catch {
          // Un servidor fuera de alcance, o una respuesta que no es de Pilas, se trata como falta de red.
        }
      }
      if (vida.signal.aborted || actual !== turno.current) return;
      guardarSesion(resultado);
      actualizar(resultado);
    }
    const otraPestana = (evento: StorageEvent) => {
      if (evento.key === claveLocal || evento.key === null) void verificar();
    };
    const volver = () => {
      if (document.visibilityState === 'visible') void verificar();
    };
    void verificar();
    window.addEventListener('online', verificar);
    window.addEventListener('storage', otraPestana);
    document.addEventListener('visibilitychange', volver);
    const revision = window.setInterval(verificar, REVISION_MS);
    return () => {
      vida.abort();
      window.removeEventListener('online', verificar);
      window.removeEventListener('storage', otraPestana);
      document.removeEventListener('visibilitychange', volver);
      window.clearInterval(revision);
    };
  }, [rolDeFixture]);

  return { sesion, establecer };
}
