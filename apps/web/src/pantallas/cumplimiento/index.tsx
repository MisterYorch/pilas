import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { useLocation } from 'react-router';
import { contarCumplimiento, esFecha, rotulosCumplimiento, sumarDias } from '@compufest/dominio';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Select, SelectContent, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@ui-sdk/react/select';
import { ClockIcon } from '@phosphor-icons/react/Clock';
import { DownloadSimpleIcon } from '@phosphor-icons/react/DownloadSimple';
import type { FilaCumplimiento, RangoCumplimiento } from '@compufest/dominio';
import { useRolSimulado, useSesionSimulada } from '../../carcasa/rol-simulado';
import { Boton } from '../../ui';
import { consultarPeriodo, ErrorConsulta, exportarPeriodo, periodoInicial, zonaCumplimiento, type ConsultaConfirmada } from './consulta';
import { CampoFecha, enfocarFechaInvalida, errorFechaIncompleta } from './CamposFechaHora';
import { CifraTrabajos, Desglose, cifraAprobados } from './desglose';
import './cumplimiento.css';

type Grupo = Pick<FilaCumplimiento, 'empresa' | 'sistema'>;
const clave = ({ empresa, sistema }: Grupo) => JSON.stringify([empresa, sistema]);
const colacion = new Intl.Collator('es-EC');
const formatoFecha = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: zonaCumplimiento });
const formatoHora = new Intl.DateTimeFormat('es-EC', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zonaCumplimiento });
const formatoCantidad = new Intl.NumberFormat('es-EC');
const pregunta = 'De los trabajos que debían hacerse en este período, ¿cuántos quedaron aprobados con lo que exigíamos?';

function PeriodoInforme({ consulta }: { consulta: ConsultaConfirmada }) {
  const { desde, hasta } = consulta.informe.metadatos;
  return <>
    <time dateTime={consulta.periodo.desde}>{formatoFecha.format(new Date(desde))}</time> al{' '}
    <time dateTime={consulta.periodo.hasta}>{formatoFecha.format(new Date(hasta))}</time>
  </>;
}

function porGrupo<T extends Grupo>(filas: readonly T[]): Map<string, T[]> {
  const grupos = new Map<string, T[]>();
  for (const fila of filas) {
    const id = clave(fila);
    const grupo = grupos.get(id);
    if (grupo) grupo.push(fila);
    else grupos.set(id, [fila]);
  }
  return grupos;
}

function Filtro({ nombre, todos, opciones, valor, cambiar }: {
  nombre: string;
  todos: string;
  opciones: readonly string[];
  valor: string;
  cambiar: (valor: string) => void;
}) {
  const items = [{ value: '', label: todos }, ...opciones.map((opcion) => ({ value: opcion, label: opcion }))];
  return (
    <Select items={items} value={valor} onValueChange={(valor) => cambiar(valor ?? '')}>
      <SelectLabel className="cumplimiento-etiqueta">{nombre}</SelectLabel>
      <SelectTrigger className="cumplimiento-control cumplimiento-select"><SelectValue /></SelectTrigger>
      <SelectContent className="cumplimiento-opciones">
        {items.map((item) => <SelectItem className="cumplimiento-opcion" key={item.value} value={item.value}>{item.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function Resultados({ consulta }: { consulta: ConsultaConfirmada }) {
  const { cumplimiento, trabajos, exclusiones, hallazgos, noConformidades, metadatos } = consulta.informe;
  const [empresa, cambiarEmpresa] = useState('');
  const [sistema, cambiarSistema] = useState('');
  const seleccionar = (fila: Grupo) => (!empresa || empresa === fila.empresa) && (!sistema || sistema === fila.sistema);
  const visibles = cumplimiento.filter(seleccionar);
  const cancelaciones = porGrupo(exclusiones.filter(({ codigo }) => codigo === 'CANCELADA'));
  const trabajosVisibles = trabajos.filter(seleccionar);
  const aprobados = trabajosVisibles.filter(({ estado }) => estado === 'aprobado');
  const pendientes = trabajosVisibles.filter(({ estado }) => estado === 'pendiente');
  const elegibles = trabajosVisibles.filter(({ estado }) => estado === 'aprobado' || estado === 'pendiente');
  const cancelados = trabajosVisibles.filter(({ estado }) => estado === 'cancelado');
  const sinHora = trabajosVisibles.filter(({ estado }) => estado === 'sin_hora');
  const hallazgosVisibles = hallazgos.filter(seleccionar);
  const hallazgosPorGrupo = porGrupo(hallazgosVisibles);
  const noConformidadesVisibles = noConformidades.filter(seleccionar);
  const abiertas = noConformidadesVisibles.filter(({ estado }) => estado === 'abierto').length;
  const registradas = noConformidadesVisibles.length;
  const abiertasExcel = noConformidades.filter(({ estado }) => estado === 'abierto').length;
  const alcance = [empresa, sistema].filter(Boolean).join(' · ');
  const cifra = cifraAprobados(contarCumplimiento(visibles));
  // La madrugada del primer día civil pertenece a la noche anterior en el tablero.
  const periodoFicha = new URLSearchParams({ desde: sumarDias(consulta.periodo.desde, -1), hasta: consulta.periodo.hasta }).toString();
  const cantidad = (total: number, singular: string, plural: string) => `${formatoCantidad.format(total)} ${total === 1 ? singular : plural}`;
  const textoAbiertas = (abiertasN: number, registradasN: number) =>
    `${cantidad(abiertasN, 'abierta', 'abiertas')} de ${cantidad(registradasN, 'registrada', 'registradas')}`;
  const opciones = (campo: keyof Grupo) => [...new Set(trabajos.map((fila) => fila[campo]))].sort(colacion.compare);
  // r4 P2-1: una sola región viva, oculta y siempre montada, con una sola cadena. Orca no locutaba los tres
  // `role="status"` de r3 al filtrar: el alcance y la cifra de no conformidades se oyen juntos en esta frase.
  const resumenFiltro = [
    cantidad(visibles.length, 'grupo visible', 'grupos visibles'),
    alcance || 'Todas las empresas y sistemas',
    cifra,
    `No conformidades: ${textoAbiertas(abiertas, registradas)}`,
    ...(alcance ? [`En el Excel: ${textoAbiertas(abiertasExcel, noConformidades.length)}, `
      + `${cantidad(hallazgos.length, 'hallazgo', 'hallazgos')} y ${cifraAprobados(contarCumplimiento(cumplimiento))}`] : []),
  ].join('. ') + '.';
  const [anuncioFiltro, anunciarFiltro] = useState(resumenFiltro);
  useEffect(() => {
    // Espera a que se cierre la lista de opciones para no pisar el anuncio del foco.
    const temporizador = setTimeout(() => anunciarFiltro(resumenFiltro), 900);
    return () => clearTimeout(temporizador);
  }, [resumenFiltro]);

  return (
    <>
      <div className="cumplimiento-filtros" role="group" aria-label="Filtrar resultados">
        <div><Filtro nombre="Empresa" todos="Todas las empresas" opciones={opciones('empresa')} valor={empresa} cambiar={cambiarEmpresa} /></div>
        <div><Filtro nombre="Sistema" todos="Todos los sistemas" opciones={opciones('sistema')} valor={sistema} cambiar={cambiarSistema} /></div>
        <p className="cumplimiento-contador">{visibles.length} {visibles.length === 1 ? 'grupo visible' : 'grupos visibles'}</p>
      </div>
      <div className="visualmente-oculto" aria-live="polite" aria-atomic="true"><p>{anuncioFiltro}</p></div>
      <div className="cumplimiento-resumen">
        <section aria-labelledby="cumplimiento-criterio">
          <CifraTrabajos principal trabajos={aprobados} periodoFicha={periodoFicha} texto={alcance ? `${alcance} · ${cifra}` : cifra} />
          <div className="cumplimiento-regla">
            {/* El aviso visible no es región viva (r4 P2-1): lo locuta la región oculta junto a los filtros. */}
            <div className="cumplimiento-aviso">
              {alcance && <p className="cumplimiento-meta">
                En el Excel se incluyen todas las empresas y sistemas del corte. En total, {cifraAprobados(contarCumplimiento(cumplimiento))}.
              </p>}
            </div>
            <p><strong>{rotulosCumplimiento.aprobados} / {rotulosCumplimiento.elegibles.toLowerCase()}</strong></p>
            <p className="cumplimiento-meta">Criterio propuesto (versión {metadatos.versionCriterio.replace('plan-aprobado-v', '')}), a validar con el Metro.</p>
            <p className="cumplimiento-meta">
              Del <PeriodoInforme consulta={consulta} /> sin incluir · Hora de Guayaquil
            </p>
            <p className="cumplimiento-meta">Se cuentan las aprobaciones vigentes. Se excluyen los trabajos cancelados y los que no tienen hora de inicio.</p>
            <p className="cumplimiento-meta">
              Corte n.º {metadatos.corteSeq}. El Excel usa el mismo corte.
            </p>
          </div>
          <div className="cumplimiento-cifras">
            <CifraTrabajos texto={cantidad(elegibles.length, 'programado elegible', rotulosCumplimiento.elegibles.toLowerCase())} trabajos={elegibles} periodoFicha={periodoFicha} />
            <CifraTrabajos texto={`${formatoCantidad.format(pendientes.length)} ${rotulosCumplimiento.sinAprobar.toLowerCase()}`} trabajos={pendientes} periodoFicha={periodoFicha} />
            <CifraTrabajos texto={cantidad(cancelados.length, 'cancelado', rotulosCumplimiento.cancelados.toLowerCase())} trabajos={cancelados} periodoFicha={periodoFicha} />
            <CifraTrabajos texto={`${formatoCantidad.format(sinHora.length)} sin hora de inicio`} trabajos={sinHora} periodoFicha={periodoFicha} />
          </div>
        </section>

        <section aria-labelledby="cumplimiento-efectividad">
          <h2 id="cumplimiento-efectividad">¿Cuántas no conformidades siguen abiertas?</h2>
          <div className="cumplimiento-resultado">
            <p className="cumplimiento-cifra">
              {/* Con filtro, la cifra nombra su alcance y el total del Excel queda debajo (r2 P2-1). */}
              {alcance && <><span>{alcance} ·</span>{' '}</>}
              <strong className="cumplimiento-indicador">{abiertas}</strong>{' '}
              <span>{abiertas === 1 ? 'abierta' : 'abiertas'} de <data value={registradas}>{registradas}</data>{' '}
                {registradas === 1 ? 'registrada' : 'registradas'}</span>
            </p>
            <p><data value={hallazgosVisibles.length}>{hallazgosVisibles.length}</data> {hallazgosVisibles.length === 1 ? 'hallazgo en total' : 'hallazgos en total'}</p>
            {alcance && <p className="cumplimiento-meta">
              En el Excel: {textoAbiertas(abiertasExcel, noConformidades.length)} y {cantidad(hallazgos.length, 'hallazgo', 'hallazgos')}.
            </p>}
          </div>
          <div className="cumplimiento-regla">
            <p>Se cuentan los hallazgos de intervenciones con inicio en el período. Las no conformidades son los hallazgos clasificados como tales.</p>
          </div>
        </section>
      </div>

      <section className="cumplimiento-listado" aria-labelledby="cumplimiento-grupos">
        <h2 id="cumplimiento-grupos">Por empresa y sistema</h2>
        {visibles.length === 0 && <p>{empresa || sistema ? 'Ningún grupo en el período coincide con estos filtros.' : 'No hay intervenciones con inicio registrado en el período.'}</p>}
        {visibles.map((fila) => <Desglose key={clave(fila)} fila={fila} exclusiones={cancelaciones.get(clave(fila)) ?? []} hallazgos={hallazgosPorGrupo.get(clave(fila)) ?? []} />)}
      </section>
    </>
  );
}

type Solicitud = { periodo?: RangoCumplimiento; corte?: string };
type Lectura = {
  solicitud: Solicitud;
  confirmada: { consulta: ConsultaConfirmada; recibida: Date } | null;
  fallo?: { sinConexion: boolean; reintentable: boolean; mensaje: string };
};

function Informe({ busqueda }: { busqueda: string }) {
  const nocheDemo = useSesionSimulada()?.nocheDemo;
  const [solicitud, solicitar] = useState<Solicitud>(() => {
    const parametros = new URLSearchParams(busqueda);
    const desde = parametros.get('desde');
    const hasta = parametros.get('hasta');
    const corte = parametros.get('corte');
    if (!esFecha(desde) || !esFecha(hasta)) return {};
    return { periodo: { desde, hasta }, corte: corte && /^(0|[1-9]\d{0,18})$/u.test(corte) ? corte : undefined };
  });
  const [editadas, cambiarFechas] = useState<RangoCumplimiento>();
  const [mostrarErroresFecha, setMostrarErroresFecha] = useState(false);
  const [lectura, guardarLectura] = useState<Lectura | null>(null);
  const [mensajeExcel, mostrarMensajeExcel] = useState('');
  const [errorExcel, mostrarErrorExcel] = useState(false);
  const [exportando, marcarExportando] = useState(false);
  const exportacion = useRef<AbortController | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const campoDesde = useRef<HTMLDivElement>(null);
  const campoHasta = useRef<HTMLDivElement>(null);
  const confirmada = lectura?.confirmada;
  const consulta = confirmada?.consulta;
  const consultando = lectura?.solicitud !== solicitud;
  const fallo = consultando ? undefined : lectura.fallo;
  const puedeExportar = !!consulta && !consultando && !fallo;
  const fechas = editadas ?? solicitud.periodo ?? consulta?.periodo ?? periodoInicial(nocheDemo);
  const ayudaExportacion = puedeExportar ? 'El libro incluye todas las empresas y sistemas del período consultado.'
    : consultando ? 'La exportación estará disponible al terminar la consulta.'
    : fallo?.sinConexion ? 'Vuelve a consultar al recuperar la conexión para exportar.'
    : 'Confirma un período para exportarlo.';

  useEffect(() => {
    const control = new AbortController();
    consultarPeriodo(solicitud.periodo, control.signal, solicitud.corte).then(
      (consulta) => {
        if (!control.signal.aborted) guardarLectura({ solicitud, confirmada: { consulta, recibida: new Date() } });
      },
      (error: unknown) => {
        if (control.signal.aborted) return;
        const sinConexion = error instanceof TypeError;
        const reintentable = sinConexion || (error instanceof ErrorConsulta && error.estado >= 500);
        const mensaje = sinConexion ? 'No se pudo conectar con el servidor. Comprueba la conexión y vuelve a consultar.'
          : (error instanceof Error ? error.message : 'Vuelve a intentarlo.');
        guardarLectura((anterior) => ({ solicitud, confirmada: anterior?.confirmada ?? null, fallo: { sinConexion, reintentable, mensaje } }));
      },
    );
    return () => control.abort();
  }, [solicitud]);

  useEffect(() => () => exportacion.current?.abort(), []);

  function iniciarConsulta(siguiente: Solicitud) {
    exportacion.current?.abort();
    mostrarMensajeExcel('');
    solicitar(siguiente);
  }

  function verPeriodo(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const desdeValida = esFecha(fechas.desde);
    if (!desdeValida || !esFecha(fechas.hasta)) {
      flushSync(() => setMostrarErroresFecha(true));
      enfocarFechaInvalida(desdeValida ? campoHasta.current : campoDesde.current);
      return;
    }
    setMostrarErroresFecha(false);
    iniciarConsulta({ periodo: fechas });
  }

  function reintentar() {
    titulo.current?.focus();
    iniciarConsulta({ ...solicitud });
  }

  async function descargar() {
    if (!puedeExportar || !consulta || (exportacion.current && !exportacion.current.signal.aborted)) return;
    const control = new AbortController();
    exportacion.current = control;
    marcarExportando(true);
    mostrarErrorExcel(false);
    mostrarMensajeExcel('Preparando el archivo de Excel…');
    try {
      const nombre = await exportarPeriodo(consulta, control.signal);
      if (nombre) mostrarMensajeExcel(`Descarga iniciada: ${nombre}.`);
    } catch (error) {
      if (!control.signal.aborted) {
        mostrarErrorExcel(true);
        mostrarMensajeExcel(error instanceof TypeError ? 'Se perdió la conexión. Vuelve a pulsar Exportar a Excel.' : (error instanceof Error ? error.message : 'Vuelve a intentarlo.'));
      }
    } finally {
      if (exportacion.current === control) {
        exportacion.current = null;
        marcarExportando(false);
      }
    }
  }

  return (
    <>
      <div className="cumplimiento-cabecera">
        <div className="cumplimiento-titulo">
          <h1 ref={titulo} tabIndex={-1}>Cumplimiento</h1>
          <h2 id="cumplimiento-criterio">{pregunta}</h2>
        </div>
        <div className="cumplimiento-exportar">
          <Boton variante="principal" icono={<DownloadSimpleIcon size={16} aria-hidden="true" focusable="false" />}
            aria-disabled={!puedeExportar || undefined} cargando={exportando} onClick={descargar} aria-describedby="cumplimiento-alcance-exportar">
            Exportar a Excel
          </Boton>
          <p id="cumplimiento-alcance-exportar">{ayudaExportacion}</p>
        </div>
      </div>
      <form className="cumplimiento-periodo" aria-label="Período del informe" noValidate onSubmit={verPeriodo}>
        <Field className="cumplimiento-campo">
          <FieldLabel className="cumplimiento-etiqueta">Desde</FieldLabel>
          <CampoFecha ref={campoDesde} className="cumplimiento-fecha" required value={fechas.desde || null}
            error={mostrarErroresFecha && !esFecha(fechas.desde) ? errorFechaIncompleta : ''}
            onValueChange={(desde) => cambiarFechas({ ...fechas, desde: desde ?? '' })} />
        </Field>
        <Field className="cumplimiento-campo">
          <FieldLabel className="cumplimiento-etiqueta">Hasta (sin incluir)</FieldLabel>
          <CampoFecha ref={campoHasta} className="cumplimiento-fecha" required value={fechas.hasta || null}
            error={mostrarErroresFecha && !esFecha(fechas.hasta) ? errorFechaIncompleta : ''}
            onValueChange={(hasta) => cambiarFechas({ ...fechas, hasta: hasta ?? '' })} />
        </Field>
        <Boton type="submit" icono={<ClockIcon size={16} aria-hidden="true" focusable="false" />}>Consultar período</Boton>
      </form>
      <div className={fallo ? 'cumplimiento-aviso' : undefined}>
        <div className="cumplimiento-estado" role="status">
          {consultando ? 'Consultando intervenciones confirmadas…' : fallo ? (
            <>
              {confirmada && (
                <p><strong>Informe del <PeriodoInforme consulta={confirmada.consulta} /> (sin incluir), leído a las{' '}
                  <time dateTime={confirmada.recibida.toISOString()}>{formatoHora.format(confirmada.recibida)}</time>
                  {' · '}{fallo.sinConexion ? 'sin conexión' : 'último informe disponible'}</strong></p>
              )}
              <p>{fallo.mensaje}</p>
            </>
          ) : confirmada && <p>Informe actualizado a las <time dateTime={confirmada.recibida.toISOString()}>{formatoHora.format(confirmada.recibida)}</time>.</p>}
        </div>
        {fallo?.reintentable && <Boton onClick={reintentar}>Volver a consultar</Boton>}
      </div>
      <p className="cumplimiento-estado" role="status" data-error={errorExcel ? '' : undefined}>{mensajeExcel}</p>
      {confirmada && <Resultados key={confirmada.recibida.toISOString()} consulta={confirmada.consulta} />}
    </>
  );
}

export default function Pantalla() {
  const rol = useRolSimulado();
  const { search } = useLocation();
  return (
    <section className="pantalla cumplimiento">
      {rol === 'supervisor' ? <Informe key={search} busqueda={search} /> : <>
        <h1>Cumplimiento</h1>
        <p className="pantalla-vacia" role="status">Cumplimiento lo consulta el Supervisor. Cambia a Supervisor en el selector de rol de la cabecera.</p>
      </>}
    </section>
  );
}
