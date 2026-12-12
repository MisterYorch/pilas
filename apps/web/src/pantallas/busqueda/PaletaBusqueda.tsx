import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { BriefcaseIcon } from '@phosphor-icons/react/Briefcase';
import { ChatCircleTextIcon } from '@phosphor-icons/react/ChatCircleText';
import { ClipboardTextIcon } from '@phosphor-icons/react/ClipboardText';
import { FileTextIcon } from '@phosphor-icons/react/FileText';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/MagnifyingGlass';
import { RowsIcon } from '@phosphor-icons/react/Rows';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@ui-sdk/react/dialog';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import type { DocumentoBusqueda } from '../../../../../packages/dominio/src/busqueda/index.js';
import { LIMITE_BUSQUEDA } from '../../../../../packages/dominio/src/asistente/index.js';
import { abrirGuia } from '../../asistente/apertura';
import { usarAtajoDialogo } from '../../carcasa/atajos';
import { Boton, atributosBoton } from '../../ui/Boton';
import { IconoChevronDerecha, IconoCerrar, IconoFlechaDerecha, IconoVisto } from '../../ui/iconos';
import { EVENTO_ABRIR_PALETA } from './apertura';
import { modosBusqueda, nombresTipo, usarResultadosBusqueda } from './cliente';
import './busqueda.css';

type Tipo = DocumentoBusqueda['tipo'];
type Filtro = 'todo' | 'trabajos' | 'actividades' | 'checklist' | 'documentos';

const titulo = 'Buscar trabajos o preguntar a Pilas';
const filtros: Record<Filtro, { nombre: string; tipos: readonly Tipo[] }> = {
  todo: { nombre: 'Todo', tipos: [] },
  trabajos: { nombre: 'Trabajos', tipos: ['intervencion'] },
  actividades: { nombre: 'Actividades', tipos: ['actividad'] },
  checklist: { nombre: 'Lista de chequeo', tipos: ['checklist'] },
  documentos: { nombre: 'Documentos', tipos: ['falla', 'incidente', 'regla', 'hallazgo'] },
};
const grupos = [
  { tipo: 'intervencion', nombre: 'Trabajos', Icono: BriefcaseIcon },
  { tipo: 'actividad', nombre: 'Actividades', Icono: RowsIcon },
  { tipo: 'checklist', nombre: 'Lista de chequeo', Icono: ClipboardTextIcon },
  { tipo: 'falla', nombre: 'Fallas', Icono: FileTextIcon },
  { tipo: 'incidente', nombre: 'Incidentes', Icono: FileTextIcon },
  { tipo: 'regla', nombre: 'Reglas', Icono: FileTextIcon },
  { tipo: 'hallazgo', nombre: 'Hallazgos', Icono: FileTextIcon },
] as const;

function Coincidencia({ texto, patron }: { texto: string; patron: RegExp }) {
  return texto.split(patron).map((parte, indice) => indice % 2 ? <mark key={indice}>{parte}</mark> : parte);
}

function GrupoResultados({ grupo, documentos, patron, encuadre, alNavegar }: {
  grupo: (typeof grupos)[number]; documentos: readonly DocumentoBusqueda[]; patron: RegExp;
  encuadre: string; alNavegar: (evento: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const id = useId();
  const { Icono } = grupo;
  return (
    <section role="group" aria-labelledby={id} className="busqueda-grupo">
      <h3 id={id}>{grupo.nombre}</h3>
      <ul className="busqueda-resultados">
        {documentos.map((doc) => {
          const etiqueta = <>
            <span className="busqueda-resultado-icono"><Icono size={18} aria-hidden="true" /></span>
            <span className="busqueda-resultado-texto">
              <span className="busqueda-resultado-titulo"><Coincidencia texto={doc.titulo} patron={patron} /></span>
              <span className="busqueda-resultado-meta">
                {doc.referencia && <><code><Coincidencia texto={doc.referencia} patron={patron} /></code>{' · '}</>}
                <Coincidencia texto={doc.descripcion || nombresTipo[doc.tipo]} patron={patron} />
              </span>
            </span>
          </>;
          return (
            <li key={doc.id}>
              {doc.intervencionId
                ? <Link className="busqueda-resultado" data-busqueda-opcion
                    to={doc.hallazgoId
                      ? `/entrega/${encodeURIComponent(doc.intervencionId)}#hallazgo-${encodeURIComponent(doc.hallazgoId)}`
                      : `/trabajo/${encodeURIComponent(doc.intervencionId)}${encuadre}`} onClick={alNavegar}>
                    {etiqueta}<IconoChevronDerecha />
                  </Link>
                : <Collapsible>
                    <CollapsibleTrigger className="busqueda-resultado" data-busqueda-opcion>
                      {etiqueta}<IconoChevronDerecha className="busqueda-detalle-icono" />
                    </CollapsibleTrigger>
                    <CollapsiblePanel className="busqueda-detalle">
                      <Coincidencia texto={doc.descripcion ?? doc.titulo} patron={patron} />
                    </CollapsiblePanel>
                  </Collapsible>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function FormularioBusqueda({ actor, alNavegar, alPreguntar }: {
  actor: string; alNavegar: (evento: MouseEvent<HTMLAnchorElement>) => void; alPreguntar: (pregunta: string) => void;
}) {
  const [texto, setTexto] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todo');
  const entrada = useRef<HTMLInputElement>(null);
  const formulario = useRef<HTMLFormElement>(null);
  const { pathname, search } = useLocation();
  const encuadre = pathname === '/trabajos' || pathname.startsWith('/trabajo/') ? search : '';
  const consulta = texto.trim();
  const urls = useMemo(() => {
    if (!consulta) return undefined;
    const tipos = filtros[filtro].tipos;
    const params = new URLSearchParams({ q: consulta });
    return tipos.length
      ? tipos.map((tipo) => `/api/busqueda?${new URLSearchParams({ q: consulta, tipo })}`)
      : `/api/busqueda?${params}`;
  }, [consulta, filtro]);
  const { resultado, reintentar } = usarResultadosBusqueda(urls, actor, 220);
  const datos = resultado.estado === 'lista' ? resultado.datos : undefined;
  const cantidad = datos?.resultados.length ?? 0;
  const patron = new RegExp(`(${consulta.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')})`, 'iu');
  const aviso = !consulta ? 'Escribe un código, una actividad o una pregunta.'
    : resultado.estado === 'cargando' ? 'Buscando en el índice local…'
    : resultado.estado === 'error' ? 'No se pudo consultar la búsqueda local.'
    : cantidad === 0 ? 'No hay coincidencias. Prueba con otra palabra o cambia el filtro.'
    : cantidad === 1 ? '1 resultado' : `${cantidad} resultados`;

  function opciones() {
    return Array.from(formulario.current?.querySelectorAll<HTMLElement>('[data-busqueda-opcion]') ?? []);
  }

  function recorrer(evento: KeyboardEvent<HTMLFormElement>) {
    if (evento.altKey || evento.ctrlKey || evento.metaKey || evento.shiftKey || evento.nativeEvent.isComposing) return;
    const flecha = evento.key === 'ArrowDown' || evento.key === 'ArrowUp';
    const extremo = evento.key === 'Home' || evento.key === 'End';
    if (!flecha && !extremo) return;
    const controles = opciones();
    const desdeCampo = evento.target === entrada.current;
    const posicion = controles.indexOf(evento.target as HTMLElement);
    if (posicion < 0 && !(desdeCampo && flecha)) return;
    evento.preventDefault();
    const bajar = evento.key === 'ArrowDown';
    let siguiente: HTMLElement | undefined;
    if (extremo || desdeCampo) {
      siguiente = evento.key === 'Home' || bajar ? controles[0] : controles.at(-1);
    } else {
      siguiente = controles[posicion + (bajar ? 1 : -1)];
    }
    (siguiente ?? entrada.current)?.focus();
  }

  return (
    <form className="busqueda-formulario" ref={formulario} onKeyDown={recorrer} onSubmit={(evento) => {
      evento.preventDefault();
      if (consulta && resultado.estado !== 'cargando') opciones()[0]?.click();
    }}>
      <div className="busqueda-superior">
        <Field className="busqueda-campo">
          <FieldLabel className="busqueda-solo-lector">Texto de búsqueda</FieldLabel>
          <MagnifyingGlassIcon size={20} aria-hidden="true" />
          <Input ref={entrada} className="busqueda-control" data-busqueda-entrada type="search"
            placeholder="Código, actividad o pregunta"
            spellCheck={false} autoComplete="off" maxLength={LIMITE_BUSQUEDA} value={texto} onValueChange={setTexto}
            onKeyDown={(evento) => {
              if (evento.key === 'Enter' && evento.nativeEvent.isComposing) evento.preventDefault();
            }}
          />
        </Field>
        <div className="busqueda-filtros" role="group" aria-label="Tipo de resultado">
          {(Object.entries(filtros) as [Filtro, (typeof filtros)[Filtro]][]).map(([clave, { nombre }]) => (
            <Boton key={clave} variante={filtro === clave ? 'suave' : 'secundario'} forma="pastilla"
              icono={filtro === clave ? <IconoVisto tamano={16} /> : undefined} aria-pressed={filtro === clave}
              onClick={() => setFiltro(clave)}>
              {nombre}
            </Boton>
          ))}
        </div>
      </div>
      <div className="busqueda-contenido">
        <div className="busqueda-estado" role="status">
          <p>{aviso}</p>
          {datos && <p>{modosBusqueda[datos.modo]}</p>}
          {datos?.parcial && <p>Se buscó en parte del historial. Prueba con la orden o IOT completa.</p>}
        </div>
        {resultado.estado === 'error' && <Boton className="busqueda-reintentar" onClick={() => {
          entrada.current?.focus();
          reintentar();
        }}>Reintentar</Boton>}
        {grupos.map((grupo) => {
          const documentos = datos?.resultados.filter((doc) => doc.tipo === grupo.tipo);
          return documentos?.length ? <GrupoResultados key={grupo.tipo} grupo={grupo} documentos={documentos}
            encuadre={encuadre} patron={patron} alNavegar={alNavegar} /> : null;
        })}
      </div>
      <footer className="busqueda-pie">
        <Boton variante="fantasma" className="busqueda-preguntar" data-busqueda-opcion
          icono={<ChatCircleTextIcon size={20} aria-hidden="true" />} iconoFinal={<IconoFlechaDerecha />}
          onClick={() => alPreguntar(consulta)}>
          {consulta ? `Preguntar a Pilas: "${consulta}"` : 'Abrir guía de Pilas'}
        </Boton>
      </footer>
    </form>
  );
}

export function PaletaBusqueda({ actor, icono, ocultarDisparador = false }: {
  actor: string; icono?: ReactNode; ocultarDisparador?: boolean;
}) {
  const [abierta, setAbierta] = useState(false);
  const disparador = useRef<HTMLButtonElement>(null);
  const devolverAlContenido = useRef(false);
  const devolverAlOrigen = useRef<HTMLElement | null>(null);
  const preguntaPendiente = useRef<string | null>(null);

  function abrir(origen: Element | null) {
    devolverAlContenido.current = false;
    devolverAlOrigen.current = origen instanceof HTMLElement && origen !== document.body ? origen : disparador.current;
    preguntaPendiente.current = null;
    setAbierta(true);
  }

  const atajo = usarAtajoDialogo('K', disparador, () => abrir(document.activeElement));
  useEffect(() => {
    function abrirDesdeTablero(evento: Event) {
      if (evento instanceof CustomEvent && evento.detail instanceof HTMLButtonElement) abrir(evento.detail);
    }
    window.addEventListener(EVENTO_ABRIR_PALETA, abrirDesdeTablero);
    return () => window.removeEventListener(EVENTO_ABRIR_PALETA, abrirDesdeTablero);
  }, []);

  function focoDeVuelta() {
    const origen = devolverAlOrigen.current;
    if (!devolverAlContenido.current && origen?.isConnected && origen.getClientRects().length) return origen;
    if (!devolverAlContenido.current && disparador.current?.getClientRects().length) return disparador.current;
    return document.getElementById('contenido');
  }

  return (
    <Dialog open={abierta} onOpenChange={(valor, detalle) => {
      if (valor) abrir(detalle.event?.isTrusted ? disparador.current : document.activeElement);
      else setAbierta(false);
    }} onOpenChangeComplete={(valor) => {
      const pregunta = preguntaPendiente.current;
      if (valor || pregunta === null) return;
      preguntaPendiente.current = null;
      abrirGuia({ pregunta, origen: focoDeVuelta() });
    }}>
      <DialogTrigger ref={disparador} className={icono ? 'control barra-herramienta' : 'busqueda-boton'}
        hidden={ocultarDisparador} aria-label="Buscar" aria-keyshortcuts={atajo} title={icono ? 'Buscar' : undefined}>
        {icono ?? 'Buscar'}
      </DialogTrigger>
      <DialogContent className="busqueda-paleta" initialFocus="[data-busqueda-entrada]" finalFocus={focoDeVuelta}>
        <header className="busqueda-cabecera">
          <DialogTitle>{titulo}</DialogTitle>
          <DialogClose {...atributosBoton({ variante: 'fantasma' }, 'busqueda-cerrar')} aria-label="Cerrar" title="Cerrar">
            <IconoCerrar />
          </DialogClose>
        </header>
        {abierta && <FormularioBusqueda key={actor} actor={actor} alNavegar={(evento) => {
          if (evento.button !== 0 || evento.ctrlKey || evento.shiftKey || evento.altKey || evento.metaKey) return;
          devolverAlContenido.current = true;
          setAbierta(false);
        }} alPreguntar={(pregunta) => {
          preguntaPendiente.current = pregunta;
          setAbierta(false);
        }} />}
      </DialogContent>
    </Dialog>
  );
}
