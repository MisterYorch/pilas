/**
 * TABLERO-INICIO (TMP-156): última carga del reporte semanal para la cabecera del Tablero del Supervisor.
 * Lee `GET /api/v2/tablero/ultima-carga`. Sin red o sin respuesta válida no muestra nada: el botón Importar sigue ahí.
 */
import { useEffect, useState } from 'react';
import {
  RespuestaUltimaCargaSchema, type RespuestaUltimaCarga,
} from '../../../../../packages/dominio/src/tablero/contrato.js';
import { leerSesion } from './fuente.js';
import type { Rol } from './modelo.js';

export type { CargaTablero } from '../../../../../packages/dominio/src/tablero/contrato.js';

export function usarUltimaCarga(rol: Rol, importacion: string | null = null, activa = true): RespuestaUltimaCarga | null {
  const clave = `${rol}:${importacion ?? ''}`;
  const [resultado, setResultado] = useState<{ clave: string; respuesta: RespuestaUltimaCarga | null }>();
  useEffect(() => {
    if (rol !== 'supervisor' || !activa) return;
    const control = new AbortController();
    (async () => {
      const sesion = await leerSesion(rol, control.signal);
      const consulta = importacion ? `?${new URLSearchParams({ importacion })}` : '';
      const respuesta = await fetch(`/api/v2/tablero/ultima-carga${consulta}`, {
        headers: sesion.cabeceras, signal: control.signal, cache: 'no-store',
      });
      if (!respuesta.ok) throw new Error(`La última carga respondió ${respuesta.status}.`);
      return RespuestaUltimaCargaSchema.parse(await respuesta.json());
    })().then(
      (respuesta) => { if (!control.signal.aborted) setResultado({ clave, respuesta }); },
      () => { if (!control.signal.aborted) setResultado({ clave, respuesta: null }); },
    );
    return () => control.abort();
  }, [rol, importacion, activa, clave]);
  return rol === 'supervisor' && activa && resultado?.clave === clave ? resultado.respuesta : null;
}

const DIA = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', timeZone: 'America/Guayaquil' });
const DIA_CIVIL = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const civil = (fecha: string) => DIA_CIVIL.format(new Date(`${fecha}T12:00:00Z`)).replace('.', '');

/** «10 dic» de la fecha de carga en Guayaquil. */
export function diaDeCarga(aplicadoEn: string): string {
  return DIA.format(new Date(aplicadoEn)).replace('.', '');
}

/** Período de noches: «14 dic» o «del 14 al 20 dic». `hasta` es exclusivo, como en el tablero. */
export function periodoDeCarga(desde: string, hasta: string): string {
  const ultima = new Date(Date.parse(`${hasta}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  if (ultima === desde) return civil(desde);
  const inicio = desde.slice(0, 7) === ultima.slice(0, 7) ? Number(desde.slice(-2)) : civil(desde);
  return `del ${inicio} al ${civil(ultima)}`;
}

/** r4 P1-1: el resumen de la cabecera siempre cuenta, también con una sola empresa. */
export function cuentaDeEmpresas(cantidad: number): string {
  return cantidad === 1 ? '1 empresa' : `${cantidad} empresas`;
}
