import type { Noche } from '@compufest/dominio';
import {
  alcanceSinRed, claveEmpresa, guardarCopia, leerCopia, leerSesion, pedirNoche, SesionRechazada, SinConexion, type ContextoLectura,
} from '../trabajos/fuente.js';
import type { Rol } from '../trabajos/modelo.js';

export interface NocheApi extends Noche {
  origenVentana: 'configuracion' | 'consulta';
  corteSeq: string;
  generadoEn: string;
  sintetico: boolean;
}

export type Lectura =
  | { estado: 'cargando' }
  | { estado: 'lista'; noche: NocheApi; origen: 'servidor' | 'dispositivo'; guardadaEn?: string; alcance: ContextoLectura }
  | { estado: 'error'; mensaje: string; recuperable: boolean };

/**
 * Forma mínima que la pantalla necesita para dibujar sin romperse. Rechaza respuestas parciales (otras pantallas
 * simulan `/api/noche` con menos campos) y copias guardadas por versiones anteriores, sin extremos que constan.
 */
export function esNoche(valor: unknown): valor is NocheApi {
  if (!valor || typeof valor !== 'object') return false;
  const candidata = valor as Partial<NocheApi>;
  const textos = [candidata.fecha, candidata.ejeDesde, candidata.ejeHasta, candidata.cierre, candidata.apertura];
  return textos.every((texto) => typeof texto === 'string')
    && Array.isArray(candidata.noches) && Array.isArray(candidata.zonas) && Array.isArray(candidata.empresas)
    && typeof candidata.resumen === 'object' && candidata.resumen !== null
    && Array.isArray(candidata.trabajos) && candidata.trabajos.every((trabajo) => typeof trabajo?.conflictosOcultos === 'number')
    && Array.isArray(candidata.conflictos) && candidata.conflictos.every((conflicto) => Array.isArray(conflicto?.reglas)
      && typeof conflicto.desdeConsta === 'boolean' && typeof conflicto.hastaConsta === 'boolean');
}

async function mensajeDelServidor(respuesta: Response): Promise<string> {
  const generico = 'El servidor no pudo responder. Reintenta en unos segundos.';
  if (respuesta.status >= 500) {
    await respuesta.body?.cancel().catch(() => undefined);
    return generico;
  }
  try {
    const cuerpo = await respuesta.json() as { error?: { mensaje?: string; detalles?: { campos?: Array<{ mensaje?: string }> } } };
    return cuerpo.error?.detalles?.campos?.[0]?.mensaje ?? cuerpo.error?.mensaje ?? 'No se pudo abrir esta noche.';
  } catch {
    return 'No se pudo abrir esta noche.';
  }
}

async function leerGuardada(alcance: ContextoLectura, consulta: string): Promise<Lectura | undefined> {
  const copia = await leerCopia(alcance, 'noche', consulta, esNoche);
  if (copia) return { estado: 'lista', noche: copia.valor, origen: 'dispositivo', guardadaEn: copia.guardadaEn, alcance };
}

/** La copia sin red corresponde a la misma consulta y a la última sesión cuya lectura fue confirmada. */
export async function leerNoche(consulta: string, rol: Rol, senal: AbortSignal): Promise<Lectura> {
  let alcance: ContextoLectura | undefined;
  try {
    const sesion = await leerSesion(rol, senal);
    alcance = sesion.alcance;
    const respuesta = await pedirNoche(consulta, sesion, senal);
    if (!respuesta.ok) {
      const recuperable = respuesta.status >= 500;
      const mensaje = await mensajeDelServidor(respuesta);
      const guardada = recuperable ? await leerGuardada(alcance, consulta) : undefined;
      return guardada ?? { estado: 'error', mensaje, recuperable };
    }
    const cuerpo: unknown = await respuesta.json();
    if (esNoche(cuerpo)) {
      const { empresa: propia } = alcance;
      if (alcance.rol === 'mantenedor' && [...cuerpo.empresas, ...cuerpo.trabajos.map(({ empresa }) => empresa)]
        .some((empresa) => typeof empresa !== 'string' || claveEmpresa(empresa) !== propia)) {
        return { estado: 'error', mensaje: 'La noche incluye trabajos fuera del ámbito de esta sesión.', recuperable: true };
      }
      senal.throwIfAborted();
      await guardarCopia(alcance, 'noche', consulta, cuerpo, 'servidor');
      return { estado: 'lista', noche: cuerpo, origen: 'servidor', alcance };
    }
    return { estado: 'error', mensaje: 'El servidor envió una noche incompleta. Vuelve a cargarla.', recuperable: true };
  } catch (error) {
    if (senal.aborted) throw error;
    if (error instanceof SesionRechazada) return { estado: 'error', mensaje: error.message, recuperable: true };
    if (error instanceof SinConexion) {
      alcance ??= await alcanceSinRed(rol);
      const guardada = alcance && await leerGuardada(alcance, consulta);
      return guardada ?? { estado: 'error', mensaje: 'Sin conexión con el servidor. Este dispositivo aún no tiene una copia de esta noche.', recuperable: true };
    }
    return { estado: 'error', mensaje: 'No se pudo leer la noche. Vuelve a intentarlo en unos segundos.', recuperable: true };
  }
}
