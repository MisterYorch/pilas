import type { ReactNode } from 'react';
import { Icono } from './iconos';
import { NOMBRE_ESTADO, NOMBRE_PRIORIDAD, type Estado, type Prioridad, type TrabajoTablero } from './modelo';

const GYE = 'America/Guayaquil';
const formatoHora = new Intl.DateTimeFormat('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: GYE });
const formatoDia = new Intl.DateTimeFormat('es-EC', { weekday: 'short', day: 'numeric', month: 'short', timeZone: GYE });

export const hora = (iso: string) => formatoHora.format(new Date(iso));
export const dia = (iso: string) => formatoDia.format(new Date(iso));

export function franja(trabajo: Pick<TrabajoTablero, 'inicio' | 'fin'>): string | null {
  if (!trabajo.inicio) return null;
  return trabajo.fin ? `${hora(trabajo.inicio)}–${hora(trabajo.fin)}` : `${hora(trabajo.inicio)}–?`;
}

/** Hace cuánto, en palabras cortas («hace 5 min», «hace 2 h», «ayer»). */
export function haceCuanto(iso: string, ahora = Date.now()): string {
  const minutos = Math.max(0, Math.round((ahora - Date.parse(iso)) / 60_000));
  if (minutos < 1) return 'ahora';
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.round(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.round(horas / 24);
  return dias === 1 ? 'ayer' : `hace ${dias} días`;
}

/**
 * Glifo de prioridad (ESPEC-TABLERO §2): octágono de aviso en «Crítica»; barras de señal 3, 2 y 1 en alta,
 * media y baja, con las apagadas al 36 %; tres rayas cortas sin prioridad. Siempre acompañado de la palabra.
 */
export function FormaPrioridad({ prioridad }: { prioridad: Prioridad | null }) {
  if (prioridad === 'critica') return <Icono.critico className="tb-forma" data-prioridad="critica" weight="fill" />;
  const activas = prioridad === 'alta' ? 3 : prioridad === 'media' ? 2 : prioridad === 'baja' ? 1 : 0;
  return (
    <svg className="tb-forma" data-prioridad={prioridad ?? 'sin'} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {prioridad === null
        ? [3.5, 8, 12.5].map((x) => <rect key={x} x={x - 1.25} y="7.25" width="2.5" height="1.5" rx="0.75" />)
        : [[2, 9, 5], [6.5, 6, 8], [11, 3, 11]].map(([x, y, alto], indice) => (
          <rect key={x} x={x} y={y} width="3" height={alto} rx="1" data-activa={indice < activas || undefined} />
        ))}
    </svg>
  );
}

export function Prioridad({ prioridad, compacta = false }: { prioridad: Prioridad | null; compacta?: boolean }) {
  const texto = prioridad ? NOMBRE_PRIORIDAD[prioridad] : 'Sin prioridad';
  return (
    <span className="tb-prioridad" data-prioridad={prioridad ?? 'sin'}>
      <FormaPrioridad prioridad={prioridad} />
      <span className={compacta ? 'visualmente-oculto' : undefined}>{texto}</span>
    </span>
  );
}

/**
 * Glifo de estado (ESPEC-TABLERO §2): aro discontinuo (planificada), aro con medio disco (en curso), aro con
 * el disco casi lleno (entregada, recibida y verificada, cada una algo más), disco con visto (aprobada) y disco con aspa (cancelada).
 */
export function IconoEstado({ estado }: { estado: Estado }) {
  const relleno = { planificada: 0, en_curso: 0.5, entregada: 0.62, recibida: 0.75, verificada: 0.88, aprobada: 1, cancelada: 1 }[estado];
  const angulo = relleno * 2 * Math.PI;
  const punto = (radio: number) => `${8 + radio * Math.sin(angulo)} ${8 - radio * Math.cos(angulo)}`;
  return (
    <svg className="tb-icono-estado" data-estado={estado} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="6" className="tb-icono-estado-anillo" strokeDasharray={estado === 'planificada' ? '2.4 2' : undefined} />
      {relleno > 0 && relleno < 1 ? (
        <path className="tb-icono-estado-avance" d={`M8 8V4.2A3.8 3.8 0 ${relleno > 0.5 ? 1 : 0} 1 ${punto(3.8)}Z`} />
      ) : null}
      {estado === 'aprobada' ? <path className="tb-icono-estado-visto" d="M5.4 8.2l1.8 1.8 3.4-3.6" /> : null}
      {estado === 'cancelada' ? <path className="tb-icono-estado-aspa" d="M6 6l4 4M10 6l-4 4" /> : null}
    </svg>
  );
}

export function EstadoChip({ estado }: { estado: Estado }) {
  return (
    <span className="tb-chip tb-chip-estado" data-estado={estado}>
      <IconoEstado estado={estado} />
      {NOMBRE_ESTADO[estado]}
    </span>
  );
}

const NOMBRE_ETIQUETA: Record<string, string> = {
  conflicto: 'conflicto',
  'hallazgo-critico': 'hallazgo crítico',
  'dato-pendiente': 'dato pendiente',
  'riesgo-alta': 'riesgo alto',
  'riesgo-media': 'riesgo medio',
  'riesgo-baja': 'riesgo bajo',
};

/** Tono suave de la etiqueta; el color nunca va solo, siempre con su palabra. */
function tonoEtiqueta(etiqueta: string): string {
  if (etiqueta === 'conflicto' || etiqueta === 'hallazgo-critico' || etiqueta === 'riesgo-alta') return 'peligro';
  if (etiqueta === 'dato-pendiente' || etiqueta === 'riesgo-media') return 'ambar';
  if (etiqueta === 'riesgo-baja') return 'positivo';
  return 'neutro';
}

export function Etiqueta({ etiqueta }: { etiqueta: string }) {
  return (
    <span className="tb-chip tb-etiqueta" data-tono={tonoEtiqueta(etiqueta)}>
      <span className="tb-punto" aria-hidden="true" />
      {NOMBRE_ETIQUETA[etiqueta] ?? etiqueta}
    </span>
  );
}

/** Etiquetas visibles con «+N» para las que no caben; las de aviso ya salen como aviso propio. */
export function Etiquetas({ etiquetas, maximo = 2 }: { etiquetas: readonly string[]; maximo?: number }) {
  const propias = etiquetas.filter((etiqueta) => etiqueta !== 'conflicto' && etiqueta !== 'hallazgo-critico');
  if (!propias.length) return null;
  const visibles = propias.slice(0, maximo);
  const resto = propias.length - visibles.length;
  return (
    <span className="tb-etiquetas">
      {visibles.map((etiqueta) => <Etiqueta key={etiqueta} etiqueta={etiqueta} />)}
      {resto > 0 ? <span className="tb-chip tb-mas" title={propias.slice(maximo).join(', ')}>+{resto}<span className="visualmente-oculto"> etiquetas más</span></span> : null}
    </span>
  );
}

export function Hora({ trabajo }: { trabajo: Pick<TrabajoTablero, 'inicio' | 'fin' | 'horaConsta'> }) {
  const texto = franja(trabajo);
  return texto && trabajo.horaConsta
    ? <span className="tb-hora">{texto}</span>
    : <span className="tb-hora tb-hora-no-consta">{texto ? `${texto} · supuesta` : 'hora no consta'}</span>;
}

/** Aviso de conflicto o de hallazgo crítico: octágono o triángulo con palabra, en peligro o ámbar suave. */
export function Avisos({ trabajo }: { trabajo: TrabajoTablero }) {
  const avisos: ReactNode[] = [];
  if (trabajo.criticosAbiertos > 0) {
    avisos.push(
      <span key="critico" className="tb-chip tb-aviso" data-tono="peligro">
        <Icono.critico weight="fill" />
        {trabajo.criticosAbiertos === 1 ? 'Hallazgo crítico' : `${trabajo.criticosAbiertos} hallazgos críticos`}
      </span>,
    );
  }
  const severidades = [
    { clave: 'bloquea', singular: 'bloquea', plural: 'bloqueos' },
    { clave: 'alerta', singular: 'alerta', plural: 'alertas' },
    { clave: 'por-confirmar', singular: 'por confirmar', plural: 'por confirmar' },
  ] as const;
  for (const { clave, singular, plural } of severidades) {
    const reglas = trabajo.conflictos.filter(({ severidad }) => severidad === clave);
    if (!reglas.length) continue;
    const bloquea = clave === 'bloquea';
    avisos.push(
      <span key={clave} className="tb-chip tb-aviso" data-tono={bloquea ? 'peligro' : 'ambar'}>
        {bloquea ? <Icono.critico weight="fill" /> : <span className="tb-punto" aria-hidden="true" />}
        {reglas.length === 1 ? `${reglas[0]!.codigo} ${singular}` : `${reglas.length} ${plural}`}
      </span>,
    );
  }
  return avisos.length ? <span className="tb-avisos">{avisos}</span> : null;
}

/**
 * Empresa responsable, escrita. CRITICA-UX P3-1: sin placa de iniciales (11 px y ambiguas: «E» valía para Energía
 * y para Estaciones); el nombre completo ya lo dice.
 */
export function Responsable({ empresa, cuadrilla }: { empresa: string; cuadrilla?: string | null }) {
  return (
    <span className="tb-responsable">
      <span className="tb-responsable-nombre">{empresa}{cuadrilla ? ` · ${cuadrilla}` : ''}</span>
    </span>
  );
}
