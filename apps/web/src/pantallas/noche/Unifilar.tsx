import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Switch, SwitchThumb } from '@ui-sdk/react/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import type { ConflictoNoche, TrabajoNoche, Zona } from '@compufest/dominio';
import type { NocheApi } from './datos';
import type { IdentidadEmpresa } from './empresas';
import {
  agregarOcupacion, ALTO_CARRIL, altoCarrilPara, arribaDe, AVANCE_MONO_EM, colocarTrabajos, crearEscala, hora, instante, LIENZO_MIN_REM, marcasDeHora,
  MINUTOS_FRANJA, rectangulosDeConflicto, UMBRAL_AGREGADO, type Escala, type FilaZona, type RectanguloConflicto,
} from './geometria';
import { FormaEmpresa, Icono } from './iconos';
import { leerTokenMovimiento } from './movimiento';
import { Visor } from './Visor';
import { Ocupacion } from './Ocupacion';
import { rotuloDeZona } from './estaciones';
import { conflictosPorTrabajo, contar, horarioDe, textoVia, tonoDeTrabajo, type Seleccion } from './piezas';

interface Props {
  noche: NocheApi;
  identidades: ReadonlyMap<string, IdentidadEmpresa>;
  seleccion: Seleccion;
  direccion: 'anterior' | 'siguiente' | 'ninguna';
  ahora: number;
  onSeleccionar: (seleccion: Seleccion) => void;
  onIrAConflicto: (codigo: string) => void;
}

const MS_CUARTO = 15 * 60_000;

interface MedidasPantalla {
  altoCarril: number;
  raizPx: number;
  etiquetaPx: number;
  objetivoPx: number;
}

function pixeles(valor: string, raizPx: number, porDefecto: number): number {
  const numero = Number.parseFloat(valor);
  if (!Number.isFinite(numero)) return porDefecto;
  return valor.trim().endsWith('rem') ? numero * raizPx : numero;
}

function leerMedidas(): MedidasPantalla {
  if (typeof document === 'undefined') return { altoCarril: ALTO_CARRIL, raizPx: 16, etiquetaPx: 14, objetivoPx: 44 };
  const estilo = getComputedStyle(document.documentElement);
  const raizPx = Number.parseFloat(estilo.fontSize) || 16;
  const objetivoPx = pixeles(estilo.getPropertyValue('--objetivo-min'), raizPx, 44);
  return {
    altoCarril: altoCarrilPara(objetivoPx),
    objetivoPx,
    raizPx,
    etiquetaPx: pixeles(estilo.getPropertyValue('--texto-dato'), raizPx, 14),
  };
}

/** Objetivo táctil y cuerpo de letra vigentes: cambian al entrar o salir de Modo Túnel (data-modo en la raíz). */
function useMedidasPantalla(): MedidasPantalla {
  const [medidas, setMedidas] = useState(leerMedidas);
  useEffect(() => {
    const actualizar = () => setMedidas((anterior) => {
      const nuevas = leerMedidas();
      return nuevas.altoCarril === anterior.altoCarril && nuevas.etiquetaPx === anterior.etiquetaPx && nuevas.raizPx === anterior.raizPx && nuevas.objetivoPx === anterior.objetivoPx ? anterior : nuevas;
    });
    actualizar();
    const observador = new MutationObserver(actualizar);
    observador.observe(document.documentElement, { attributes: true, attributeFilter: ['data-modo', 'data-tema', 'style', 'class'] });
    return () => observador.disconnect();
  }, []);
  return medidas;
}

function nombreAccesible(trabajo: TrabajoNoche, zona: Zona, conflictos: readonly ConflictoNoche[]): string {
  const partes = [trabajo.orden, trabajo.empresa, rotuloDeZona(zona).completo, horarioDe(trabajo), textoVia(trabajo.via)];
  if (trabajo.confianza === 'baja') partes.push('dato de confianza baja');
  if (conflictos.length) partes.push(`en ${conflictos.map((conflicto) => conflicto.codigo).join(' y ')}`);
  if (trabajo.conflictosOcultos > 0) partes.push('con conflictos fuera del filtro');
  return partes.join(' · ');
}

interface PropsBloques {
  filas: readonly FilaZona[];
  escala: Escala;
  anchoEje: number;
  identidades: ReadonlyMap<string, IdentidadEmpresa>;
  conflictosDe: ReadonlyMap<string, ConflictoNoche[]>;
  iluminados: ReadonlySet<string>;
  onSeleccionar: (seleccion: Seleccion) => void;
}

/** Bloques de la línea, memorizados: el reloj de la noche o la lente no los vuelven a dibujar. */
const Bloques = memo(function Bloques({ filas, escala, anchoEje, identidades, conflictosDe, iluminados, onSeleccionar }: PropsBloques) {
  return filas.flatMap((fila) => [...fila.colocaciones].sort((a, b) =>
    a.trabajo.inicio.localeCompare(b.trabajo.inicio) || a.trabajo.id.localeCompare(b.trabajo.id),
  ).map(({ trabajo, carril, rotuloFuera }) => {
    const identidad = identidades.get(trabajo.empresa);
    const propios = conflictosDe.get(trabajo.id) ?? [];
    const izquierda = escala.x(instante(trabajo.inicio));
    const ancho = Math.max(escala.x(instante(trabajo.fin)) - izquierda, 0.6);
    return (
      <Tooltip key={trabajo.id} delay={250} type="description">
        <TooltipTrigger
          type="button"
          className="unifilar-trabajo"
          data-iluminado={iluminados.has(trabajo.id) ? '' : undefined}
          data-estado={tonoDeTrabajo(trabajo, propios)}
          data-supuesto={!trabajo.inicioConsta || !trabajo.finConsta ? '' : undefined}
          data-confianza={trabajo.confianza ?? undefined}
          data-rotulo={rotuloFuera ? 'fuera' : undefined}
          aria-label={nombreAccesible(trabajo, fila.zona, propios)}
          aria-pressed={iluminados.has(trabajo.id)}
          style={{
            '--x': `${izquierda}%`,
            '--ancho': `${ancho}%`,
            '--arriba': `${arribaDe(fila, carril)}px`,
            '--inicio-bloque': `${anchoEje * izquierda / 100}px`,
            '--fin-bloque': `${anchoEje * (izquierda + ancho) / 100}px`,
          } as React.CSSProperties}
          onClick={() => onSeleccionar(propios[0] ? { tipo: 'conflicto', codigo: propios[0].codigo } : { tipo: 'trabajo', id: trabajo.id })}
        >
          <span className="unifilar-orden">{trabajo.orden}</span>
          <span className="unifilar-linea2">
            {identidad ? <FormaEmpresa forma={identidad.forma} /> : null}
            <span className="unifilar-via">{textoVia(trabajo.via)}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent className="unifilar-tarjeta" side="top" sideOffset={6}>
          <strong aria-hidden="true">{trabajo.orden}</strong>
          {trabajo.descripcion ? <span>{trabajo.descripcion}</span> : null}
          <span aria-hidden="true">{trabajo.empresa} · {horarioDe(trabajo)}</span>
          <span>{propios.length
            ? propios.map(({ codigo, decision }) => `${codigo} · ${decision === 'indeterminado' ? 'Por confirmar' : 'Conflicto'}`).join(' / ')
            : trabajo.conflictosOcultos ? 'Conflictos fuera del filtro' : 'Sin conflictos visibles'}</span>
        </TooltipContent>
      </Tooltip>
    );
  }));
});

function centroDeConflicto({ izquierda, ancho, marcador, arriba }: RectanguloConflicto, altoTotal: number) {
  return {
    // Encuadra el marcador y el comienzo del tramo incluso si el conflicto es largo.
    x: (izquierda + Math.min(2, ancho / 2)) / 100,
    y: (marcador + arriba) / (2 * altoTotal),
  };
}

export function Unifilar({ noche, identidades, seleccion, direccion, ahora, onSeleccionar, onIrAConflicto }: Props) {
  const escala = useMemo(() => crearEscala(noche.ejeDesde, noche.ejeHasta), [noche.ejeDesde, noche.ejeHasta]);
  const marcas = useMemo(() => marcasDeHora(escala), [escala]);
  const cuartos = useMemo(() => {
    const lista: number[] = [];
    for (let momento = escala.desde + MS_CUARTO; momento < escala.hasta; momento += MS_CUARTO) if (momento % (4 * MS_CUARTO) !== 0) lista.push(momento);
    return lista;
  }, [escala]);
  const conflictosDe = useMemo(() => conflictosPorTrabajo(noche.conflictos), [noche.conflictos]);

  const conflictoElegido = seleccion?.tipo === 'conflicto' ? noche.conflictos.find((conflicto) => conflicto.codigo === seleccion.codigo) : undefined;
  const trabajoElegido = seleccion?.tipo === 'trabajo' ? seleccion.id : undefined;
  const clavesIluminadas = conflictoElegido?.trabajos.join('|') ?? trabajoElegido ?? '';
  const iluminados = useMemo(() => new Set(clavesIluminadas ? clavesIluminadas.split('|') : []), [clavesIluminadas]);
  const linterna = iluminados.size > 0;

  // Con más de 400 intervenciones la línea dibuja ocupación por franjas; la linterna sigue mostrando el choque elegido.
  const agregado = noche.trabajos.length > UMBRAL_AGREGADO;
  const dibujados = useMemo(
    () => (agregado ? noche.trabajos.filter((trabajo) => iluminados.has(trabajo.id)) : noche.trabajos),
    [agregado, noche.trabajos, iluminados],
  );
  const elegidoEnAgregado = agregado ? conflictoElegido : undefined;
  const conflictosDibujados = useMemo(
    () => (agregado ? (elegidoEnAgregado ? [elegidoEnAgregado] : []) : noche.conflictos),
    [agregado, noche.conflictos, elegidoEnAgregado],
  );
  const zonasConMarcador = useMemo(
    () => new Set(conflictosDibujados.flatMap((conflicto) => conflicto.zonas)),
    [conflictosDibujados],
  );
  const { altoCarril, raizPx, etiquetaPx, objetivoPx } = useMedidasPantalla();
  const eje = useRef<HTMLDivElement>(null);
  const [anchoEje, setAnchoEje] = useState(0);
  useLayoutEffect(() => {
    const elemento = eje.current;
    if (!elemento) return;
    setAnchoEje(elemento.clientWidth);
    const observador = new ResizeObserver(([medida]) => {
      if (medida) setAnchoEje(medida.contentRect.width);
    });
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [noche.fecha]);
  const pasoHora = anchoEje * escala.x(escala.desde + 4 * MS_CUARTO) / 100;
  const anchoCaracter = etiquetaPx * AVANCE_MONO_EM;
  const pasoRotulo = Math.max(4 * anchoCaracter + 12, 5 * anchoCaracter);
  const frecuencia = pasoHora >= pasoRotulo ? 1 : pasoHora * 2 >= pasoRotulo ? 2 : 4;
  // Los extremos se alinean hacia dentro y ocupan medio rótulo más del espacio entre marcas.
  const rotularExtremos = frecuencia * pasoHora >= pasoRotulo + 2.5 * anchoCaracter + 4;
  const [soloZonasConTrabajos, setSoloZonasConTrabajos] = useState(true);
  const zonasVisibles = useMemo(() => {
    const ocupadas = new Set(noche.trabajos.map(({ zona }) => zona));
    return noche.zonas.filter(({ codigo }) => !soloZonasConTrabajos || ocupadas.has(codigo))
      .sort((a, b) => a.ordenLineal - b.ordenLineal);
  }, [noche.zonas, noche.trabajos, soloZonasConTrabajos]);
  const filas = useMemo(() => colocarTrabajos(zonasVisibles, dibujados, {
    altoCarril,
    altoVacio: agregado ? altoCarril : Math.ceil(etiquetaPx * 1.75),
    zonasConMarcador,
    medidas: { msPorPx: (escala.hasta - escala.desde) / (LIENZO_MIN_REM * raizPx), pxPorCaracter: etiquetaPx * AVANCE_MONO_EM, objetivoPx },
  }), [zonasVisibles, dibujados, agregado, altoCarril, escala, raizPx, etiquetaPx, objetivoPx, zonasConMarcador]);
  const altoTotal = filas.reduce((suma, fila) => suma + fila.alto, 0);
  const rectangulos = useMemo(() => rectangulosDeConflicto(conflictosDibujados, filas, escala), [conflictosDibujados, filas, escala]);
  const franjas = useMemo(() => (agregado ? agregarOcupacion(noche.trabajos, escala) : []), [agregado, noche.trabajos, escala]);
  const filaDeZona = useMemo(() => new Map(filas.map((fila) => [fila.zona.codigo, fila])), [filas]);
  const trabajoSeleccionado = useMemo(() => noche.trabajos.find((trabajo) => trabajo.id === trabajoElegido), [noche.trabajos, trabajoElegido]);
  const zonasIluminadas = useMemo(
    () => new Set(conflictoElegido?.zonas ?? (trabajoSeleccionado ? [trabajoSeleccionado.zona] : [])),
    [conflictoElegido, trabajoSeleccionado],
  );
  const rectanguloElegido = rectangulos.find((rectangulo) => rectangulo.conflicto.codigo === conflictoElegido?.codigo);

  const lente = useRef<HTMLSpanElement>(null);
  const ultimaLente = useRef<{ x: number; ancho: number; arriba: number; alto: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const elemento = lente.current;
    if (!elemento || !rectanguloElegido) {
      ultimaLente.current = undefined;
      return;
    }
    const destino = { x: rectanguloElegido.izquierda, ancho: rectanguloElegido.ancho, arriba: rectanguloElegido.arriba, alto: rectanguloElegido.abajo - rectanguloElegido.arriba };
    const origen = ultimaLente.current ?? { x: 0, ancho: 100, arriba: 0, alto: altoTotal };
    ultimaLente.current = destino;
    const { duracion, curvaCss } = leerTokenMovimiento('--mov-rapido');
    if (duracion <= 0 || typeof elemento.animate !== 'function') return;
    const marco = (caja: typeof destino) => ({
      left: `calc(${caja.x}% - var(--espacio-1))`, width: `calc(${caja.ancho}% + 2 * var(--espacio-1))`,
      top: `calc(${caja.arriba}px - var(--espacio-1))`, height: `calc(${caja.alto}px + 2 * var(--espacio-1))`,
    });
    const animacion = elemento.animate([marco(origen), marco(destino)], { duration: duracion, easing: curvaCss });
    return () => animacion.cancel();
  }, [rectanguloElegido, altoTotal]);

  const centroSeleccion = useMemo(() => {
    if (!altoTotal) return undefined;
    if (rectanguloElegido) return centroDeConflicto(rectanguloElegido, altoTotal);
    if (!trabajoSeleccionado) return undefined;
    const fila = filaDeZona.get(trabajoSeleccionado.zona);
    if (!fila) return undefined;
    const colocacion = fila.colocaciones.find(({ trabajo }) => trabajo.id === trabajoSeleccionado.id);
    if (!colocacion) return undefined;
    return {
      x: escala.x((instante(trabajoSeleccionado.inicio) + instante(trabajoSeleccionado.fin)) / 2) / 100,
      y: (arribaDe(fila, colocacion.carril) + fila.altoCarril / 2) / altoTotal,
    };
  }, [rectanguloElegido, trabajoSeleccionado, filaDeZona, escala, altoTotal]);

  let inicio: { x: number; y: number } | undefined;
  const primerBloqueo = !seleccion && noche.conflictos.find(({ decision, severidad }) => decision === 'conflicto' && severidad === 'bloquea');
  if (primerBloqueo && altoTotal) {
    const rectangulo = rectangulos.find(({ conflicto }) => conflicto === primerBloqueo);
    if (rectangulo) inicio = centroDeConflicto(rectangulo, altoTotal);
    else if (agregado) {
      const fila = filaDeZona.get(primerBloqueo.zonas[0] ?? '');
      if (fila) inicio = {
        x: escala.x(instante(primerBloqueo.desde)) / 100,
        y: (fila.arriba + fila.alto / 2) / altoTotal,
      };
    }
  }

  const cierre = escala.x(instante(noche.cierre));
  const apertura = escala.x(instante(noche.apertura));
  const posicionAhora = ahora >= escala.desde && ahora <= escala.hasta ? escala.x(ahora) : undefined;

  return (
    <div className="unifilar" data-linterna={linterna ? '' : undefined} data-agregado={agregado ? '' : undefined}>
      {agregado ? (
        <p className="unifilar-nota">
          Vista agregada: {contar(noche.trabajos.length, 'intervención', 'intervenciones')} en esta noche. Cada celda sombrea cuántas ocupan la zona
          en franjas de {MINUTOS_FRANJA} min; más oscuro, más ocupación. Al elegir un conflicto se dibujan sus intervenciones.
          Filtra por empresa o zona para ver cada intervención, o usa la lista de abajo.
        </p>
      ) : null}
      <Visor
        key={noche.fecha}
        nombre={`Línea unifilar de ${contar(filas.length, 'zona', 'zonas')} entre ${hora(noche.ejeDesde)} y ${hora(noche.ejeHasta)}`}
        seleccion={centroSeleccion}
        inicio={inicio}
        controles={(
          <Switch className="noche-boton unifilar-zonas-filtro" checked={soloZonasConTrabajos} onCheckedChange={setSoloZonasConTrabajos}>
            <span className="unifilar-zonas-pista" aria-hidden="true"><SwitchThumb /></span>
            Solo zonas con trabajos
          </Switch>
        )}
        minimapa={{
          escala, marcas, filas, trabajos: noche.trabajos, conflictos: noche.conflictos, conflictosDe,
          cierre: noche.cierre, apertura: noche.apertura, elegido: conflictoElegido?.codigo, onSeleccionar: onIrAConflicto,
        }}
      >
        <div className="unifilar-rejilla" style={{ '--alto-total': `${altoTotal}px`, '--alto-carril': `${altoCarril}px`, '--lienzo-min': `${LIENZO_MIN_REM}rem` } as React.CSSProperties}>
          <div className="unifilar-esquina" aria-hidden="true">Zona</div>
          <div className="unifilar-eje" aria-hidden="true" ref={eje}>
            <span className="unifilar-fase" data-servicio="" title="Servicio comercial" style={{ '--desde': '0%', '--hasta': `${cierre}%`, '--inicio-fase': '0px' } as React.CSSProperties}><span>Servicio</span></span>
            <span className="unifilar-fase" style={{ '--desde': `${cierre}%`, '--hasta': `${apertura}%`, '--inicio-fase': `${anchoEje * cierre / 100}px` } as React.CSSProperties}><span>Corte de servicio</span></span>
            <span className="unifilar-fase" data-servicio="" title="Servicio comercial" style={{ '--desde': `${apertura}%`, '--hasta': '100%', '--inicio-fase': `${anchoEje * apertura / 100}px` } as React.CSSProperties}><span>Servicio</span></span>
            <span className="unifilar-limite" style={{ '--x': `${cierre}%` } as React.CSSProperties}>Cierre <span className="noche-dato">{hora(noche.cierre)}</span></span>
            <span className="unifilar-limite" data-apertura="" style={{ '--x': `${apertura}%` } as React.CSSProperties}>Apertura <span className="noche-dato">{hora(noche.apertura)}</span></span>
            {marcas.map((marca, indice) => {
              const extremo = indice === 0 ? 'inicio' : indice === marcas.length - 1 ? 'fin' : undefined;
              if (Number(marca.rotulo.slice(0, 2)) % frecuencia !== 0 || (extremo && !rotularExtremos && !marca.fecha)) return null;
              return (
                <span
                  key={marca.instante}
                  className="unifilar-hora"
                  data-medianoche={marca.fecha ? '' : undefined}
                  data-extremo={extremo}
                  style={{ '--x': `${escala.x(marca.instante)}%` } as React.CSSProperties}
                >
                  {marca.fecha ? <b>{marca.fecha}</b> : null}
                  {marca.rotulo}
                </span>
              );
            })}
          </div>

          <div className="unifilar-zonas">
            {filas.length > 1 ? (
              <svg className="unifilar-trazo" style={{ '--primera-zona': `${filas[0]!.alto / 2}px`, '--ultima-zona': `${filas.at(-1)!.alto / 2}px` } as React.CSSProperties} aria-hidden="true" focusable="false">
                <line x1="50%" y1="0" x2="50%" y2="100%" />
              </svg>
            ) : null}
            <ol aria-label="Zonas en orden de la línea">
              {filas.map((fila) => {
                const rotulo = rotuloDeZona(fila.zona);
                const esTramo = fila.zona.tipo === 'interestacion';
                const corto = esTramo ? rotulo.corto.replace(/^tramo\s+/i, '') : rotulo.corto;
                return (
                  <li
                    key={fila.zona.codigo}
                    className="unifilar-zona"
                    data-tipo={fila.zona.tipo}
                    data-ocupada={fila.carriles > 0 ? '' : undefined}
                    data-iluminada={zonasIluminadas.has(fila.zona.codigo) ? '' : undefined}
                    style={{ '--alto': `${fila.alto}px` } as React.CSSProperties}
                  >
                    <span className="unifilar-nodo" aria-hidden="true" />
                    <span className="unifilar-nombre" title={rotulo.completo}>
                      <span aria-hidden="true">{esTramo ? <span className="unifilar-prefijo">Tramo </span> : null}{corto}</span>
                      <span className="visualmente-oculto">{rotulo.completo}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="unifilar-lienzo" key={noche.fecha} data-entrada={direccion}>
            <div className="unifilar-servicio" style={{ '--desde': '0%', '--hasta': `${cierre}%` } as React.CSSProperties} aria-hidden="true" />
            <div className="unifilar-servicio" data-apertura="" style={{ '--desde': `${apertura}%`, '--hasta': '100%' } as React.CSSProperties} aria-hidden="true" />
            {cuartos.map((momento) => <span key={momento} className="unifilar-guia" data-menor="" style={{ '--x': `${escala.x(momento)}%` } as React.CSSProperties} aria-hidden="true" />)}
            {marcas.map((marca) => <span key={marca.instante} className="unifilar-guia" style={{ '--x': `${escala.x(marca.instante)}%` } as React.CSSProperties} aria-hidden="true" />)}
            {filas.map((fila) => (
              <span
                key={fila.zona.codigo}
                className="unifilar-banda"
                data-tipo={fila.zona.tipo}
                data-iluminada={zonasIluminadas.has(fila.zona.codigo) ? '' : undefined}
                style={{ '--arriba': `${fila.arriba}px`, '--alto': `${fila.alto}px` } as React.CSSProperties}
                aria-hidden="true"
              />
            ))}
            {rectanguloElegido ? (
              <span
                className="unifilar-haz"
                style={{ '--x': `${rectanguloElegido.izquierda}%`, '--ancho': `${rectanguloElegido.ancho}%` } as React.CSSProperties}
                aria-hidden="true"
              />
            ) : null}

            {agregado ? <Ocupacion franjas={franjas} escala={escala} filas={filaDeZona} alto={altoTotal} lente={rectanguloElegido} zonasIluminadas={zonasIluminadas} /> : null}

            <Bloques filas={filas} escala={escala} anchoEje={anchoEje} identidades={identidades} conflictosDe={conflictosDe} iluminados={iluminados} onSeleccionar={onSeleccionar} />

            {rectangulos.map((rectangulo) => (
              <div
                key={rectangulo.conflicto.clave}
                className="unifilar-choque"
                data-severidad={rectangulo.conflicto.severidad}
                data-decision={rectangulo.conflicto.decision}
                data-iluminado={rectangulo.conflicto.codigo === conflictoElegido?.codigo ? '' : undefined}
                data-extremo={rectangulo.izquierda > 90 ? 'fin' : undefined}
                style={{
                  '--x': `${rectangulo.izquierda}%`,
                  '--ancho': `${rectangulo.ancho}%`,
                  '--arriba': `${rectangulo.arriba}px`,
                  '--alto': `${rectangulo.abajo - rectangulo.arriba}px`,
                  '--marcador': `${rectangulo.marcador - rectangulo.arriba}px`,
                } as React.CSSProperties}
              >
                <button
                  type="button"
                  className="unifilar-marcador"
                  aria-pressed={rectangulo.conflicto.codigo === conflictoElegido?.codigo}
                  aria-label={`${rectangulo.conflicto.codigo}: ${rectangulo.conflicto.frase}`}
                  onClick={() => onSeleccionar({ tipo: 'conflicto', codigo: rectangulo.conflicto.codigo })}
                >
                  <Icono nombre={rectangulo.conflicto.decision === 'indeterminado' ? 'pendiente' : 'conflicto'} />
                  {rectangulo.conflicto.codigo}
                </button>
              </div>
            ))}

            {rectanguloElegido ? (
              <span
                ref={lente}
                className="unifilar-lente"
                style={{
                  '--x': `${rectanguloElegido.izquierda}%`,
                  '--ancho': `${rectanguloElegido.ancho}%`,
                  '--arriba': `${rectanguloElegido.arriba}px`,
                  '--alto': `${rectanguloElegido.abajo - rectanguloElegido.arriba}px`,
                } as React.CSSProperties}
                aria-hidden="true"
              />
            ) : null}

            {posicionAhora !== undefined ? (
              <span className="unifilar-ahora" style={{ '--x': `${posicionAhora}%` } as React.CSSProperties} aria-hidden="true">
                <span>Ahora {new Date(ahora).toISOString().slice(11, 16)}</span>
              </span>
            ) : null}
          </div>
        </div>
      </Visor>
    </div>
  );
}
