import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { opcionesFiltro } from './agrupar';
import { Icono } from './iconos';
import type { TrabajoTablero } from './modelo';
import {
  AGRUPACIONES, ATAJOS_FECHA, atajoDe, COMPLETADOS_OPCIONES, contarFiltros, FILTROS_VACIOS, NOMBRE_ATAJO, nocheActual, ORDENES, PROPIEDADES, rangoDe,
  VISTA_INICIAL,
  type Agrupacion, type Completados, type EstadoVista, type Filtros, type Orden, type Propiedad,
} from './vista';

const NOMBRE_AGRUPACION: Record<Agrupacion, string> = {
  estado: 'Estado', empresa: 'Empresa', sistema: 'Sistema', zona: 'Zona', prioridad: 'Prioridad', ninguno: 'Ninguno',
};
const NOMBRE_ORDEN: Record<Orden, string> = { prioridad: 'Prioridad', hora: 'Hora', actualizado: 'Actualizado' };
const NOMBRE_COMPLETADOS: Record<Completados, string> = {
  todos: 'Todos', dia: 'Último día', semana: 'Última semana', mes: 'Último mes', ninguno: 'Ninguno',
};
export const NOMBRE_PROPIEDAD: Record<Propiedad, string> = {
  referencia: 'Referencia', estado: 'Estado', prioridad: 'Prioridad', etiquetas: 'Etiquetas', empresa: 'Empresa',
  zona: 'Zona', sistema: 'Sistema', hora: 'Hora', actualizado: 'Actualizado', comentarios: 'Comentarios',
};

/**
 * Opción excluyente como selector nativo en un renglón, rótulo a la izquierda (r2 P2-3, Dex 20–21): ocupa un renglón
 * en vez de dos o tres de pastillas. En el teléfono abre la rueda del sistema; con teclado, flechas y letras de serie.
 */
function Selector<T extends string>({ rotulo, id, opciones, valor, textos, alCambiar }: {
  rotulo: string;
  id: string;
  opciones: readonly T[];
  valor: T;
  textos: Record<T, string>;
  alCambiar: (valor: T) => void;
}) {
  return (
    <div className="tb-menu-selector">
      <label htmlFor={id}>{rotulo}</label>
      <select id={id} value={valor} onChange={(evento) => alCambiar(evento.target.value as T)}>
        {opciones.map((opcion) => <option key={opcion} value={opcion}>{textos[opcion]}</option>)}
      </select>
    </div>
  );
}

export function MenuVista({ vista, alCambiar }: { vista: EstadoVista; alCambiar: (cambio: Partial<EstadoVista>) => void }) {
  const id = useId();
  // P2-1: el menú solo ofrece lo que la vista dibuja. El Tablero no subagrupa y sus columnas siempre son grupos:
  // «Ninguno» se dibujaría por estado, así que allí no se ofrece y se marca Estado.
  const enTablero = vista.vista === 'tablero';
  const agrupacion = enTablero && vista.agrupar === 'ninguno' ? 'estado' : vista.agrupar;
  const cambiados = Number(agrupacion !== VISTA_INICIAL.agrupar) + Number(!enTablero && vista.sub !== VISTA_INICIAL.sub)
    + Number(vista.orden !== VISTA_INICIAL.orden) + Number(vista.completados !== VISTA_INICIAL.completados);
  return (
    <Popover>
      <PopoverTrigger className="tb-boton tb-boton-herramienta">
        <Icono.vista />
        <span>Vista</span>
        {cambiados ? <span className="tb-insignia" aria-label={`${cambiados} ajustes cambiados`}>{cambiados}</span> : null}
      </PopoverTrigger>
      <PopoverContent className="tb-menu" side="bottom" align="end" sideOffset={6}>
        <PopoverTitle className="tb-menu-titulo">Vista</PopoverTitle>
        <div className="tb-menu-selectores">
          <Selector rotulo={enTablero ? 'Columnas por' : 'Agrupar por'} id={`${id}-agrupar`}
            opciones={enTablero ? AGRUPACIONES.filter((opcion) => opcion !== 'ninguno') : AGRUPACIONES} valor={agrupacion} textos={NOMBRE_AGRUPACION}
            alCambiar={(agrupar) => alCambiar({ agrupar, sub: vista.sub === agrupar ? 'ninguno' : vista.sub })} />
          {vista.vista === 'lista' ? (
            <Selector rotulo="Subagrupar por" id={`${id}-sub`} opciones={AGRUPACIONES.filter((opcion) => opcion !== vista.agrupar || opcion === 'ninguno')}
              valor={vista.sub} textos={NOMBRE_AGRUPACION} alCambiar={(sub) => alCambiar({ sub })} />
          ) : null}
          <Selector rotulo="Ordenar por" id={`${id}-orden`} opciones={ORDENES} valor={vista.orden} textos={NOMBRE_ORDEN} alCambiar={(orden) => alCambiar({ orden })} />
          <Selector rotulo="Completados" id={`${id}-completados`} opciones={COMPLETADOS_OPCIONES} valor={vista.completados} textos={NOMBRE_COMPLETADOS}
            alCambiar={(completados) => alCambiar({ completados })} />
        </div>
        {enTablero ? <p className="tb-nota tb-menu-nota">Subagrupar está disponible en la vista Lista.</p> : null}
        <fieldset className="tb-menu-campo">
          <legend className="tb-menu-rotulo">Propiedades visibles</legend>
          <div className="tb-pastillas">
            {PROPIEDADES.map((propiedad) => (
              <label key={propiedad} className="tb-pastilla tb-pastilla-casilla">
                <input
                  type="checkbox"
                  checked={vista.props.includes(propiedad)}
                  onChange={(evento) => alCambiar({
                    props: evento.target.checked
                      ? PROPIEDADES.filter((p) => p === propiedad || vista.props.includes(p))
                      : vista.props.filter((p) => p !== propiedad),
                  })}
                />
                <span>{NOMBRE_PROPIEDAD[propiedad]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="tb-menu-pie">
          <button
            type="button"
            className="tb-boton tb-boton-fantasma"
            onClick={() => alCambiar({
              agrupar: VISTA_INICIAL.agrupar, sub: VISTA_INICIAL.sub, orden: VISTA_INICIAL.orden, completados: VISTA_INICIAL.completados, props: VISTA_INICIAL.props,
            })}
          >
            Volver a lo inicial
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

type CampoLista = 'estado' | 'empresa' | 'sistema' | 'zona' | 'prioridad';
const CAMPOS: Array<{ campo: CampoLista; nombre: string }> = [
  { campo: 'estado', nombre: 'Estado' },
  { campo: 'empresa', nombre: 'Empresa' },
  { campo: 'sistema', nombre: 'Sistema' },
  { campo: 'zona', nombre: 'Zona' },
  { campo: 'prioridad', nombre: 'Prioridad' },
];

const normalizar = (texto: string) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function MenuFiltro({ filtros, trabajos, alCambiar, hoy = nocheActual() }: {
  filtros: Filtros;
  trabajos: readonly TrabajoTablero[];
  alCambiar: (filtros: Filtros) => void;
  /** Noche actual según el servidor (la del reloj si aún no se leyó). */
  hoy?: string;
}) {
  const [busqueda, setBusqueda] = useState('');
  const buscador = useRef<HTMLInputElement>(null);
  const [abierto, setAbierto] = useState<CampoLista | null>('estado');
  const activos = contarFiltros(filtros);
  const opciones = useMemo(() => Object.fromEntries(CAMPOS.map(({ campo }) => [campo, opcionesFiltro(trabajos, campo)])) as Record<CampoLista, ReturnType<typeof opcionesFiltro>>, [trabajos]);
  const termino = normalizar(busqueda.trim());

  const alternar = (campo: CampoLista, valor: string, marcado: boolean) => {
    const actuales = filtros[campo] as string[];
    alCambiar({ ...filtros, [campo]: marcado ? [...actuales, valor] : actuales.filter((v) => v !== valor) });
  };

  const casillas = (campo: CampoLista, lista: ReturnType<typeof opcionesFiltro>): ReactNode => (
    <ul className="tb-menu-opciones">
      {lista.map(({ valor, titulo, cuenta }) => (
        <li key={valor}>
          <label className="tb-casilla">
            <input type="checkbox" checked={(filtros[campo] as string[]).includes(valor)} onChange={(evento) => alternar(campo, valor, evento.target.checked)} />
            <span className="tb-casilla-texto">{titulo}</span>
            <span className="tb-casilla-cuenta">{cuenta}</span>
          </label>
        </li>
      ))}
    </ul>
  );

  const avisos = (
    <ul className="tb-menu-opciones">
      {(['conflicto', 'critico'] as const).filter((clave) => !termino || normalizar(clave === 'conflicto' ? 'con conflicto' : 'hallazgo crítico abierto').includes(termino)).map((clave) => (
        <li key={clave}>
          <label className="tb-casilla">
            <input type="checkbox" checked={filtros[clave]} onChange={(evento) => alCambiar({ ...filtros, [clave]: evento.target.checked })} />
            <span className="tb-casilla-texto">{clave === 'conflicto' ? 'Con conflicto' : 'Hallazgo crítico abierto'}</span>
            <span className="tb-casilla-cuenta">{trabajos.filter((t) => (clave === 'conflicto' ? t.conflictos.length > 0 : t.criticosAbiertos > 0)).length}</span>
          </label>
        </li>
      ))}
    </ul>
  );

  const atajo = atajoDe(filtros, hoy);
  const fechas = (
    <ul className="tb-menu-opciones" aria-label="Fecha">
      {ATAJOS_FECHA.filter((clave) => !termino || normalizar(`fecha ${NOMBRE_ATAJO[clave]}`).includes(termino)).map((clave) => (
        <li key={clave}>
          <label className="tb-casilla">
            <input type="radio" name="tb-filtro-fecha" checked={atajo === clave} onChange={() => alCambiar({ ...filtros, ...rangoDe(clave, hoy) })} />
            <span className="tb-casilla-texto">{NOMBRE_ATAJO[clave]}</span>
          </label>
        </li>
      ))}
      {!atajo && (filtros.desde || filtros.hasta) ? (
        <li className="tb-casilla tb-suave">Del {filtros.desde ?? '…'} al {filtros.hasta ?? '…'}</li>
      ) : null}
    </ul>
  );

  return (
    <Popover onOpenChange={(abierta) => { if (!abierta) setBusqueda(''); }}>
      <PopoverTrigger className="tb-boton tb-boton-herramienta" data-activo={activos > 0 || undefined} data-atajo="filtro">
        <Icono.filtro />
        <span>Filtro</span>
        {activos ? <span className="tb-insignia" aria-label={`${activos} filtros activos`}>{activos}</span> : null}
      </PopoverTrigger>
      <PopoverContent className="tb-menu tb-menu-filtro" side="bottom" align="end" sideOffset={6} initialFocus={() => buscador.current}>
        <PopoverTitle className="visualmente-oculto">Filtrar trabajos</PopoverTitle>
        <div className="tb-menu-buscar">
          <input
            ref={buscador}
            type="search"
            className="tb-campo"
            placeholder="Buscar un filtro…"
            aria-label="Buscar entre los filtros"
            value={busqueda}
            onChange={(evento) => setBusqueda(evento.target.value)}
          />
        </div>
        <div className="tb-menu-cuerpo">
          {termino ? (
            <>
              {CAMPOS.map(({ campo, nombre }) => {
                const coinciden = opciones[campo].filter(({ titulo }) => normalizar(titulo).includes(termino) || normalizar(nombre).includes(termino));
                return coinciden.length ? (
                  <section key={campo} className="tb-menu-seccion" aria-label={nombre}>
                    <h3 className="tb-menu-rotulo">{nombre}</h3>
                    {casillas(campo, coinciden)}
                  </section>
                ) : null;
              })}
              <section className="tb-menu-seccion" aria-label="Avisos">{avisos}</section>
              <section className="tb-menu-seccion" aria-label="Fecha">{fechas}</section>
            </>
          ) : (
            <>
              <section className="tb-menu-seccion" aria-label="Avisos">
                <h3 className="tb-menu-rotulo">Avisos</h3>
                {avisos}
              </section>
              <section className="tb-menu-seccion" aria-label="Fecha">
                <h3 className="tb-menu-rotulo">Fecha</h3>
                {fechas}
              </section>
              {CAMPOS.map(({ campo, nombre }) => {
                const marcados = filtros[campo].length;
                const desplegado = abierto === campo;
                return (
                  <section key={campo} className="tb-menu-seccion">
                    <h3 className="tb-menu-rotulo-boton">
                      <button type="button" aria-expanded={desplegado} onClick={() => setAbierto(desplegado ? null : campo)}>
                        <span>{nombre}</span>
                        {marcados ? <span className="tb-insignia">{marcados}</span> : null}
                        <Icono.abrir className="tb-grupo-flecha" />
                      </button>
                    </h3>
                    {desplegado ? casillas(campo, opciones[campo]) : null}
                  </section>
                );
              })}
            </>
          )}
        </div>
        {activos ? (
          <div className="tb-menu-pie">
            <button type="button" className="tb-boton tb-boton-fantasma" onClick={() => alCambiar(FILTROS_VACIOS)}>Quitar los {activos} filtros</button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
