import { startTransition, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { Button } from '@ui-sdk/react/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectLabel, SelectTrigger, SelectValue } from '@ui-sdk/react/select';
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import type { Confianza } from '@compufest/dominio';
import { Hoja } from '../../carcasa/movimiento';
import { useRolSimulado } from '../../carcasa/rol-simulado';
import { MENSAJE_RECHAZO, observarAlcances, vigenciaDe } from '../trabajos/fuente.js';
import { primeraNocheDelRango } from '../trabajos/vista.js';
import { Conflictos } from './Conflictos';
import { leerNoche, type Lectura } from './datos';
import { identidadesDeEmpresas } from './empresas';
import { diaCorto, tituloNoche } from './geometria';
import { FormaEmpresa, Icono } from './iconos';
import { Lista } from './Lista';
import { contar, Placa, type Seleccion } from './piezas';
import { avisoFiltroPendientes } from './textos';
import { Unifilar } from './Unifilar';
import './noche.css';

const DESFASE_GUAYAQUIL_MS = 5 * 60 * 60 * 1000;
const confianzas: Array<{ valor: Confianza; texto: string }> = [
  { valor: 'alta', texto: 'Alta' },
  { valor: 'media', texto: 'Media y alta' },
  { valor: 'baja', texto: 'Todas' },
];

function ahoraCivil(): number {
  return Date.now() - DESFASE_GUAYAQUIL_MS;
}

function horaLocal(iso: string): string {
  return new Date(Date.parse(iso) - DESFASE_GUAYAQUIL_MS).toISOString().slice(11, 16);
}

function useConsultaMedia(consulta: string): boolean {
  const [estrecho, setEstrecho] = useState(() => window.matchMedia(consulta).matches);
  useEffect(() => {
    const medio = window.matchMedia(consulta);
    const alCambiar = () => setEstrecho(medio.matches);
    medio.addEventListener('change', alCambiar);
    return () => medio.removeEventListener('change', alCambiar);
  }, [consulta]);
  return estrecho;
}

export default function Noche({ avisoOrigen }: { avisoOrigen?: string }) {
  const rol = useRolSimulado();
  const estrecho = useConsultaMedia('(max-width: 600px)');
  const panelEnHoja = useConsultaMedia('(width < 1024px)');
  const { state } = useLocation();
  const [parametros, setParametros] = useSearchParams();
  const vigencia = useSyncExternalStore(observarAlcances, () => vigenciaDe(rol));
  const [resultado, setResultado] = useState<{ rol: typeof rol; lectura: Lectura }>();
  const actual: Lectura = resultado?.rol === rol ? resultado.lectura : { estado: 'cargando' };
  const lectura: Lectura = actual.estado === 'lista' && actual.alcance.vigencia !== vigencia
    ? { estado: 'error', mensaje: MENSAJE_RECHAZO, recuperable: true } : actual;
  const [intento, setIntento] = useState(0);
  const titulo = useRef<HTMLHeadingElement>(null);
  const devolverFoco = useRef(false);
  const [ahora, setAhora] = useState(ahoraCivil);
  const [errorVentana, setErrorVentana] = useState('');
  const formularioVentana = useRef<HTMLFormElement>(null);
  const [hojaAbierta, setHojaAbierta] = useState(() => {
    const conflicto = parametros.get('conflicto');
    return panelEnHoja && (conflicto ? conflicto !== state?.conflictoEnLinea : parametros.has('trabajo'));
  });
  if (!panelEnHoja && hojaAbierta) setHojaAbierta(false);
  const [fechaVista, setFechaVista] = useState<string | undefined>(undefined);
  const [direccion, setDireccion] = useState<'anterior' | 'siguiente' | 'ninguna'>('ninguna');

  const soloPendientes = parametros.get('pendientes') === '1';
  const empresasFiltro = parametros.getAll('empresa');
  const zonaFiltro = parametros.get('zona') ?? '';
  const confianza = (confianzas.some(({ valor }) => valor === parametros.get('confianza')) ? parametros.get('confianza') : 'baja') as Confianza;
  const consulta = useMemo(() => {
    const salida = new URLSearchParams();
    const fecha = parametros.get('noche') ?? primeraNocheDelRango(parametros.get('desde'), parametros.get('hasta'));
    if (fecha) salida.set('fecha', fecha);
    for (const empresa of parametros.getAll('empresa')) salida.append('empresa', empresa);
    for (const clave of ['zona', 'confianza', 'cierre', 'apertura', 'pendientes']) {
      const valor = parametros.get(clave);
      if (valor) salida.set(clave, valor);
    }
    // Por defecto Línea cuenta todos los cruces, como el Tablero; la API sola filtraría «alta».
    if (!salida.has('confianza')) salida.set('confianza', 'baja');
    return salida.toString();
  }, [parametros]);

  useEffect(() => {
    const solicitud = new AbortController();
    void leerNoche(consulta, rol, solicitud.signal).then((resultado) => {
      if (!solicitud.signal.aborted) setResultado({ rol, lectura: resultado });
    }).catch(() => { /* Cancelada por una consulta más nueva. */ });
    return () => solicitud.abort();
  }, [consulta, rol, intento]);

  useEffect(() => {
    const reloj = window.setInterval(() => setAhora(ahoraCivil()), 30_000);
    const alVolverRed = () => setIntento((valor) => valor + 1);
    window.addEventListener('online', alVolverRed);
    return () => {
      window.clearInterval(reloj);
      window.removeEventListener('online', alVolverRed);
    };
  }, []);

  // Un solo controlador para los dos avisos con reintento (copia guardada y error recuperable).
  const volverACargar = () => {
    devolverFoco.current = true;
    setIntento((valor) => valor + 1);
  };
  useEffect(() => {
    if (!devolverFoco.current || !resultado) return;
    devolverFoco.current = false;
    // Si la noche vuelve del servidor, el aviso y su botón desaparecen: el foco pasa al título en vez de perderse.
    const recuperada = resultado.lectura.estado === 'lista' && resultado.lectura.origen === 'servidor';
    if (recuperada && (!document.activeElement || document.activeElement === document.body)) titulo.current?.focus();
  }, [resultado]);

  const noche = lectura.estado === 'lista' ? lectura.noche : undefined;
  useEffect(() => {
    formularioVentana.current?.reset();
  }, [noche?.ventana.cierre, noche?.ventana.apertura]);

  if (noche && noche.fecha !== fechaVista) {
    setFechaVista(noche.fecha);
    setDireccion(!fechaVista ? 'ninguna' : noche.fecha > fechaVista ? 'siguiente' : 'anterior');
  }

  const identidades = useMemo(() => identidadesDeEmpresas(noche?.empresas ?? []), [noche?.empresas]);
  const actualizar = useCallback((cambios: Record<string, string | string[] | undefined>, estado?: { conflictoEnLinea: string }) => {
    const aplicar = () => setParametros((previos) => {
      const siguientes = new URLSearchParams(previos);
      for (const [clave, valor] of Object.entries(cambios)) {
        siguientes.delete(clave);
        if (Array.isArray(valor)) for (const elemento of valor) siguientes.append(clave, elemento);
        else if (valor) siguientes.set(clave, valor);
      }
      return siguientes;
    }, { replace: true, state: estado });
    // La linterna responde al instante; filtros, ventana y cambio de noche pueden esperar al cálculo.
    const soloSeleccion = Object.keys(cambios).every((clave) => clave === 'conflicto' || clave === 'trabajo');
    if (soloSeleccion) aplicar();
    else startTransition(aplicar);
  }, [setParametros]);

  const codigoElegido = parametros.get('conflicto');
  const trabajoElegido = parametros.get('trabajo');
  const seleccion: Seleccion = useMemo(() => (codigoElegido
    ? { tipo: 'conflicto', codigo: codigoElegido }
    : trabajoElegido ? { tipo: 'trabajo', id: trabajoElegido } : undefined), [codigoElegido, trabajoElegido]);
  const seleccionar = useCallback((nueva: Seleccion) => {
    actualizar({ conflicto: nueva?.tipo === 'conflicto' ? nueva.codigo : undefined, trabajo: nueva?.tipo === 'trabajo' ? nueva.id : undefined });
  }, [actualizar]);
  const irAConflicto = useCallback((codigo: string) => seleccionar({ tipo: 'conflicto', codigo }), [seleccionar]);
  const seleccionarEnLinea = useCallback((nueva: Seleccion) => {
    seleccionar(nueva);
    if (panelEnHoja && nueva?.tipo === 'conflicto') setHojaAbierta(true);
  }, [panelEnHoja, seleccionar]);

  useEffect(() => {
    if (!seleccion) return;
    const alPulsar = (evento: KeyboardEvent) => {
      if (evento.key !== 'Escape' || evento.defaultPrevented) return;
      // Escape cierra primero un menú o la ventana abierta; solo después apaga la linterna.
      if (document.querySelector('[data-slot="select-content"][data-open], .noche-menu[data-open], [role="dialog"][data-open], .unifilar-tarjeta[data-open]')) return;
      seleccionar(undefined);
    };
    document.addEventListener('keydown', alPulsar);
    return () => document.removeEventListener('keydown', alPulsar);
  }, [seleccion, seleccionar]);

  const filtrosActivos = empresasFiltro.length > 0 || zonaFiltro !== '' || confianza !== 'baja' || soloPendientes;
  const quitarFiltros = () => actualizar({ empresa: undefined, zona: undefined, confianza: undefined, pendientes: undefined, conflicto: undefined, trabajo: undefined });
  const conflictoElegido = noche && seleccion?.tipo === 'conflicto' ? noche.conflictos.find((conflicto) => conflicto.codigo === seleccion.codigo) : undefined;

  const irANoche = (fecha: string | undefined) => { if (fecha) actualizar({ noche: fecha, conflicto: undefined, trabajo: undefined }); };

  let anuncio = '';
  if (lectura.estado === 'cargando') anuncio = 'Calculando los conflictos de la noche.';
  else if (noche) {
    anuncio = `${tituloNoche(noche.fecha)}: ${contar(noche.resumen.trabajos, 'trabajo', 'trabajos')} de ${contar(noche.resumen.empresas, 'empresa', 'empresas')}, ${contar(noche.resumen.conflictos, 'conflicto', 'conflictos')}.`;
    if (conflictoElegido) anuncio = `Resaltado ${conflictoElegido.codigo}. ${conflictoElegido.frase}`;
  }

  const totalFiltros = empresasFiltro.length + Number(Boolean(zonaFiltro)) + Number(soloPendientes || confianza !== 'baja');

  const numeroConflictos = noche ? contar(noche.resumen.conflictos, 'conflicto', 'conflictos') : '';
  const bloqueos = noche?.resumen.bloquean ?? 0;
  const estadoBloqueos = ` · ${bloqueos} ${bloqueos === 1 ? 'bloquea' : 'bloquean'}`;
  const anterior = noche && [...noche.noches].reverse().find((fecha) => fecha < noche.fecha);
  const siguiente = noche && noche.noches.find((fecha) => fecha > noche.fecha);
  const copiaDispositivo = lectura.estado === 'lista' && lectura.origen === 'dispositivo' ? lectura : null;
  const horaCopiaNoche = copiaDispositivo ? horaLocal(copiaDispositivo.guardadaEn ?? copiaDispositivo.noche.generadoEn) : '';
  // «Sin conexión» del tablero: la Línea dibuja la noche, así que lo dice un único aviso, el de la noche guardada, con
  // la hora de la copia del tablero si es otra. Si la noche llegó del servidor, lo que se ve no es una copia y no se avisa.
  const tableroSinConexion = avisoOrigen?.startsWith('Sin conexión') ?? false;
  const horaCopiaTablero = tableroSinConexion ? /a las (\d{1,2}:\d{2})/u.exec(avisoOrigen ?? '')?.[1] : undefined;
  const avisoMeta = tableroSinConexion ? undefined : avisoOrigen;
  if (copiaDispositivo && !conflictoElegido) anuncio += ` Se muestra la copia guardada en este dispositivo a las ${horaCopiaNoche}.`;

  const panel = noche && noche.resumen.trabajos > 0 ? (
    <Conflictos
      noche={noche}
      ahora={ahora}
      identidades={identidades}
      seleccion={seleccion}
      filtrosActivos={filtrosActivos}
      confianza={confianza}
      soloPendientes={soloPendientes}
      onAlternarPendientes={() => actualizar({ pendientes: soloPendientes ? undefined : '1', conflicto: undefined, trabajo: undefined })}
      onSeleccionar={seleccionar}
      onVerEnLinea={panelEnHoja ? (codigo) => {
        // Al recargar se conserva la linterna. Un enlace compartido sigue abriendo el detalle móvil.
        actualizar({ conflicto: codigo, trabajo: undefined }, { conflictoEnLinea: codigo });
        setHojaAbierta(false);
      } : undefined}
      onMostrarTodos={() => actualizar({ confianza: undefined })}
      onQuitarFiltros={quitarFiltros}
    />
  ) : null;

  const leyendaEmpresas = (
    <ul className="noche-leyenda-empresas" aria-label="Empresas de la línea">
      {[...identidades.values()].map((identidad) => (
        <li key={identidad.nombre}><FormaEmpresa forma={identidad.forma} /> {identidad.nombre}</li>
      ))}
    </ul>
  );
  const leyenda = (
    <div className="noche-leyenda">
      <ul className="noche-leyenda-simbolos">
        <li><Icono nombre="conflicto" />Conflicto</li>
        <li><i className="noche-muestra" data-tipo="supuesto" aria-hidden="true" />Hora que no consta</li>
        <li className="noche-leyenda-vias">Vía 1 · Vía 2 · Ambas vías · Vía no consta</li>
      </ul>
      {!panelEnHoja ? leyendaEmpresas : null}
      <Popover>
        <PopoverTrigger className="noche-boton">Leyenda</PopoverTrigger>
        <PopoverContent className="noche-menu" side="top" align="end" sideOffset={6}>
          <PopoverTitle className="noche-subtitulo">Leyenda de Línea</PopoverTitle>
          <p className="noche-suave">Las franjas grises indican servicio comercial. Las horas que no constan se dibujan hasta el límite de la ventana.</p>
          {panelEnHoja ? leyendaEmpresas : null}
        </PopoverContent>
      </Popover>
    </div>
  );

  const meta = noche ? (
    <p className="noche-meta">
      <span>{contar(noche.resumen.trabajos, 'trabajo', 'trabajos')} de {contar(noche.resumen.empresas, 'empresa', 'empresas')}</span>
      {noche.sintetico ? <span className="noche-sintetico">Datos inventados</span> : null}
      {avisoMeta ? <span className="noche-origen">{avisoMeta}</span> : null}
    </p>
  ) : null;

  return (
    <section className="pantalla noche" aria-labelledby="titulo-noche">
      <p className="visualmente-oculto" role="status">{anuncio}</p>
      <header className="noche-cabecera">
        <div className="noche-resumen">
          <h1 id="titulo-noche" ref={titulo} tabIndex={-1}>{noche ? tituloNoche(noche.fecha) : 'Noche'}</h1>
          {!panelEnHoja ? meta : null}
        </div>
        {noche ? (
          <div className="noche-mandos">
            {noche.noches.length ? (
              <nav className="noche-selector" aria-label="Elegir noche">
                <Button className="noche-boton noche-flecha" aria-label="Noche anterior" disabled={!anterior} focusableWhenDisabled onClick={() => irANoche(anterior)}><Icono nombre="atras" /></Button>
                <Select value={noche.noches.includes(noche.fecha) ? noche.fecha : null} onValueChange={(valor) => irANoche(valor ?? undefined)} items={noche.noches.map((fecha) => ({ value: fecha, label: tituloNoche(fecha) }))}>
                  <SelectLabel className="visualmente-oculto">Noche</SelectLabel>
                  <SelectTrigger className="noche-select"><SelectValue>{() => diaCorto(noche.fecha)}</SelectValue></SelectTrigger>
                  <SelectContent className="noche-select-lista">
                    {noche.noches.map((fecha) => <SelectItem key={fecha} value={fecha}>{tituloNoche(fecha)}<SelectItemIndicator className="noche-select-marca" /></SelectItem>)}
                  </SelectContent>
                </Select>
                <Button className="noche-boton noche-flecha" aria-label="Noche siguiente" disabled={!siguiente} focusableWhenDisabled onClick={() => irANoche(siguiente)}><Icono nombre="siguiente" /></Button>
              </nav>
            ) : null}
            {panelEnHoja && panel ? (
              <Hoja
                titulo="Conflictos de la noche"
                abierta={hojaAbierta}
                alCambiar={setHojaAbierta}
                disparador={<button type="button" className="noche-boton noche-estado">Conflictos ({noche.resumen.conflictos}){estadoBloqueos}</button>}
              >
                {panel}
              </Hoja>
            ) : <span className="noche-estado" data-bloquea={bloqueos ? '' : undefined}>{numeroConflictos}{estadoBloqueos}</span>}
            <Popover>
              <PopoverTrigger className="noche-boton noche-filtro-abrir">Filtros y ventana{totalFiltros ? ` · ${totalFiltros}` : ''}</PopoverTrigger>
              <PopoverContent className="noche-menu" side="bottom" align="end" sideOffset={6}>
                <PopoverTitle className="visualmente-oculto">Filtros y ventana</PopoverTitle>
                <div className="noche-filtros" role="group" aria-label="Filtros de la noche">
                  <div className="noche-filtro">
                    <Select<string, true> multiple value={empresasFiltro} onValueChange={(valor) => actualizar({ empresa: valor, conflicto: undefined, trabajo: undefined })} placeholder="Todas" items={noche.empresas}>
                      <SelectLabel className="noche-filtro-rotulo">Empresa</SelectLabel>
                      <SelectTrigger className="noche-select">
                        <SelectValue>{(estado) => (estado.placeholder ? 'Todas' : estado.labels.length > 1 ? `${estado.labels.length} empresas` : estado.label)}</SelectValue>
                      </SelectTrigger>
                      <SelectContent className="noche-select-lista">
                        {noche.empresas.map((empresa) => {
                          const identidad = identidades.get(empresa);
                          return (
                            <SelectItem key={empresa} value={empresa}>
                              <Placa identidad={identidad} /> {empresa}
                              <SelectItemIndicator className="noche-select-marca" />
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="noche-filtro">
                    <Select value={zonaFiltro || null} onValueChange={(valor) => actualizar({ zona: valor ?? undefined, conflicto: undefined, trabajo: undefined })} placeholder="Todas" items={noche.zonas.map((zona) => ({ value: zona.codigo, label: zona.nombre }))}>
                      <SelectLabel className="noche-filtro-rotulo">Zona</SelectLabel>
                      <SelectTrigger className="noche-select"><SelectValue /></SelectTrigger>
                      <SelectContent className="noche-select-lista">
                        {noche.zonas.map((zona) => <SelectItem key={zona.codigo} value={zona.codigo}>{zona.nombre}<SelectItemIndicator className="noche-select-marca" /></SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="noche-filtro">
                    <span className="noche-filtro-rotulo" id="rotulo-confianza">Confianza del cruce</span>
                    <SegmentedControl
                      className="noche-segmentos"
                      aria-labelledby="rotulo-confianza"
                      aria-describedby={soloPendientes ? 'aviso-confianza-pendientes' : undefined}
                      value={soloPendientes ? '' : confianza}
                      onValueChange={(valor) => actualizar({ confianza: valor === 'baja' ? undefined : String(valor), pendientes: undefined, conflicto: undefined })}
                    >
                      <SegmentedControlIndicator className="noche-segmentos-indicador" />
                      {confianzas.map(({ valor, texto }) => <SegmentedControlItem key={valor} value={valor}>{texto}</SegmentedControlItem>)}
                    </SegmentedControl>
                    {soloPendientes ? <p className="noche-filtro-rotulo" id="aviso-confianza-pendientes">{avisoFiltroPendientes}</p> : null}
                  </div>
                  {filtrosActivos ? <button type="button" className="noche-boton" onClick={quitarFiltros}>Quitar filtros</button> : null}
                  <details className="noche-ventana">
                    <summary className="noche-boton">Ventana <span className="noche-dato">{noche.ventana.cierre}–{noche.ventana.apertura}</span>{noche.origenVentana === 'consulta' ? ' · ajustada' : ''}</summary>
                    <form
                      className="noche-ventana-formulario"
                      ref={formularioVentana}
                      onSubmit={(evento) => {
                        evento.preventDefault();
                        const datos = new FormData(evento.currentTarget);
                        const cierre = String(datos.get('cierre') ?? '');
                        const apertura = String(datos.get('apertura') ?? '');
                        if (!/^\d{2}:\d{2}$/.test(cierre) || !/^\d{2}:\d{2}$/.test(apertura)) { setErrorVentana('Escribe las dos horas en formato HH:MM.'); return; }
                        if (cierre <= apertura) { setErrorVentana('La ventana debe cruzar la medianoche: el cierre va después de la apertura.'); return; }
                        setErrorVentana('');
                        actualizar({ cierre, apertura, conflicto: undefined });
                      }}
                    >
                      <label>Cierre del servicio <input name="cierre" type="time" defaultValue={noche.ventana.cierre} required /></label>
                      <label>Apertura comercial <input name="apertura" type="time" defaultValue={noche.ventana.apertura} required aria-describedby="ayuda-ventana" /></label>
                      <p id="ayuda-ventana" className="noche-suave">Solo cambia esta consulta. La regla R04 compara el fin de cada trabajo con la apertura.</p>
                      {errorVentana ? <p className="noche-error" role="alert">{errorVentana}</p> : null}
                      <div className="noche-acciones">
                        <button type="submit" className="noche-boton">Aplicar ventana</button>
                        {noche.origenVentana === 'consulta' ? <button type="button" className="noche-boton" onClick={() => actualizar({ cierre: undefined, apertura: undefined })}>Volver a la configuración</button> : null}
                      </div>
                    </form>
                  </details>
                </div>
              </PopoverContent>
            </Popover>
            <Link className="noche-boton noche-auditar" to={`/auditar?noche=${noche.fecha}`}>Ver qué revisar primero</Link>
          </div>
        ) : null}
        {panelEnHoja ? meta : null}
      </header>

      {copiaDispositivo ? (
        <p className="noche-banda" data-tono="pendiente">
          <span>
            Sin conexión con el servidor. Mostrando la noche guardada en este dispositivo a las <b className="noche-dato">{horaCopiaNoche}</b>.
            {horaCopiaTablero && horaCopiaTablero !== horaCopiaNoche
              ? <> La copia del tablero es de las <b className="noche-dato">{horaCopiaTablero}</b>.</> : null}
          </span>
          <button type="button" className="noche-boton" onClick={volverACargar}>Volver a cargar la noche</button>
        </p>
      ) : null}
      {lectura.estado === 'error' ? (
        <p className="noche-banda" data-tono="bloquea" role="alert">
          <span>{lectura.recuperable ? lectura.mensaje : `No se pudo abrir esta noche: ${lectura.mensaje}`}</span>
          {lectura.recuperable
            ? <button type="button" className="noche-boton" onClick={volverACargar}>Volver a cargar la noche</button>
            : <button type="button" className="noche-boton" onClick={() => setParametros((actuales) => {
              // Dentro del tablero (vista Línea) solo se quita la fecha: la vista y los demás filtros se conservan (TMP-82).
              const siguientes = new URLSearchParams(actuales);
              for (const clave of ['noche', 'desde', 'hasta']) siguientes.delete(clave);
              return siguientes;
            }, { replace: true })}>Ver la noche de hoy</button>}
        </p>
      ) : null}
      {lectura.estado === 'cargando' ? <p className="noche-cargando">Calculando los conflictos de la noche…</p> : null}
      {noche && rol !== 'supervisor' ? (
        <p className="noche-banda" data-tono="neutro">
          Solo lectura · rol {rol === 'operador' ? 'Operador' : 'Mantenedor'} (simulado). Consultas la noche y sus conflictos; la autorización la decide el Supervisor.
        </p>
      ) : null}

      {noche ? (
        <>
          {noche.resumen.trabajos === 0 ? (
            <div className="noche-vacio noche-vacio-grande">
              <p className="noche-vacio-titulo">Aún no hay intervenciones para esta noche</p>
              <p>Carga el plan de la semana en Excel con la plantilla v1. Las columnas se leen por nombre; el orden no importa.</p>
              <Link className="noche-boton" data-principal="" to="/importar"><span className="noche-boton-rotulo">Cargar plan</span></Link>
            </div>
          ) : (
            <div className="noche-cuerpo">
              <section className="noche-linea" aria-labelledby="titulo-unifilar">
                <div className="noche-linea-cabeza">
                  <h2 id="titulo-unifilar" className="visualmente-oculto">Línea unifilar · zonas por hora</h2>
                  <a className="noche-enlace" href="#lista-trabajos">Saltar a la lista de intervenciones</a>
                </div>
                <Unifilar noche={noche} identidades={identidades} seleccion={seleccion} direccion={direccion} ahora={ahora} onSeleccionar={seleccionarEnLinea} onIrAConflicto={irAConflicto} />
                {leyenda}
              </section>
              {!panelEnHoja ? panel : null}
              <Lista noche={noche} identidades={identidades} estrecho={estrecho} seleccion={seleccion} onSeleccionar={seleccionar} />
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
