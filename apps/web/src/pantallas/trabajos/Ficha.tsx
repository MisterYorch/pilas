import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { ESTADO_NAVEGACION } from '../../carcasa/movimiento';
import { useRolSimulado, useSesionSimulada } from '../../carcasa/rol-simulado';
import { MARCA } from '../../marca/paleta';
import { FallasParecidas } from '../busqueda/FallasParecidas';
import { Entrega } from '../entrega';
import { Inspeccion } from '../inspeccion';
import { agrupar, contarSecciones, filtrar, ordenar } from './agrupar';
import { accionPrincipal } from './ficha-accion';
import { LateralFicha } from './ficha-marco';
import { BarraAccion, irASeccion } from './ficha-barra';
import { CadenaRieles } from './ficha-rieles';
import { Actividad } from './ficha-actividad';
import { ContextoDestinoEvidencia } from './ficha-atajo';
import { MiniLinea } from './ficha-minilinea';
import { PanelPropiedades } from './ficha-propiedades';
import { vecinos } from './ficha-recorrido';
import { Icono } from './iconos';
import { NOMBRE_ROL } from './modelo';
import { dia, EstadoChip, Hora, Prioridad } from './piezas';
import { usarTablero } from './usarTablero';
import { escribirVista, leerPreferencia, leerVista, nocheActual, NOMBRE_SECCION, sumarDias } from './vista';
import './tablero.css';
import './ficha.css';

/** Ventana en la que se busca una ficha abierta por enlace sin rango cuyo trabajo no es de esta noche. */
const VENTANA_FICHA = { antes: 14, despues: 8 } as const;

/**
 * Ficha que debe recibir el foco al montarse tras J/K o anterior/siguiente (sobrevive al nuevo montaje de la ruta):
 * J/K lo llevan al título; los botones, al mismo control (o al otro si ya no hay más trabajos en ese sentido).
 */
type ControlRecorrido = 'titulo' | 'anterior' | 'siguiente';
let fichaPorEnfocar: { id: string; control: ControlRecorrido } | null = null;
/** Un clic que navega en esta pestaña (sin Ctrl, Cmd, Mayús ni botón central). */
const clicSimple = (evento: React.MouseEvent) => evento.button === 0 && !evento.ctrlKey && !evento.metaKey && !evento.shiftKey && !evento.altKey;

export default function Ficha() {
  return <FichaTrabajo />;
}

/** Sección de campo con la que se abre la ficha desde `/inspeccion/:id` o `/entrega/:id` (ADR 0011, TMP-96). */
export type SeccionCampo = 'inspeccion' | 'entrega';

/**
 * Ficha del trabajo. En móvil sigue el lenguaje DePaso (cabecera con estado en pastilla, minilínea, tarjetas y una barra
 * flotante con UNA acción); en escritorio conserva el patrón Dex (columna principal y panel de propiedades).
 * Inspección y Entrega viven dentro, sin cambiar de ruta. Con `seccion` la ficha abre en esa sección; si el trabajo no
 * está en el tablero de este rol (la demo, otra empresa, sin red ni copia) se muestra solo esa sección con su propio h1,
 * porque Inspección funciona sin señal con la copia del teléfono aunque el tablero no la tenga.
 */
export function FichaTrabajo({ seccion }: { seccion?: SeccionCampo }) {
  const { id = '' } = useParams();
  const { state } = useLocation();
  const altaConfirmada = state?.altaConfirmada === true;
  const rol = useRolSimulado();
  const [parametros] = useSearchParams();
  const vista = useMemo(() => leerVista(parametros, leerPreferencia()), [parametros]);
  // En vivo: el estado, la cadena y los conteos de la ficha siguen al registro sin recargar.
  const { lectura: lecturaNoche, recargar } = usarTablero(rol, vista.filtros.desde, vista.filtros.hasta, { vivo: true });
  // Un enlace a un trabajo de otra noche: el servidor lo busca por id en una ventana de días con el mismo
  // alcance de sesión, en vez de declararlo ausente. El adaptador solo lee una noche, así que ahí no se intenta.
  const hoy = useSesionSimulada()?.nocheDemo ?? nocheActual();
  const enNoche = lecturaNoche.estado === 'lista' && lecturaNoche.tablero.trabajos.some((candidato) => candidato.id === id);
  // También con rango en la URL (la búsqueda y «Esta noche» lo llevan): el rango es el encuadre de regreso, no un límite.
  const buscarAmplio = lecturaNoche.estado === 'lista' && lecturaNoche.origen === 'servidor' && !enNoche;
  const { lectura: lecturaAmplia } = usarTablero(
    rol, sumarDias(hoy, -VENTANA_FICHA.antes), sumarDias(hoy, VENTANA_FICHA.despues), { activo: buscarAmplio },
  );
  const usaAmplia = buscarAmplio && lecturaAmplia.estado !== 'error';
  const lectura = usaAmplia ? lecturaAmplia : lecturaNoche;
  const titulo = useRef<HTMLHeadingElement>(null);
  const altaEnfocada = useRef<string | null>(null);
  const tablero = lectura.estado === 'lista' ? lectura.tablero : undefined;
  const trabajos = useMemo(() => tablero?.trabajos ?? [], [tablero]);
  const trabajo = trabajos.find((candidato) => candidato.id === id);
  const consulta = parametros.toString();
  const sufijo = consulta ? `?${consulta}` : '';

  // Mismo orden que la lista de la que se viene: sección, filtros, orden y grupos.
  const enVista = useMemo(() => {
    if (!tablero) return [];
    const visibles = ordenar(filtrar(trabajos, vista, { rol, noche: tablero.desde }), vista.orden);
    return agrupar(visibles, vista.agrupar, vista.sub).flatMap((grupo) => grupo.subgrupos ? grupo.subgrupos.flatMap(({ trabajos: t }) => t) : grupo.trabajos);
  }, [tablero, trabajos, vista, rol]);
  // Último lugar del trabajo en la vista: si el registro en vivo lo saca de ella mientras se lee, el recorrido sigue
  // en el mismo encuadre desde ese lugar (FLUJOS-DEX, «Página»). Abierto desde fuera de la vista, recorre el tablero.
  const indiceEnVista = enVista.findIndex((candidato) => candidato.id === id);
  const [lugar, setLugar] = useState<{ id: string; indice: number } | null>(null);
  // Hallazgo con evidencia pendiente que este rol puede subir: sin él, ningún comentario ofrece el atajo (P2-2).
  const [destinoEvidencia, setContextoDestinoEvidencia] = useState<string | null>(null);
  if (indiceEnVista >= 0 && (lugar?.id !== id || lugar.indice !== indiceEnVista)) setLugar({ id, indice: indiceEnVista });
  const lugarPrevio = lugar?.id === id ? lugar.indice : null;
  const todoElTablero = indiceEnVista < 0 && lugarPrevio === null;
  const recorrido = useMemo(() => todoElTablero ? ordenar(trabajos, vista.orden) : enVista, [todoElTablero, trabajos, vista.orden, enVista]);
  const { indice, anterior, siguiente } = vecinos(recorrido, id, todoElTablero ? null : lugarPrevio);
  // En la ventana amplia los conteos no corresponderían a la noche que abre cada enlace: sin contadores en vez de
  // cifras que no constan, como hace el tablero.
  const cuentas = useMemo(() => tablero && !usaAmplia ? contarSecciones(trabajos, { rol, noche: tablero.desde }) : null,
    [tablero, trabajos, rol, usaAmplia]);
  const porId = useMemo(() => new Map(trabajos.map((t) => [t.id, t])), [trabajos]);

  useEffect(() => {
    if (trabajo) document.title = `${trabajo.referencia} · ${MARCA.descriptor}`;
  }, [trabajo]);

  // Atajos de Dex en la ficha (ESPEC-TABLERO §5): J siguiente, K anterior, M enfoca el comentario.
  // Solo con el foco dentro de la ficha (WCAG 2.1.4) y fuera de campos.
  const navegar = useNavigate();
  // La carcasa enfoca <main> al cambiar de ruta (en su efecto, después de los de la ficha, que además se vuelve a
  // montar): tras J, K o un alta confirmada el título recibe el foco cuando la ficha está lista.
  useEffect(() => {
    const enfocarAlta = altaConfirmada && altaEnfocada.current !== id;
    if (fichaPorEnfocar?.id !== id && !enfocarAlta) return;
    const control: ControlRecorrido = fichaPorEnfocar?.id === id ? fichaPorEnfocar.control : 'titulo';
    let cuadro = requestAnimationFrame(() => {
      cuadro = requestAnimationFrame(() => {
        if (!titulo.current) return;
        if (enfocarAlta) altaEnfocada.current = id;
        fichaPorEnfocar = null;
        const otro = control === 'anterior' ? 'siguiente' : 'anterior';
        const destino = control === 'titulo' ? titulo.current
          : document.querySelector<HTMLElement>(`a[data-recorrer="${control}"]`)
            ?? document.querySelector<HTMLElement>(`a[data-recorrer="${otro}"]`) ?? titulo.current;
        destino.focus({ preventScroll: control === 'titulo' });
      });
    });
    return () => cancelAnimationFrame(cuadro);
  }, [altaConfirmada, id, trabajo]);
  const alTeclear = (evento: ReactKeyboardEvent<HTMLElement>) => {
    const objetivo = evento.target as HTMLElement;
    if (evento.ctrlKey || evento.metaKey || evento.altKey || objetivo.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return;
    const destino = evento.key === 'j' ? siguiente : evento.key === 'k' ? anterior : undefined;
    if (destino) {
      evento.preventDefault();
      fichaPorEnfocar = { id: destino.id, control: 'titulo' };
      navegar(`/trabajo/${encodeURIComponent(destino.id)}${sufijo}`, { replace: true });
    } else if (evento.key === 'm') {
      evento.preventDefault();
      document.getElementById('tb-comentario')?.focus();
    }
  };

  const volver = (
    <Link className="tb-volver" to={`/trabajos${sufijo}`} state={ESTADO_NAVEGACION}>
      <Icono.volver />
      {NOMBRE_SECCION[vista.seccion]}
    </Link>
  );

  // Desde `/inspeccion/:id` o `/entrega/:id`, el foco va al encabezado de esa sección en cuanto la ficha está lista.
  // Doble cuadro: la carcasa enfoca <main> y sube al inicio en su efecto, que corre después de los de la ficha.
  const seccionEnfocada = useRef<string | null>(null);
  const nivel = trabajo || lectura.estado === 'cargando' ? 2 : 1;
  const hayTrabajo = Boolean(trabajo);
  useEffect(() => {
    if (!seccion || (!hayTrabajo && nivel !== 1)) return;
    const destino = hayTrabajo ? (seccion === 'inspeccion' ? 'fm-inspeccion' : 'tb-entrega')
      : (seccion === 'inspeccion' ? 'titulo-inspeccion' : 'titulo-entrega');
    const clave = `${id}:${destino}`;
    if (seccionEnfocada.current === clave) return;
    let cuadro = requestAnimationFrame(() => {
      cuadro = requestAnimationFrame(() => {
        const encabezado = document.getElementById(destino);
        if (!encabezado) return;
        // Si la persona ya movió el foco (abrió el rol, un menú o un campo), no se le quita: solo se lleva desde
        // donde lo dejó la carcasa al cambiar de ruta.
        const activo = document.activeElement;
        seccionEnfocada.current = clave;
        if (!activo || activo === document.body || activo.tagName === 'MAIN') irASeccion(encabezado, false);
      });
    });
    return () => cancelAnimationFrame(cuadro);
  }, [seccion, hayTrabajo, nivel, id]);

  if (!seccion && !trabajo) {
    if (lectura.estado !== 'lista') {
      return (
        <section className="pantalla tb-ficha">
          {volver}
          <p className="tb-vacio fm-estado" role="status">{lectura.estado === 'cargando' ? 'Cargando el trabajo…' : ''}</p>
          <p className="tb-vacio fm-estado" role="alert">{lectura.estado === 'error' ? lectura.mensaje : ''}</p>
          {lectura.estado === 'error' && <button type="button" className="tb-boton" onClick={recargar}>Reintentar</button>}
        </section>
      );
    }
    return (
      <section className="pantalla tb-ficha">
        {volver}
        <h1>Trabajo no encontrado</h1>
        <p className="tb-vacio">
          Este trabajo no está en el tablero del rol {NOMBRE_ROL[rol].toLowerCase()}
          {buscarAmplio ? ` entre el ${dia(`${sumarDias(hoy, -VENTANA_FICHA.antes)}T17:00:00Z`)} y el ${dia(`${sumarDias(hoy, VENTANA_FICHA.despues)}T17:00:00Z`)}` : ' de la noche que se consultó'}.
          {' '}Puede ser de otra empresa o de otra fecha: búscalo en «Todos» con el filtro de fecha.
        </p>
      </section>
    );
  }

  // Con el trabajo a la vista, Inspección y Entrega son secciones de la ficha (h2 propio, sus encabezados un nivel
  // más abajo). Sin él, la sección pedida se muestra sola con su h1. Cada pieza ocupa siempre la misma posición del
  // árbol: cuando llega el tablero, la inspección ya abierta no se vuelve a montar ni pierde lo escrito.
  const verInspeccion = trabajo || seccion === 'inspeccion';
  const verEntrega = trabajo || seccion === 'entrega';
  const accion = trabajo ? accionPrincipal(trabajo, rol) : null;

  return (
    <ContextoDestinoEvidencia.Provider value={destinoEvidencia}>
    <section
      className="pantalla tb-ficha fm-ficha"
      data-con-barra={accion ? '' : undefined}
      data-con-marco={trabajo ? '' : undefined}
      aria-labelledby={trabajo ? 'tb-ficha-titulo' : undefined}
      onKeyDown={trabajo ? alTeclear : undefined}
    >
      {trabajo && <LateralFicha vista={vista} parametros={parametros} hoy={hoy} cuentas={cuentas} />}
      <div className="tb-ficha-barra">
        {volver}
        {trabajo && (
          <nav className="fm-miga" aria-label="Ruta del trabajo">
            <Link className="tb-volver" to={`/trabajos?${escribirVista({ ...vista, seccion: 'todos' }, parametros)}`}>Todos</Link>
            <Icono.abrir />
            <span className="tb-ref" aria-current="page">{trabajo.referencia}</span>
          </nav>
        )}
        {trabajo ? (
          <nav className="tb-ficha-nav" aria-label="Recorrer trabajos">
            <span className="tb-dato" aria-live="polite">{indice >= 0 ? `${indice + 1} de ${recorrido.length}` : 'Fuera de esta vista'}</span>
            {/* Recorrer sustituye la entrada del historial: «Atrás» vuelve a la lista con su encuadre, no ficha a ficha. */}
            {anterior ? (
              <Link className="tb-boton tb-boton-icono" to={`/trabajo/${encodeURIComponent(anterior.id)}${sufijo}`} replace data-recorrer="anterior"
                onClick={(evento) => { if (clicSimple(evento)) fichaPorEnfocar = { id: anterior.id, control: 'anterior' }; }} aria-label={`Anterior: ${anterior.referencia}`}>
                <Icono.anterior />
              </Link>
            ) : <button type="button" className="tb-boton tb-boton-icono" disabled aria-label="No hay trabajo anterior"><Icono.anterior /></button>}
            {siguiente ? (
              <Link className="tb-boton tb-boton-icono" to={`/trabajo/${encodeURIComponent(siguiente.id)}${sufijo}`} replace data-recorrer="siguiente"
                onClick={(evento) => { if (clicSimple(evento)) fichaPorEnfocar = { id: siguiente.id, control: 'siguiente' }; }} aria-label={`Siguiente: ${siguiente.referencia}`}>
                <Icono.siguiente />
              </Link>
            ) : <button type="button" className="tb-boton tb-boton-icono" disabled aria-label="No hay trabajo siguiente"><Icono.siguiente /></button>}
          </nav>
        ) : null}
      </div>

      <div className="tb-ficha-rejilla">
        <div className="tb-ficha-principal">
          {trabajo && accion ? (
            <header className="tb-ficha-seccion fm-cabecera">
              <p className="tb-ref tb-ficha-ref">{trabajo.referencia}</p>
              <div className="fm-cabecera-identidad">
                <h1 id="tb-ficha-titulo" ref={titulo} tabIndex={-1}
                  aria-describedby={altaConfirmada ? 'tb-ficha-alta-confirmada' : undefined}>{trabajo.titulo}</h1>
                {altaConfirmada && <p id="tb-ficha-alta-confirmada" className="visualmente-oculto">Trabajo guardado.</p>}
                <p className="fm-cabecera-donde">
                  <strong>{trabajo.zona}</strong>
                  {' · '}{trabajo.via === null ? 'vía: dato pendiente' : trabajo.via === 'ambas' ? 'Ambas vías' : `Vía ${trabajo.via}`}
                </p>
              </div>
              <div className="tb-ficha-esenciales" role="group" aria-label="Resumen del trabajo">
                <EstadoChip estado={trabajo.estado} />
                <span className="tb-chip"><Prioridad prioridad={trabajo.prioridad} /></span>
                <span className="tb-chip"><Hora trabajo={trabajo} /></span>
                <span className="tb-chip">{trabajo.empresa}</span>
              </div>
              <BarraAccion accion={accion} puedeComentar={lectura.estado === 'lista' && lectura.admiteComentarios} />
            </header>
          ) : (
            <div className="fm-sin-ficha">
              {lectura.estado === 'error' && <button type="button" className="tb-boton" onClick={recargar}>Reintentar</button>}
            </div>
          )}

          {trabajo ? <MiniLinea trabajo={trabajo} trabajos={trabajos} /> : null}

          {trabajo ? (
            <section className="tb-ficha-seccion" aria-labelledby="tb-plan">
              <h2 id="tb-plan">Actividad del plan</h2>
              <p>{trabajo.descripcion ?? trabajo.titulo}</p>
              <p className="tb-suave">
                {trabajo.fuente ? `Fuente: ${trabajo.fuente.plan}${trabajo.fuente.pagina ? `, página ${trabajo.fuente.pagina}` : ''}.` : 'Fuente del plan: dato pendiente.'}
                {' '}{trabajo.horaConsta ? null : 'La hora no consta en el plan.'}
              </p>
              <FallasParecidas key={`${id}:${rol}`} intervencionId={id} actor={rol} />
            </section>
          ) : null}

          {trabajo?.conflictos.length ? (
            <section className="tb-ficha-seccion" aria-labelledby="tb-conflictos">
              <h2 id="tb-conflictos">Conflictos</h2>
              <ul className="tb-conflictos">
                {trabajo.conflictos.map((conflicto) => {
                  const otro = porId.get(conflicto.con);
                  const tono = conflicto.severidad === 'bloquea' ? 'peligro' : 'ambar';
                  return (
                    <li key={`${conflicto.codigo}-${conflicto.con}`} className="tb-conflicto" data-tono={tono}>
                      <p className="tb-conflicto-cabeza">
                        <span className="tb-chip tb-aviso" data-tono={tono}>{conflicto.codigo}</span>
                        <strong>{conflicto.severidad === 'bloquea' ? 'Bloquea la autorización' : conflicto.severidad === 'alerta' ? 'Alerta' : 'Por confirmar: falta un dato'}</strong>
                      </p>
                      <p>{conflicto.regla}</p>
                      <p className="tb-suave">
                        {otro ? <>Con <Link to={`/trabajo/${encodeURIComponent(otro.id)}${sufijo}`}>{otro.referencia}</Link> ({otro.empresa}). </> : null}
                        Regla configurable · validar con el Metro.
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {verInspeccion ? (
            <section className="tb-ficha-seccion fm-campo" data-nivel={nivel} aria-labelledby={nivel === 2 ? 'fm-inspeccion' : undefined}>
              {nivel === 2 ? <h2 id="fm-inspeccion" tabIndex={-1}>Inspección</h2> : null}
              {trabajo ? (
                <p className="tb-suave fm-campo-resumen">
                  {trabajo.checklistPendiente === null
                    ? 'Funciona también sin señal, con la copia guardada en este teléfono.'
                    : trabajo.checklistPendiente === 0 ? 'Todos los puntos respondidos.' : `${trabajo.checklistPendiente} ${trabajo.checklistPendiente === 1 ? 'punto' : 'puntos'} por responder.`}
                  {trabajo.hallazgosAbiertos ? ` ${trabajo.hallazgosAbiertos} ${trabajo.hallazgosAbiertos === 1 ? 'hallazgo abierto' : 'hallazgos abiertos'}${trabajo.criticosAbiertos ? `, ${trabajo.criticosAbiertos} ${trabajo.criticosAbiertos === 1 ? 'crítico' : 'críticos'}` : ''}.` : ''}
                </p>
              ) : null}
              <Inspeccion key={id} id={id} nivel={nivel} alVerEntrega={trabajo ? () => irASeccion('entrega') : undefined} />
            </section>
          ) : null}

          {verEntrega ? (
            <section className="tb-ficha-seccion fm-campo" data-nivel={nivel} aria-labelledby={nivel === 2 ? 'tb-entrega' : undefined}>
              {nivel === 2 ? <h2 id="tb-entrega" tabIndex={-1}>Entrega de vía</h2> : null}
              {trabajo ? <CadenaRieles trabajo={trabajo} /> : null}
              <Entrega key={`${id}:${rol}`} id={id} rol={rol} nivel={nivel} alCambiarDestino={setContextoDestinoEvidencia} />
            </section>
          ) : null}

          {/* Después de la sección, para no empujar la acción de campo fuera de la primera vista ni moverla al terminar
              de cargar (TMP-52 P1-4). */}
          {!trabajo && (
            <p className="tb-suave fm-estado" role="status">
              {lectura.estado === 'cargando' ? 'Cargando el trabajo…' : lectura.estado === 'error' ? lectura.mensaje : ''}
            </p>
          )}
          {!trabajo && lectura.estado === 'lista' ? (
            <p className="tb-nota">
              Este trabajo no está en el tablero del rol {NOMBRE_ROL[rol].toLowerCase()}. Aquí ves solo su {seccion === 'entrega' ? 'entrega de vía' : 'inspección'}.
            </p>
          ) : null}

          {trabajo ? <Actividad key={`${rol}:${trabajo.id}`} trabajo={trabajo} rol={rol} puedeComentar={lectura.estado === 'lista' && lectura.admiteComentarios} /> : null}
        </div>

        {trabajo ? (
          <PanelPropiedades trabajo={trabajo} />
        ) : null}
      </div>
    </section>
    </ContextoDestinoEvidencia.Provider>
  );
}
