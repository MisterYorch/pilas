import { useEffect, useState } from 'react';
import { RespuestaBusquedaSchema, type DocumentoBusqueda, type RespuestaBusqueda } from '../../../../../packages/dominio/src/busqueda/contrato.js';

export const nombresTipo: Record<DocumentoBusqueda['tipo'], string> = {
  actividad: 'Actividad', checklist: 'Ítem de checklist', intervencion: 'Intervención',
  falla: 'Falla', incidente: 'Incidente', regla: 'Regla operativa', hallazgo: 'Hallazgo de inspección',
};
export const modosBusqueda: Record<RespuestaBusqueda['modo'], string> = {
  semantico: 'Búsqueda por significado · modelo local',
  lexico: 'Búsqueda por palabras (BM25)',
};

type Lectura =
  | { estado: 'cargando' }
  | { estado: 'error' }
  | { estado: 'ausente' }
  | { estado: 'lista'; datos: RespuestaBusqueda };

async function consultar(url: string, actor: string, signal: AbortSignal) {
  const respuesta = await fetch(url, { headers: { 'X-Actor-Id': actor }, cache: 'no-store', signal });
  if (respuesta.status === 404 && url.startsWith('/api/busqueda/parecidos/')) return undefined;
  if (!respuesta.ok) throw new Error('Consulta de búsqueda fallida.');
  return RespuestaBusquedaSchema.parse(await respuesta.json());
}

async function leer(url: string | readonly string[], actor: string, signal: AbortSignal): Promise<Lectura> {
  if (typeof url === 'string') {
    const datos = await consultar(url, actor, signal);
    return datos ? { estado: 'lista', datos } : { estado: 'ausente' };
  }

  const grupos = await Promise.all(url.map(async (ruta) => {
    const datos = await consultar(ruta, actor, signal);
    if (!datos) throw new Error('Grupo de búsqueda no disponible.');
    return datos;
  }));
  return {
    estado: 'lista',
    datos: {
      modo: grupos.every(({ modo }) => modo === 'semantico') ? 'semantico' : 'lexico',
      parcial: grupos.some(({ parcial }) => parcial) ? true : undefined,
      resultados: grupos.flatMap(({ resultados }) => resultados),
    },
  };
}

export function usarResultadosBusqueda(url: string | readonly string[] | undefined, actor: string, demora = 0) {
  const [intento, repetir] = useState(0);
  const clave = JSON.stringify([url, actor, intento]);
  const [lectura, setLectura] = useState<{ clave: string; resultado: Lectura }>();
  useEffect(() => {
    if (!url) return;
    const control = new AbortController();
    const tarea = window.setTimeout(async () => {
      try {
        const resultado = await leer(url, actor, control.signal);
        if (!control.signal.aborted) setLectura({ clave, resultado });
      } catch {
        if (!control.signal.aborted) setLectura({ clave, resultado: { estado: 'error' } });
      }
    }, demora);
    return () => {
      window.clearTimeout(tarea);
      control.abort();
    };
  }, [actor, clave, demora, url]);
  return {
    resultado: lectura?.clave === clave ? lectura.resultado : { estado: 'cargando' } as const,
    reintentar: () => repetir((previo) => previo + 1),
  };
}
