import { useEffect, useRef, useState } from 'react';
import { RespuestaAvisosSchema, type Aviso } from '../../../../packages/dominio/src/avisos/contrato.js';
import { SesionV2Schema, type SesionV2 } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import { useRolSimulado, type RolSimulado } from '../carcasa/rol-simulado.js';

const INTERVALO_MS = 15_000;
const PLAZO_PETICION_MS = 7_000;
const CLAVE_CERRADOS = 'pilas:avisos:cerrados';
const ningunaLectura: ReadonlySet<string> = new Set();
type Estado = 'cargando' | 'al-dia' | 'sin-red' | 'error';

export interface SenalFlujoAvisos {
  inicio: number;
  ultimoEvento?: { id: string };
}

interface Bandeja {
  rol: RolSimulado;
  clave: string;
  avisos: Aviso[];
  leidos: ReadonlySet<string>;
  conocidos: ReadonlySet<string>;
  cerrados: ReadonlySet<string>;
  emergentes: ReadonlySet<string>;
}

function leerIds(almacen: 'localStorage' | 'sessionStorage', clave: string): Set<string> {
  try {
    const valor: unknown = JSON.parse(window[almacen].getItem(clave) ?? '[]');
    return new Set(Array.isArray(valor) ? valor.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function claveLecturas({ servidorId, revisionPermisos, actor }: SesionV2) {
  return 'pilas:avisos:leidos:' + JSON.stringify([servidorId, revisionPermisos, actor.id, actor.rol]);
}

export function useAvisos(flujo?: SenalFlujoAvisos, intervencionVisible?: string) {
  const rol = useRolSimulado();
  const [estado, setEstado] = useState<Estado>('cargando');
  const [bandeja, setBandeja] = useState<Bandeja>();
  const vigente = bandeja?.rol === rol ? bandeja : undefined;
  const refrescar = useRef<() => void>(null);
  const inicioFlujo = flujo?.inicio ?? 0;
  const eventoFlujo = flujo?.ultimoEvento?.id;
  const tieneFlujo = flujo !== undefined;

  useEffect(() => {
    let sesion: SesionV2 | undefined;
    let solicitud: AbortController | undefined;
    let siguiente: number | undefined;
    let desmontado = false;
    let pendiente = false;

    function pausar() {
      window.clearTimeout(siguiente);
      solicitud?.abort();
      solicitud = undefined;
      pendiente = false;
    }

    async function consultar() {
      if (desmontado || solicitud || !navigator.onLine) return;
      const activa = new AbortController();
      solicitud = activa;
      const signal = AbortSignal.any([activa.signal, AbortSignal.timeout(PLAZO_PETICION_MS)]);
      const vigente = () => !desmontado && solicitud === activa && navigator.onLine;
      let error = false;

      try {
        if (!sesion) {
          const respuesta = await fetch('/api/v2/sesion', {
            headers: { 'X-Actor-Id': rol }, cache: 'no-store', signal,
          });
          if (!respuesta.ok) throw new Error('No se pudo consultar la sesión.');
          const recibida = SesionV2Schema.parse(await respuesta.json());
          if (recibida.actor.rol !== rol || recibida.actor.id !== rol) throw new Error('La sesión no corresponde al rol.');
          if (!vigente()) return;
          sesion = recibida;
        }

        const respuesta = await fetch('/api/v2/avisos?' + new URLSearchParams({ rol }), {
          headers: {
            'X-Actor-Id': sesion.actor.id, 'X-Servidor-Id': sesion.servidorId,
            'X-Revision-Permisos': sesion.revisionPermisos,
          },
          cache: 'no-store', signal,
        });
        if (!vigente()) return;
        if ([401, 403, 409].includes(respuesta.status)) {
          sesion = undefined;
          setBandeja(undefined);
        }
        if (!respuesta.ok || !sesion) throw new Error('No se pudieron cargar los avisos.');

        const { avisos } = RespuestaAvisosSchema.parse(await respuesta.json());
        if (!vigente()) return;
        const clave = claveLecturas(sesion);
        const leidosLocales = leerIds('localStorage', clave);
        const cerradosSesion = leerIds('sessionStorage', CLAVE_CERRADOS);
        setBandeja((bandejaAnterior) => {
          const anterior = bandejaAnterior?.clave === clave ? bandejaAnterior : undefined;
          const leidos = new Set([...leidosLocales, ...(anterior?.leidos ?? [])]);
          const cerrados = new Set([...cerradosSesion, ...(anterior?.cerrados ?? [])]);
          const emergentes = new Set(avisos.filter(({ id }) => anterior && !leidos.has(id) && !cerrados.has(id) && (
            anterior.emergentes.has(id) || !anterior.conocidos.has(id)
          )).map(({ id }) => id));
          const conocidos = new Set([...(anterior?.conocidos ?? []), ...avisos.map(({ id }) => id)]);
          return { rol, clave, avisos, leidos, conocidos, cerrados, emergentes };
        });
        setEstado('al-dia');
      } catch {
        error = true;
        if (vigente()) setEstado('error');
      } finally {
        if (vigente()) {
          solicitud = undefined;
          if (pendiente) {
            pendiente = false;
            void consultar();
          } else if (!tieneFlujo || error) {
            siguiente = window.setTimeout(() => void consultar(), INTERVALO_MS);
          }
        }
      }
    }

    function sinRed() {
      pausar();
      setEstado('sin-red');
    }

    function conRed() {
      window.clearTimeout(siguiente);
      void consultar();
    }

    // El flujo vuelve a consultar si un evento se confirmó mientras la vista cargaba.
    refrescar.current = () => {
      if (solicitud) pendiente = true;
      else conRed();
    };

    function actualizarLecturas({ key }: StorageEvent) {
      if (!key || !key.startsWith('pilas:avisos:leidos:')) return;
      const leidos = leerIds('localStorage', key);
      setBandeja((anterior) => anterior?.clave === key ? {
        ...anterior, leidos,
        emergentes: new Set([...anterior.emergentes].filter((id) => !leidos.has(id))),
      } : anterior);
    }

    window.addEventListener('offline', sinRed);
    window.addEventListener('online', conRed);
    window.addEventListener('storage', actualizarLecturas);
    if (navigator.onLine) {
      setEstado('cargando');
      conRed();
    } else {
      sinRed();
    }
    return () => {
      desmontado = true;
      pausar();
      refrescar.current = null;
      window.removeEventListener('offline', sinRed);
      window.removeEventListener('online', conRed);
      window.removeEventListener('storage', actualizarLecturas);
    };
  }, [rol, tieneFlujo]);

  useEffect(() => {
    if (inicioFlujo || eventoFlujo) refrescar.current?.();
  }, [inicioFlujo, eventoFlujo]);

  function marcarLeidos(ids: readonly string[]) {
    if (!vigente) return;
    const clave = vigente.clave;
    const leidos = new Set([...leerIds('localStorage', clave), ...vigente.leidos, ...ids]);
    try {
      localStorage.setItem(clave, JSON.stringify([...leidos]));
    } catch {
      // El modo privado o la cuota llena pueden impedir conservar la lectura tras recargar.
    }
    setBandeja((anterior) => anterior?.clave === clave ? {
      ...anterior, leidos,
      emergentes: new Set([...anterior.emergentes].filter((id) => !leidos.has(id))),
    } : anterior);
  }

  function cerrarEmergente(id: string) {
    const clave = vigente?.clave;
    if (!vigente?.emergentes.has(id)) return;
    const cerradosSesion = leerIds('sessionStorage', CLAVE_CERRADOS);
    cerradosSesion.add(id);
    try {
      sessionStorage.setItem(CLAVE_CERRADOS, JSON.stringify([...cerradosSesion]));
    } catch {
      // Aunque el almacenamiento esté bloqueado, el cierre se recuerda mientras siga abierta la vista.
    }
    setBandeja((anterior) => {
      if (!anterior || anterior.clave !== clave || !anterior.emergentes.has(id)) return anterior;
      const emergentes = new Set(anterior.emergentes);
      emergentes.delete(id);
      return { ...anterior, emergentes, cerrados: new Set([...anterior.cerrados, id]) };
    });
  }

  const avisos = vigente?.avisos ?? [];
  const candidatos = avisos.filter(({ id }) => vigente?.emergentes.has(id));
  const priorizados = [
    ...candidatos.filter(({ severidad }) => severidad === 'critica'),
    ...candidatos.filter(({ severidad }) => severidad !== 'critica'),
  ];
  const pendientes = priorizados.filter(({ intervencion }) => intervencion.id !== intervencionVisible);
  const siguienteEmergente = pendientes[0];
  const criticosEnDetalle = priorizados.filter(({ severidad, intervencion }) =>
    severidad === 'critica' && intervencion.id === intervencionVisible).slice(0, 3);

  return {
    avisos, estado, leidos: vigente?.leidos ?? ningunaLectura, siguienteEmergente,
    marcarLeidos, cerrarEmergente,
    anuncios: siguienteEmergente ? [siguienteEmergente, ...criticosEnDetalle] : criticosEnDetalle,
  };
}
