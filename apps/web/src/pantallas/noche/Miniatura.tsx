import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type Ref } from 'react';
import { Button } from '@ui-sdk/react/button';
import type { ConflictoNoche, TrabajoNoche } from '@compufest/dominio';
import { encuadreEnMinimapa, origenDesdeMinimapa, type Encuadre, type Punto } from './encuadre';
import { AVANCE_MONO_EM, hora, instante, type Escala, type FilaZona, type MarcaHora } from './geometria';
import { rotuloDeZona } from './estaciones';
import { Icono } from './iconos';
import { tonoDeTrabajo } from './piezas';

export interface DatosMinimapa {
  escala: Escala;
  marcas: readonly MarcaHora[];
  filas: readonly FilaZona[];
  trabajos: readonly TrabajoNoche[];
  conflictos: readonly ConflictoNoche[];
  conflictosDe: ReadonlyMap<string, ConflictoNoche[]>;
  cierre: string;
  apertura: string;
  elegido?: string;
  onSeleccionar: (codigo: string) => void;
}

interface Props {
  datos: DatosMinimapa;
  encuadre: Encuadre;
  region: Ref<HTMLDivElement>;
  medir: () => Encuadre;
  desplazar: (origen: Punto) => void;
  alPulsar: (evento: KeyboardEvent) => void;
  irAConflicto: (codigo: string) => void;
}

function zonaVisible(filas: readonly FilaZona[], encuadre: Encuadre): string {
  const arriba = encuadre.origen.y;
  const abajo = arriba + encuadre.visible.y;
  const primera = filas.find((fila) => fila.arriba + fila.alto > arriba);
  const siguiente = filas.findIndex((fila) => fila.arriba >= abajo);
  const ultima = siguiente === -1 ? filas.at(-1) : filas[siguiente - 1];
  if (!primera || !ultima) return '';
  const desde = rotuloDeZona(primera.zona).corto;
  return primera === ultima ? desde : `${desde} a ${rotuloDeZona(ultima.zona).corto}`;
}

function horaEn(escala: Escala, posicion: number): string {
  const ms = escala.desde + posicion * (escala.hasta - escala.desde);
  return hora(new Date(Math.round(ms / 60_000) * 60_000).toISOString());
}

function tramoEnPista(escala: Escala, desde: string, hasta: string, altura: number) {
  return `M${escala.x(instante(desde)).toFixed(2)} ${altura}H${escala.x(instante(hasta)).toFixed(2)}`;
}

const Marcadores = memo(function Marcadores({ choques, elegido, irAConflicto }: {
  choques: readonly ConflictoNoche[];
  elegido?: string;
  irAConflicto: (codigo: string) => void;
}) {
  return (
    <div className="unifilar-mini-conflictos">
      {choques.map((choque) => (
        <Button
          key={choque.clave}
          className="unifilar-mini-choque noche-dato"
          data-severidad={choque.severidad}
          data-decision={choque.decision}
          aria-label={`${choque.codigo}: ${choque.frase}`}
          aria-pressed={choque.codigo === elegido}
          title={`${choque.codigo} · ${hora(choque.desde)}–${hora(choque.hasta)}`}
          onClick={() => irAConflicto(choque.codigo)}
        >
          <Icono nombre={choque.decision === 'indeterminado' ? 'pendiente' : 'conflicto'} />
          {choque.codigo}
        </Button>
      ))}
    </div>
  );
});

export function Miniatura({ datos, encuadre, region, medir, desplazar, alPulsar, irAConflicto }: Props) {
  const { escala, marcas, filas, trabajos, conflictos, conflictosDe, cierre, apertura, elegido } = datos;
  const pista = useRef<HTMLDivElement>(null);
  const arrastre = useRef<{ id: number; ancla: number } | undefined>(undefined);
  const [espacioHoras, setEspacioHoras] = useState(1);
  const marco = encuadreEnMinimapa(encuadre);
  const zonas = zonaVisible(filas, encuadre);
  const rango = `${horaEn(escala, marco.inicio)}–${horaEn(escala, marco.inicio + marco.ancho)}`;
  const rotuloZonas = zonas ? ` · ${zonas}` : '';
  const resumen = `Vista general · ${rango}${rotuloZonas}`;
  const [anuncio, setAnuncio] = useState('');

  useLayoutEffect(() => {
    const elemento = pista.current;
    if (!elemento) return;
    const medirHoras = () => {
      const tamaño = parseFloat(getComputedStyle(elemento).fontSize);
      setEspacioHoras(Math.floor(elemento.clientWidth / (tamaño * (5 * AVANCE_MONO_EM + 0.8))));
    };
    medirHoras();
    const observador = new ResizeObserver(medirHoras);
    observador.observe(elemento);
    return () => observador.disconnect();
  }, []);

  useEffect(() => {
    const espera = window.setTimeout(() => setAnuncio(resumen), 250);
    return () => window.clearTimeout(espera);
  }, [resumen]);

  const ocupacion = useMemo(() => trabajos.reduce((trazos, trabajo) => {
    const tono = tonoDeTrabajo(trabajo, conflictosDe.get(trabajo.id) ?? []);
    trazos[tono] += tramoEnPista(escala, trabajo.inicio, trabajo.fin, 53);
    return trazos;
  }, { programado: '', pendiente: '', alerta: '', bloquea: '' }), [escala, trabajos, conflictosDe]);
  const choques = useMemo(() => [...conflictos].sort((a, b) => a.desde.localeCompare(b.desde)), [conflictos]);
  const trazoChoques = useMemo(() => choques.reduce((trazos, choque) => {
    const tono = choque.decision === 'indeterminado' ? 'pendiente' : choque.severidad === 'bloquea' ? 'bloquea' : 'alerta';
    trazos[tono] += tramoEnPista(escala, choque.desde, choque.hasta, 70);
    return trazos;
  }, { pendiente: '', alerta: '', bloquea: '' }), [choques, escala]);

  const frecuencia = Math.max(1, Math.ceil((marcas.length - 1) / Math.max(1, espacioHoras - 1)));
  const posicion = (evento: PointerEvent<HTMLDivElement>) => {
    const caja = evento.currentTarget.getBoundingClientRect();
    return (evento.clientX - caja.left) / caja.width;
  };
  const mover = (evento: PointerEvent<HTMLDivElement>) => {
    if (arrastre.current?.id !== evento.pointerId) return;
    const vista = medir();
    desplazar(origenDesdeMinimapa(vista, posicion(evento) - arrastre.current.ancla));
  };
  const iniciar = (evento: PointerEvent<HTMLDivElement>) => {
    if (evento.button !== 0 || arrastre.current) return;
    const { inicio, ancho } = encuadreEnMinimapa(medir());
    const punto = posicion(evento);
    const dentro = punto >= inicio && punto <= inicio + ancho;
    arrastre.current = { id: evento.pointerId, ancla: dentro ? punto - inicio : ancho / 2 };
    evento.currentTarget.setPointerCapture(evento.pointerId);
  };
  const soltar = (evento: PointerEvent<HTMLDivElement>) => {
    if (arrastre.current?.id === evento.pointerId) arrastre.current = undefined;
  };

  return (
    <div
      className="unifilar-minimapa"
      role="region"
      aria-label="Minimapa de la noche"
      aria-description="Usa las flechas izquierda y derecha para recorrer las horas, Inicio y Fin para ir a los extremos, y cero para encajar."
      ref={region}
      tabIndex={0}
      onKeyDown={(evento) => { if (evento.target === evento.currentTarget) alPulsar(evento); }}
    >
      <p className="unifilar-mini-resumen"><strong>Vista general</strong> · <span className="noche-dato">{rango}</span>{rotuloZonas}</p>
      <span className="visualmente-oculto" role="status">{anuncio}</span>
      <div className="unifilar-mini-limites">
        <span>Cierre <time className="noche-dato">{hora(cierre)}</time></span>
        <span>Apertura <time className="noche-dato">{hora(apertura)}</time></span>
      </div>
      <div
        className="unifilar-mini-pista"
        ref={pista}
        onPointerDown={iniciar}
        onPointerMove={mover}
        onPointerUp={(evento) => { mover(evento); soltar(evento); }}
        onPointerCancel={soltar}
        onLostPointerCapture={soltar}
      >
        <span className="unifilar-servicio" style={{ '--desde': '0%', '--hasta': `${escala.x(instante(cierre))}%` } as CSSProperties} aria-hidden="true" />
        <span className="unifilar-servicio" data-apertura="" style={{ '--desde': `${escala.x(instante(apertura))}%`, '--hasta': '100%' } as CSSProperties} aria-hidden="true" />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          {marcas.map((marca) => {
            const x = escala.x(marca.instante);
            return <line key={marca.instante} x1={x} x2={x} y1="75" y2="100" vectorEffect="non-scaling-stroke" />;
          })}
          {Object.entries(ocupacion).map(([tono, d]) =>
            <path key={tono} className="unifilar-mini-ocupacion" data-tono={tono} d={d} vectorEffect="non-scaling-stroke" />)}
          {Object.entries(trazoChoques).map(([tono, d]) =>
            <path key={tono} className="unifilar-mini-intervalo" data-tono={tono} d={d} vectorEffect="non-scaling-stroke" />)}
        </svg>
        <span className="unifilar-encuadre" style={{ insetInlineStart: `${marco.inicio * 100}%`, inlineSize: `${marco.ancho * 100}%` }} aria-hidden="true" />
      </div>
      <div className="unifilar-mini-horas noche-dato">
        {marcas.filter((marca, indice) => indice > 0 && indice % frecuencia === 0 && marcas.length - 1 - indice >= frecuencia)
          .map((marca) => <span key={marca.instante} style={{ insetInlineStart: `${escala.x(marca.instante)}%` }}>{marca.rotulo}</span>)}
        <span data-borde="inicio">{horaEn(escala, 0)}</span>
        <span data-borde="fin">{horaEn(escala, 1)}</span>
      </div>
      {choques.length ? <Marcadores choques={choques} elegido={elegido} irAConflicto={irAConflicto} /> : null}
    </div>
  );
}
