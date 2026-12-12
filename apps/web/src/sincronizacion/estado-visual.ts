import type { EstadoCola } from './transporte.js';

// Máquina de estados visual del indicador v4 (solo presentación): de la red, la cola y el envío en curso a uno
// de los estados de sincronización, y cuándo se dibuja el visto.
export type EstadoVisual = 'consultando' | 'al-dia' | 'sincronizando' | 'pendientes' | 'sin-senal' | 'con-avisos' | 'error';

export interface EntradaVisual {
  enLinea: boolean;
  cola?: EstadoCola;
  /** Hay un envío al servidor en curso con algo en la cola. */
  sincronizando: boolean;
  error?: string;
}

export function estadoVisual({ enLinea, cola, sincronizando, error }: EntradaVisual): EstadoVisual {
  if (error) return 'error';
  if (!enLinea) return 'sin-senal';
  if (!cola) return 'consultando';
  if (cola.estadoServidor === 'sin-contacto' || cola.estadoServidor === 'contexto-cambio' || cola.enRevision > 0) return 'error';
  if (cola.estadoServidor === 'respuesta-no-valida') return 'con-avisos';
  // Un envío en curso se ve aunque la cola ya esté vacía: el componente lo mantiene al menos 1,2 s.
  if (sincronizando) return 'sincronizando';
  if (cola.pendientes > 0) return 'pendientes';
  if (cola.estadoServidor === 'pendiente') return 'consultando';
  return 'al-dia';
}

export interface Visual {
  estado: EstadoVisual;
  /** Cuántas veces se ha dibujado el visto: cambia la key del trazo y reinicia su animación de ~400 ms. */
  dibujos: number;
}

export const VISUAL_INICIAL: Visual = { estado: 'consultando', dibujos: 0 };

// El visto se dibuja al quedar al día tras haber tenido algo pendiente, sin señal o en error; al montar o
// tras la primera consulta aparece quieto, porque no hubo nada que sincronizar.
export function siguienteVisual(previo: Visual, entrada: EntradaVisual): Visual {
  const estado = estadoVisual(entrada);
  if (estado === previo.estado) return previo;
  const dibujar = estado === 'al-dia' && previo.estado !== 'consultando';
  return { estado, dibujos: previo.dibujos + (dibujar ? 1 : 0) };
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
export const textoCapturasEnRevision = (n: number) => plural(n, 'captura en revisión', 'capturas en revisión');

export function describirEstado(estado: EstadoVisual, { cola, error }: EntradaVisual): {
  corto: string; completo?: string; detalle?: string; insignia?: number;
} {
  const pendientes = cola?.pendientes ?? 0;
  const insignia = pendientes > 0 ? pendientes : undefined;
  switch (estado) {
    case 'consultando': return { corto: 'Consultando', completo: 'Consultando la cola' };
    case 'al-dia': return { corto: 'Sincronizado' };
    case 'sincronizando': return { corto: 'Sincronizando', insignia };
    case 'pendientes': return { corto: plural(pendientes, 'pendiente', 'pendientes'), insignia };
    case 'sin-senal': return cola
      ? { corto: `Sin red · ${pendientes}`, completo: `Sin red · ${pendientes} en cola`, insignia }
      : { corto: 'Sin red' };
    case 'con-avisos': return {
      corto: 'Con avisos',
      completo: 'Sincronización con avisos',
      detalle: 'El servidor respondió, pero Pilas no pudo actualizar los cambios. Reintenta en unos segundos.',
      insignia,
    };
    case 'error': {
      if (!error && cola?.estadoServidor === 'sin-contacto') {
        return { corto: 'Sin respuesta', completo: 'Sin respuesta del servidor', insignia };
      }
      const motivo = error ? error.replace(/\.$/, '')
        : cola?.estadoServidor === 'contexto-cambio' ? 'La sesión cambió'
          : cola?.enRevision ? textoCapturasEnRevision(cola.enRevision) : 'Error de sincronización';
      return { corto: motivo, insignia };
    }
  }
}
