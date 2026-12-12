import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@ui-sdk/react/button';
import type { ConflictoNoche, ReglaAplicada, TrabajoNoche } from '@compufest/dominio';
import type { NocheApi } from './datos';
import type { IdentidadEmpresa } from './empresas';
import { instante, ventanaVisible } from './geometria';
import { Icono } from './iconos';
import { leerTokenMovimiento } from './movimiento';
import { contar, horarioDe, Placa, textoVia, type Seleccion } from './piezas';
import {
  chipTrabajoSinConflictos, encabezadoPendientes, estadoDe, franjaDe, pendientesDeRegla, reglasPorConfirmar, textoConfianza, textoRegla, tituloDe,
} from './textos';

export { estadoDe, tituloDe } from './textos';

const nombresDeRegla: Record<string, string> = {
  proximidad: 'Solape en zona igual o contigua',
  'traccion-energia': 'Corte de tracción frente a intervención con energía',
  'invade-apertura': 'Restitución antes de la apertura',
};

function referenciaDeConflicto(conflicto: ConflictoNoche) {
  const regla = conflicto.reglas[0]?.reglaId;
  return regla ? `${conflicto.codigo} · ${regla}` : conflicto.codigo;
}

/** En una tarjeta mixta, cada regla por confirmar dice qué le falta; con una sola regla basta el párrafo de la tarjeta. */
function Regla({ regla, version, conPendientes }: { regla: ReglaAplicada; version: number; conPendientes: boolean }) {
  const pendientes = conPendientes ? pendientesDeRegla(regla) : undefined;
  return (
    <li className="noche-regla" data-decision={regla.decision}>
      <span><span className="noche-dato">{regla.reglaId}</span> · {nombresDeRegla[regla.tipo] ?? regla.tipo}{regla.decision === 'indeterminado' ? ' · por confirmar' : ''}</span>
      <span className="noche-regla-catalogo">{textoRegla(regla)}</span>
      {pendientes ? <span className="noche-regla-pendiente">{pendientes}</span> : null}
      {regla.fuente ? <span className="noche-regla-catalogo">Fuente: {regla.fuente}</span> : null}
      <span className="noche-regla-validar">Regla configurable · validar con el Metro · catálogo v{version}</span>
    </li>
  );
}

interface Props {
  noche: NocheApi;
  ahora: number;
  identidades: ReadonlyMap<string, IdentidadEmpresa>;
  seleccion: Seleccion;
  filtrosActivos: boolean;
  confianza: 'alta' | 'media' | 'baja';
  soloPendientes: boolean;
  onAlternarPendientes: () => void;
  onSeleccionar: (seleccion: Seleccion) => void;
  onVerEnLinea?: (codigo: string) => void;
  onMostrarTodos: () => void;
  onQuitarFiltros: () => void;
}

const ALTO_TARJETA = 150;
const UMBRAL_VIRTUAL = 60;

function Implicado({ trabajo, identidad, principal }: { trabajo: TrabajoNoche; identidad?: IdentidadEmpresa; principal: boolean }) {
  return (
    <li className="noche-implicado">
      <span className="noche-implicado-datos">
        <span><Placa identidad={identidad} /> <span className="noche-dato">{trabajo.orden}</span> · {trabajo.empresa}</span>
        <span className="noche-suave">{horarioDe(trabajo)} · {textoVia(trabajo.via)}</span>
        <span className="noche-suave">Confianza de transcripción {trabajo.confianza ?? 'sin dato'}</span>
      </span>
      <Link className="noche-boton" data-principal={principal ? '' : undefined} to={`/inspeccion/${encodeURIComponent(trabajo.id)}`}>
        {principal ? <span className="noche-tesela" aria-hidden="true"><Icono nombre="siguiente" /></span> : null}
        <span className="noche-boton-rotulo">Ver la intervención {trabajo.orden}</span>
      </Link>
    </li>
  );
}

export function Conflictos({ noche, ahora, identidades, seleccion, filtrosActivos, confianza, soloPendientes, onAlternarPendientes, onSeleccionar, onVerEnLinea, onMostrarTodos, onQuitarFiltros }: Props) {
  const [desplazamiento, setDesplazamiento] = useState(0);
  const lista = useRef<HTMLOListElement>(null);
  const porId = new Map(noche.trabajos.map((trabajo) => [trabajo.id, trabajo]));
  const zonas = new Map(noche.zonas.map((zona) => [zona.codigo, zona]));
  const elegido = seleccion?.tipo === 'conflicto' ? seleccion.codigo : undefined;
  const trabajoElegido = seleccion?.tipo === 'trabajo' ? porId.get(seleccion.id) : undefined;
  const virtual = noche.conflictos.length > UMBRAL_VIRTUAL;
  const { desde, hasta } = virtual ? ventanaVisible(noche.conflictos.length, desplazamiento, 640, ALTO_TARJETA) : { desde: 0, hasta: noche.conflictos.length };
  const { resumen } = noche;
  const minutosParaAbrir = Math.max(0, Math.round((instante(noche.apertura) - ahora) / 60_000));
  const horasParaAbrir = Math.floor(minutosParaAbrir / 60);
  const enVentana = ahora >= instante(noche.cierre) && ahora < instante(noche.apertura);
  const pareja = noche.conflictos.filter(({ codigo }) => codigo === 'C-1' || codigo === 'C-2');
  const posicionElegida = elegido ? noche.conflictos.findIndex((conflicto) => conflicto.codigo === elegido) : -1;
  const tonoElegido = posicionElegida >= 0 ? estadoDe(noche.conflictos[posicionElegida]!).tono : undefined;

  // El conflicto recién cerrado vuelve a su resumen con la dirección inversa a la del detalle.
  const [cerrado, setCerrado] = useState<string | undefined>(undefined);
  const [ultimoElegido, setUltimoElegido] = useState(elegido);
  if (elegido !== ultimoElegido) {
    setCerrado(ultimoElegido);
    setUltimoElegido(elegido);
  }

  // Píldora compartida: mide la tarjeta elegida y viaja desde la anterior con la curva del detalle.
  const pildora = useRef<HTMLLIElement>(null);
  const cajaAnterior = useRef<{ arriba: number; alto: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const elemento = pildora.current;
    const tarjeta = elegido ? lista.current?.querySelector<HTMLElement>(`[data-codigo="${elegido}"]`) : null;
    if (!elemento || !tarjeta) {
      cajaAnterior.current = undefined;
      return;
    }
    const destino = { arriba: tarjeta.offsetTop, alto: tarjeta.offsetHeight };
    elemento.style.top = `${destino.arriba}px`;
    elemento.style.height = `${destino.alto}px`;
    const origen = cajaAnterior.current;
    cajaAnterior.current = destino;
    if (!origen || typeof elemento.animate !== 'function') return;
    const detalle = leerTokenMovimiento('--mov-detalle');
    const { duracion, curvaCss } = detalle.duracion ? detalle : leerTokenMovimiento('--mov-rapido');
    if (duracion <= 0) return;
    const animacion = elemento.animate(
      [{ top: `${origen.arriba}px`, height: `${origen.alto}px` }, { top: `${destino.arriba}px`, height: `${destino.alto}px` }],
      { duration: duracion, easing: curvaCss },
    );
    return () => animacion.cancel();
  }, [elegido, noche.conflictos, desde]);
  useEffect(() => {
    // En la lista virtual, el conflicto elegido desde la línea puede no estar dibujado: se lleva a la vista.
    if (virtual && posicionElegida >= 0 && lista.current) lista.current.scrollTop = posicionElegida * ALTO_TARJETA;
  }, [virtual, posicionElegida]);

  // Abrir o cerrar el detalle desmonta el botón pulsado: el foco pasa al título del detalle y, al cerrar,
  // vuelve a «Ver C-n en la línea». Si el foco sigue en otro control (la línea, la lista), no se toca.
  const montado = useRef(false);
  useEffect(() => {
    if (!montado.current) {
      montado.current = true;
      return;
    }
    const raiz = lista.current;
    const activo = document.activeElement;
    const perdido = !activo || activo === document.body || Boolean(cerrado && activo.id === `conflicto-${cerrado}`);
    if (!raiz || !perdido) return;
    const destino = elegido
      ? raiz.querySelector<HTMLElement>(`[data-codigo="${elegido}"] .noche-conflicto-titulo`)
      : cerrado ? raiz.querySelector<HTMLElement>(`[data-codigo="${cerrado}"] [data-disparador]`) : null;
    destino?.focus();
  }, [elegido, cerrado]);

  return (
    <section className="noche-panel" aria-labelledby="titulo-conflictos">
      <h2 id="titulo-conflictos" className="noche-panel-titulo">Conflictos ({resumen.conflictos})</h2>
      <p className="noche-panel-cifra">
        <span className="noche-cifra" data-tono={resumen.bloquean ? 'bloquea' : undefined}>{resumen.bloquean}</span>
        <span className="noche-panel-cifra-texto">
          <b>{resumen.bloquean === 1 ? 'bloquea' : 'bloquean'} la autorización</b>
          <span>{resumen.porVerificar} por confirmar · {contar(resumen.conflictos, 'conflicto', 'conflictos')} a la vista</span>
          {enVentana ? (
            <span>Apertura en <b className="noche-dato">{horasParaAbrir ? `${horasParaAbrir} h ` : ''}{minutosParaAbrir % 60} min</b></span>
          ) : null}
        </span>
      </p>
      {pareja.length === 2 ? (
        <div className="noche-pareja" role="group" aria-label="Explorar C-1 y C-2">
          {/* PULIDO-PANTALLAS r2 (TMP-166, P1-1): el resumen es texto y el selector, una fila propia de 44 px en Túnel
              de escritorio. Su nombre empieza por el texto visible y suma el estado y el título del resumen. */}
          {pareja.map((conflicto) => {
            const id = `pareja-${conflicto.codigo}`;
            return (
              <div key={conflicto.codigo} className="noche-pareja-tarjeta" data-elegido={conflicto.codigo === elegido ? '' : undefined}>
                <Button
                  id={`${id}-boton`}
                  className="noche-boton noche-pareja-selector"
                  aria-pressed={conflicto.codigo === elegido}
                  aria-labelledby={`${id}-boton ${id}-estado ${id}-titulo`}
                  onClick={() => onSeleccionar(conflicto.codigo === elegido ? undefined : { tipo: 'conflicto', codigo: conflicto.codigo })}
                >
                  <span className="noche-pareja-codigo noche-dato">
                    <Icono nombre={estadoDe(conflicto).icono} />
                    <span>{referenciaDeConflicto(conflicto)}</span>
                  </span>
                </Button>
                <p className="noche-pareja-resumen">
                  <span id={`${id}-estado`} className="noche-pareja-estado">{conflicto.decision === 'indeterminado' ? 'Por confirmar' : conflicto.severidad === 'bloquea' ? 'Bloquea' : 'Revisar'}</span>
                  <span id={`${id}-titulo`}>{tituloDe(conflicto)}</span>
                </p>
              </div>
            );
          })}
        </div>
      ) : null}
      {resumen.porConfirmar > 0 || soloPendientes ? (
        <button type="button" className="noche-boton noche-pendientes" aria-pressed={soloPendientes} onClick={onAlternarPendientes}>
          Ver pendientes ({resumen.porConfirmar})
        </button>
      ) : null}
      {resumen.ocultosPorConfianza > 0 && !soloPendientes ? (
        <p className="noche-aviso-confianza">
          <Icono nombre="pendiente" />
          <span>
            {resumen.ocultosPorConfianza === 1 ? '1 conflicto con datos supuestos o por confirmar queda fuera' : `${resumen.ocultosPorConfianza} conflictos con datos supuestos o por confirmar quedan fuera`} del filtro de confianza {confianza}.
          </span>
          <button type="button" className="noche-boton" onClick={onMostrarTodos}>Mostrar todos</button>
        </p>
      ) : null}

      {trabajoElegido ? (
        <article className="noche-conflicto" aria-current="true" aria-label={`Intervención ${trabajoElegido.orden}`}>
          <p className="noche-chip" data-tono="trabajo">{chipTrabajoSinConflictos(trabajoElegido)}</p>
          <p className="noche-frase">{trabajoElegido.descripcion}</p>
          <ul className="noche-implicados">
            <Implicado trabajo={trabajoElegido} identidad={identidades.get(trabajoElegido.empresa)} principal />
          </ul>
          <button type="button" className="noche-boton" onClick={() => onSeleccionar(undefined)}>Quitar el resaltado</button>
        </article>
      ) : null}

      {noche.conflictos.length === 0 ? (
        <div className="noche-vacio">
          {filtrosActivos && resumen.trabajosVisibles === 0 ? (
            <>
              <p className="noche-vacio-titulo">Ninguna intervención coincide con estos filtros</p>
              <button type="button" className="noche-boton" onClick={onQuitarFiltros}>Quitar filtros</button>
            </>
          ) : (
            <>
              <p className="noche-vacio-titulo">
                {soloPendientes ? 'Ninguna decisión por confirmar con estos filtros'
                  : resumen.trabajos === 1 ? 'Ningún conflicto en la única intervención' : `Ningún conflicto entre las ${resumen.trabajos} intervenciones`}
                {resumen.ocultosPorConfianza ? ` · ${contar(resumen.ocultosPorConfianza, 'oculto', 'ocultos')} por el filtro de confianza` : ''}
              </p>
              <p>Revisamos zona, vía, horario, energía y apertura con las reglas de planificación del catálogo v1 (R01, R02 y R04), a validar con el Metro.</p>
            </>
          )}
        </div>
      ) : (
        <ol
          ref={lista}
          className="noche-conflictos"
          data-virtual={virtual ? '' : undefined}
          onScroll={virtual ? (evento) => setDesplazamiento(evento.currentTarget.scrollTop) : undefined}
        >
          <li ref={pildora} className="noche-pildora" data-tono={tonoElegido} hidden={!elegido || posicionElegida < desde || posicionElegida >= hasta} aria-hidden="true" />
          {virtual && desde > 0 ? <li aria-hidden="true" style={{ blockSize: desde * ALTO_TARJETA }} /> : null}
          {noche.conflictos.slice(desde, hasta).map((conflicto) => {
            const estado = estadoDe(conflicto);
            const pendiente = reglasPorConfirmar(conflicto);
            const abierto = conflicto.codigo === elegido;
            const implicados = conflicto.trabajos.map((id) => porId.get(id)).filter((trabajo): trabajo is TrabajoNoche => Boolean(trabajo));
            return (
              <li key={conflicto.clave}>
                <article
                  className="noche-conflicto"
                  data-codigo={conflicto.codigo}
                  aria-current={abierto ? 'true' : undefined}
                  aria-labelledby={`conflicto-${conflicto.codigo}`}
                >
                  <div className="noche-conflicto-cabeza">
                    <span className="noche-codigo" data-tono={estado.tono}>{referenciaDeConflicto(conflicto)}</span>
                    <p className="noche-chip" data-tono={estado.tono}>
                      <Icono nombre={estado.icono} />
                      {estado.texto}
                    </p>
                    {pendiente ? (
                      <p className="noche-chip" data-tono="pendiente">
                        <Icono nombre="pendiente" />
                        {pendiente}
                      </p>
                    ) : null}
                  </div>
                  <h3 id={`conflicto-${conflicto.codigo}`} className="noche-conflicto-titulo" tabIndex={-1}>
                    <span className="visualmente-oculto">{referenciaDeConflicto(conflicto)} · {estado.texto}{pendiente ? ` · ${pendiente}` : ''} · </span>{tituloDe(conflicto)}
                  </h3>
                  <p className="noche-conflicto-lugar">
                    <span className="noche-dato">{franjaDe(conflicto)}</span>
                    <span>{conflicto.zonas.map((codigo) => zonas.get(codigo)?.nombre ?? codigo).join(' · ')}</span>
                    <span className="noche-confianza" data-nivel={conflicto.confianza}>{textoConfianza(conflicto)}</span>
                  </p>
                  <p className="noche-frase">{conflicto.frase}</p>
                  {abierto ? (
                    <div className="noche-detalle">
                      <ul className="noche-implicados">
                        {implicados.map((trabajo, posicion) => (
                          <Implicado key={trabajo.id} trabajo={trabajo} identidad={identidades.get(trabajo.empresa)} principal={posicion === 0} />
                        ))}
                      </ul>
                      <ul className="noche-reglas">
                        {conflicto.reglas.map((regla) => (
                          <Regla key={regla.reglaId} regla={regla} version={noche.versionCatalogo} conPendientes={conflicto.reglas.length > 1} />
                        ))}
                      </ul>
                      {conflicto.pendientes.length ? (
                        <p className="noche-pendiente"><b>{encabezadoPendientes(conflicto.pendientes.length)}</b> {conflicto.pendientes.join(' · ')}.</p>
                      ) : null}
                      <button type="button" className="noche-boton" onClick={() => onSeleccionar(undefined)}>Quitar el resaltado</button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-disparador=""
                      className={conflicto.codigo === cerrado ? 'noche-boton noche-resumen-vuelve' : 'noche-boton'}
                      onClick={() => {
                        if (onVerEnLinea) onVerEnLinea(conflicto.codigo);
                        else onSeleccionar({ tipo: 'conflicto', codigo: conflicto.codigo });
                      }}
                    >
                      Ver {conflicto.codigo} en la línea
                    </button>
                  )}
                </article>
              </li>
            );
          })}
          {virtual && hasta < noche.conflictos.length ? <li aria-hidden="true" style={{ blockSize: (noche.conflictos.length - hasta) * ALTO_TARJETA }} /> : null}
        </ol>
      )}
    </section>
  );
}
