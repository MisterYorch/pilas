import {
  BusquedaAsistenteSchema, EntregaAsistenteSchema, IndicadoresAsistenteSchema, LIMITE_BUSQUEDA, NocheAsistenteSchema,
  ejecutarOrden, identificadoresConsulta, normalizarOrden,
  type BusquedaAsistente, type FuentesAsistente, type Lectura, type PasoAsistente, type ResultadoAsistente,
} from '../../../../packages/dominio/src/asistente/index.js';
import { RespuestaBusquedaSchema } from '../../../../packages/dominio/src/busqueda/contrato.js';
import type { RolSimulado } from '../carcasa/rol-simulado.js';
import { abrirBaseLocal } from '../datos/base-local.js';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

type Esquema<T> = { safeParse(valor: unknown): { success: true; data: T } | { success: false } };
type Copia = { dato: unknown; guardadaEn: string };
type Sesion = { servidorId: string; revisionPermisos: string };

class FuenteNoDisponible extends Error {}
class RutaPendiente extends Error {}

function mensajeHttp(estado: number): Error {
  if (estado === 401 || estado === 403) return new Error('Tu rol no tiene acceso a esta fuente.');
  if (estado === 409) return new Error('La sesión cambió. Vuelve a ejecutar la orden.');
  if (estado === 404) return new Error('La fuente no encontró este dato.');
  if (estado === 501) return new RutaPendiente('Esta fuente aún está pendiente de integración.');
  return new Error(`La fuente respondió con código ${estado}. Vuelve a intentar la consulta.`);
}

async function leerCopia(clave: string): Promise<Copia | undefined> {
  try {
    const dato = await (await abrirBaseLocal()).get('offline', clave);
    if (dato && typeof dato === 'object' && 'dato' in dato && 'guardadaEn' in dato
      && typeof dato.guardadaEn === 'string' && Number.isFinite(Date.parse(dato.guardadaEn))) {
      return { dato: dato.dato, guardadaEn: dato.guardadaEn };
    }
  } catch { /* La consulta en línea sigue disponible. */ }
}

async function guardarCopia(clave: string, dato: unknown): Promise<void> {
  try {
    await (await abrirBaseLocal()).put('offline', { dato, guardadaEn: new Date().toISOString() }, clave);
  } catch { /* Una cuota local agotada no invalida una lectura confirmada. */ }
}

async function borrarCopia(clave: string): Promise<void> {
  try {
    await (await abrirBaseLocal()).delete('offline', clave);
  } catch { /* Puede que el almacenamiento local no esté disponible. */ }
}

function esSesion(valor: unknown): valor is Sesion {
  return !!valor && typeof valor === 'object'
    && 'servidorId' in valor && typeof valor.servidorId === 'string' && !!valor.servidorId
    && 'revisionPermisos' in valor && typeof valor.revisionPermisos === 'string' && !!valor.revisionPermisos;
}

/** Consulta el índice como el rol activo, sin ejecutar órdenes ni guardar la pregunta. */
export async function consultarPilas(pregunta: string, { rol, senal, alCambiar }: {
  rol: RolSimulado; senal: AbortSignal; alCambiar?: (pasos: readonly PasoAsistente[]) => void;
}): Promise<ResultadoAsistente> {
  senal.throwIfAborted();
  const texto = pregunta.trim();
  if (!texto || texto.length > LIMITE_BUSQUEDA) {
    const pasos: PasoAsistente[] = [{ rotulo: 'Validar pregunta', estado: 'fallo',
      detalle: texto ? `Acorta la pregunta a ${LIMITE_BUSQUEDA} caracteres.` : 'Escribe una pregunta.' }];
    alCambiar?.(pasos);
    return { pasos };
  }
  return ejecutarOrden({ tipo: 'consulta', texto }, crearFuentesAsistente(rol, senal), alCambiar, senal);
}

export function crearFuentesAsistente(rol: RolSimulado, senal: AbortSignal, fecha?: string): FuentesAsistente {
  const base = { 'X-Actor-Id': rol };
  const claveSesion = `asistente:v1:${rol}:sesion`;
  let sesion: Promise<Sesion | null> | undefined;
  const consultar = (ruta: string, headers: HeadersInit = base) =>
    fetch(ruta, { headers, signal: AbortSignal.any([senal, AbortSignal.timeout(12_000)]), cache: 'no-store', redirect: 'error' }).catch(() => {
      senal.throwIfAborted();
      throw new FuenteNoDisponible('La fuente no respondió. Comprueba que el servidor local esté disponible.');
    });

  async function leerSesion(): Promise<Sesion | null> {
    let respuesta: Response;
    try {
      respuesta = await consultar('/api/v2/sesion');
    } catch (fallo) {
      if (!(fallo instanceof FuenteNoDisponible)) throw fallo;
      const copia = await leerCopia(claveSesion);
      if (esSesion(copia?.dato)) return copia.dato;
      throw fallo;
    }

    if (!respuesta.ok) {
      await borrarCopia(claveSesion);
      if (respuesta.status === 501 || respuesta.status === 404) return null;
      throw mensajeHttp(respuesta.status);
    }

    const cuerpo: unknown = await respuesta.json();
    if (!esSesion(cuerpo)) {
      await borrarCopia(claveSesion);
      throw new Error('La fuente no devolvió una sesión válida.');
    }
    await guardarCopia(claveSesion, { servidorId: cuerpo.servidorId, revisionPermisos: cuerpo.revisionPermisos });
    return cuerpo;
  }

  async function contexto(requerido: boolean) {
    sesion ??= leerSesion();
    const actual = await sesion;
    if (!actual && requerido) throw new RutaPendiente('La sesión del registro común aún está pendiente de integración.');
    return actual ? {
      cabeceras: {
        ...base,
        'X-Servidor-Id': actual.servidorId,
        'X-Revision-Permisos': actual.revisionPermisos,
      },
      alcance: JSON.stringify([actual.servidorId, actual.revisionPermisos]),
    } : { cabeceras: base, alcance: 'legado' };
  }

  async function obtener<T>(
    ruta: string, esquema: Esquema<T>, cabeceras: HeadersInit, alcance: string, opcional = false,
  ): Promise<Lectura<T>> {
    const clave = `asistente:v1:${rol}:${alcance}:${ruta}`;
    let respuesta: Response;
    try {
      respuesta = await consultar(ruta, cabeceras);
    } catch (fallo) {
      if (!(fallo instanceof FuenteNoDisponible)) throw fallo;
      const copia = await leerCopia(clave);
      const validado = esquema.safeParse(copia?.dato);
      if (copia && validado.success) return { dato: validado.data, origen: 'guardada', guardadaEn: copia.guardadaEn };
      throw fallo;
    }

    if (!respuesta.ok) {
      if ([401, 403, 404, 409].includes(respuesta.status)) await borrarCopia(clave);
      if (respuesta.status === 409 || respuesta.status === 401) await borrarCopia(claveSesion);
      if (opcional && respuesta.status === 404) throw new RutaPendiente('Esta fuente aún está pendiente de integración.');
      throw mensajeHttp(respuesta.status);
    }

    const validado = esquema.safeParse(await respuesta.json().catch(() => null));
    if (!validado.success) throw new Error('La fuente devolvió un formato que la guía no reconoce.');
    senal.throwIfAborted();
    await guardarCopia(clave, validado.data);
    return { dato: validado.data, origen: 'servidor' };
  }

  function noche() {
    const query = new URLSearchParams({ confianza: 'baja', ...(fecha ? { fecha } : {}) });
    return obtener(`/api/noche?${query}`, NocheAsistenteSchema, { 'X-Rol-Simulado': rol }, 'planificacion');
  }

  function exigirSupervisor() {
    if (rol !== 'supervisor') throw new Error('Consulta el cumplimiento con el rol Supervisor.');
  }

  async function buscar(texto: string, origen?: 'indice'): Promise<Lectura<BusquedaAsistente>> {
    const codigos = identificadoresConsulta(texto);
    // Un código no debe perderse por el recorte inicial a tres resultados semánticos.
    const limite = codigos.length ? '50' : origen === 'indice' ? '3' : '8';
    const query = new URLSearchParams({ q: codigos.length ? codigos.join(' ') : texto, limite });
    const rutaBusqueda = `/api/busqueda?${query}`;
    if (origen === 'indice') {
      // Las preguntas libres y sus respuestas viven en la memoria de la guía.
      const respuesta = await consultar(rutaBusqueda);
      if (!respuesta.ok) throw mensajeHttp(respuesta.status);
      const validado = RespuestaBusquedaSchema.safeParse(await respuesta.json().catch(() => null));
      if (!validado.success) throw new Error('El índice local devolvió un formato que la guía no reconoce.');
      return { dato: validado.data, origen: 'servidor' };
    }
    try {
      const ctx = await contexto(false);
      return await obtener(rutaBusqueda, BusquedaAsistenteSchema, ctx.cabeceras, ctx.alcance, true);
    } catch (fallo) {
      if (!(fallo instanceof RutaPendiente || fallo instanceof FuenteNoDisponible)) throw fallo;
      if (rol === 'mantenedor') throw new Error('El índice de tu empresa no está disponible. Vuelve a intentar la búsqueda con conexión.', { cause: fallo });
      // El doble usa el alcance que comparten el índice y Noche para Supervisor y Operador.
      const lectura = await noche();
      const terminos = normalizarOrden(texto).split(' ');
      const zonas = new Map(lectura.dato.zonas.map(({ codigo, nombre }) => [codigo, nombre]));
      const resultados = lectura.dato.trabajos.filter(({ id, orden, numeroIot, numeroOrden, descripcion, zona }) => {
        if (codigos.length) {
          const claves = identificadoresConsulta([id, orden, numeroIot, numeroOrden].filter(Boolean).join(' '));
          return codigos.some((codigo) => claves.includes(codigo));
        }
        const documento = normalizarOrden([orden, descripcion, zona, zonas.get(zona)].join(' '));
        return terminos.every((termino) => documento.includes(termino));
      }).slice(0, 8).map(({ id, orden, numeroIot, numeroOrden, descripcion }) => ({
        id: orden, titulo: descripcion, intervencionId: id, noche: lectura.dato.fecha,
        referencia: [...new Set([numeroIot, numeroOrden].filter(Boolean)), `Plan de la noche ${lectura.dato.fecha} · corte ${lectura.dato.corteSeq}`].join(' · '),
      }));
      return { ...lectura, dato: { modo: 'lexico', resultados } };
    }
  }

  return {
    noche,
    buscar,
    ahora: Date.now,
    async indicadores(periodo) {
      exigirSupervisor();
      const ctx = await contexto(true);
      return obtener(`/api/v2/indicadores?${new URLSearchParams(periodo)}`, IndicadoresAsistenteSchema, ctx.cabeceras, ctx.alcance);
    },
    async entrega(id) {
      const ctx = await contexto(false).catch((fallo: unknown) => {
        if (!(fallo instanceof FuenteNoDisponible)) throw fallo;
        return { cabeceras: base, alcance: 'legado' };
      });
      const query = new URLSearchParams({ rol });
      return obtener(`/api/entrega/${encodeURIComponent(id)}?${query}`, EntregaAsistenteSchema, ctx.cabeceras, ctx.alcance);
    },
    async exportar(periodo, corte) {
      exigirSupervisor();
      const { cabeceras } = await contexto(true);
      const query = new URLSearchParams({ ...periodo, corte });
      const respuesta = await consultar(`/api/v2/exportar?${query}`, cabeceras);
      if (!respuesta.ok) throw mensajeHttp(respuesta.status);
      const archivo = await respuesta.blob();
      if (archivo.type !== MIME_XLSX || !archivo.size) throw new Error('La fuente no entregó un archivo Excel válido.');
      senal.throwIfAborted();
      const url = URL.createObjectURL(archivo);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = 'ventana-segura.xlsx';
      enlace.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
}
