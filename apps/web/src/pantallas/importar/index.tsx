import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { FileTextIcon } from '@phosphor-icons/react/FileText';
import type { Informe, Recibo, UbicacionOriginal } from '@compufest/dominio/importacion/protocolo';
import { useRolSimulado } from '../../carcasa/rol-simulado';
import { Boton, IconoFlechaDerecha, atributosBoton } from '../../ui';
import { aplicar, ErrorPaginasPdf, preparar } from './cliente';
import { DiagnosticosPdf, RevisionPdf } from './revision-pdf';
import plantilla from '../../../../../fixtures/sinteticos/plantilla-v1/plantilla-estandar-pilas-v1.1.xlsx?url';
import './importar.css';

const formato = new Intl.NumberFormat('es-EC');
const porPagina = 10;
const maxBytes = 5 * 1024 * 1024;

function textoUbicacion(ubicacion: UbicacionOriginal) {
  if (ubicacion.tipo === 'circuito_via') return `Circuito de vía ${ubicacion.valor}`;
  return ubicacion.fin ? `PK ${ubicacion.valor} a ${ubicacion.fin}` : `PK ${ubicacion.valor}`;
}

function TablaAvisos({ informe }: { informe: Informe }) {
  const [pagina, setPagina] = useState(0);
  const titulo = useRef<HTMLHeadingElement>(null);
  const avisos = useMemo(() => informe.filas.flatMap(({ hoja, fila, posicion, pdf, ubicacionOriginal, avisos }) => avisos.map((aviso, indice) => ({
    ...aviso, hoja, fila: pdf?.fila ?? fila, paginaPdf: pdf?.pagina, id: `${posicion}-${indice}`, ubicacionOriginal,
  }))).sort((a, b) => Number(b.gravedad === 'error') - Number(a.gravedad === 'error')), [informe.filas]);
  const desde = pagina * porPagina;
  const hasta = Math.min(desde + porPagina, avisos.length);

  function mover(proxima: number) {
    setPagina(proxima);
    titulo.current?.focus();
  }

  return (
    <section className="importar-avisos" aria-labelledby="importar-avisos">
      <div className="importar-avisos-cabecera">
        <h3 id="importar-avisos" tabIndex={-1} ref={titulo}>{informe.tablasPdf ? 'Observaciones del PDF' : 'Observaciones del Excel'}</h3>
        {avisos.length > 0 && <p role="status">{formato.format(desde + 1)}–{formato.format(hasta)} de {formato.format(avisos.length)} {avisos.length === 1 ? 'observación' : 'observaciones'}</p>}
      </div>
      {!avisos.length ? <p>Las filas leídas pasaron la revisión sin observaciones.</p> : (
        <table className="importar-tabla" aria-labelledby="importar-avisos" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">Estado</th>
              <th scope="col" role="columnheader">{informe.tablasPdf ? 'Página y fila' : 'Hoja y fila'}</th>
              <th scope="col" role="columnheader">Columna</th>
              <th scope="col" role="columnheader">Motivo y corrección</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {avisos.slice(desde, hasta).map((aviso) => (
              <tr key={aviso.id} role="row">
                <td role="cell"><strong className={aviso.gravedad === 'error' ? 'importar-error' : 'importar-advertencia'}>
                  {aviso.gravedad === 'error' ? 'Error' : 'Aviso'}
                </strong></td>
                <td role="cell"><span className="importar-hoja">{aviso.hoja}</span><strong>{aviso.paginaPdf ? `Página ${aviso.paginaPdf} · ` : ''}Fila {aviso.fila}</strong></td>
                <td role="cell"><span className="importar-columna-movil">Columna </span>
                  {aviso.columna ? <code>{aviso.columna}</code> : 'Toda la fila'}
                </td>
                <td role="cell"><strong>{aviso.mensaje}</strong>
                  {aviso.columna === 'zona' && aviso.ubicacionOriginal && <span className="importar-sugerencia">{textoUbicacion(aviso.ubicacionOriginal)}</span>}
                  <span className="importar-sugerencia">{aviso.sugerencia}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {avisos.length > porPagina && (
        <div className="importar-paginacion">
          <Boton disabled={pagina === 0} onClick={() => mover(pagina - 1)}>Observaciones anteriores</Boton>
          <Boton disabled={hasta === avisos.length} onClick={() => mover(pagina + 1)}>Observaciones siguientes</Boton>
        </div>
      )}
    </section>
  );
}

function mensajeDe(error: unknown): string {
  if (error instanceof TypeError) return 'No se pudo conectar con el servidor. Comprueba la conexión y vuelve a intentarlo.';
  if (error instanceof Error && !['ZodError', 'SyntaxError'].includes(error.name)) return error.message;
  return 'El servidor respondió con un resultado que Pilas no reconoce. Vuelve a revisar el archivo.';
}

/** TABLERO-INICIO (TMP-156): con `?volver=tablero`, al aplicar vuelve al Tablero con la carga resaltada. */
const destinoTablero = (recibo: Recibo) => `/trabajos?${new URLSearchParams({ importada: recibo.id })}`;

function Importador({ actor }: { actor: string }) {
  const navegar = useNavigate();
  const volverAlTablero = useSearchParams()[0].get('volver') === 'tablero';
  const entrada = useRef<HTMLInputElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const ocupado = useRef(false);
  const [seleccion, setSeleccion] = useState<{ archivo: File; id: string }>();
  const [informe, setInforme] = useState<Informe>();
  const [recibo, setRecibo] = useState<Recibo>();
  const [fase, setFase] = useState<'leyendo' | 'aplicando'>();
  const [error, setError] = useState<string | ErrorPaginasPdf>('');
  const [errorAplicacion, setErrorAplicacion] = useState('');
  const [arrastrado, setArrastrado] = useState(false);

  useEffect(() => {
    if (informe) titulo.current?.focus();
  }, [informe, recibo]);

  async function revisar(archivo: File, id: string = crypto.randomUUID()) {
    if (ocupado.current) return;
    setInforme(undefined);
    setRecibo(undefined);
    setError('');
    setErrorAplicacion('');
    if (!/\.(xlsx|pdf)$/i.test(archivo.name) || archivo.size > maxBytes) {
      setSeleccion(undefined);
      setError(archivo.size > maxBytes
        ? 'El archivo supera 5 MB. Divide el reporte en archivos más pequeños.'
        : 'Selecciona un Excel (.xlsx) o un PDF (.pdf).');
      return;
    }
    ocupado.current = true;
    setSeleccion({ archivo, id });
    setFase('leyendo');
    try {
      const resultado = await preparar(actor, archivo, id);
      setInforme(resultado);
      if (resultado.recibo) setRecibo(resultado.recibo);
    } catch (error) {
      setError(error instanceof ErrorPaginasPdf ? error : mensajeDe(error));
    } finally {
      ocupado.current = false;
      setFase(undefined);
    }
  }

  async function confirmar() {
    if (!informe?.resumen.validas || ocupado.current) return;
    ocupado.current = true;
    setFase('aplicando');
    setErrorAplicacion('');
    try {
      const aplicado = await aplicar(actor, informe.id, informe.revision);
      setRecibo(aplicado);
      // Si quedan filas por corregir se queda aquí, con el recibo y las observaciones.
      if (volverAlTablero && !aplicado.filasInvalidas) navegar(destinoTablero(aplicado));
    } catch (error) {
      setErrorAplicacion(mensajeDe(error));
    } finally {
      ocupado.current = false;
      setFase(undefined);
    }
  }

  function soltar(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    setArrastrado(false);
    if (ocupado.current) return;
    const [archivo] = event.dataTransfer.files;
    if (event.dataTransfer.files.length !== 1 || !archivo) {
      setError('Suelta un solo archivo por vez.');
      return;
    }
    void revisar(archivo);
  }

  const advertidas = informe?.filas.filter((fila) => fila.decision === 'valida'
    && fila.avisos.some(({ gravedad }) => gravedad === 'advertencia')).length ?? 0;
  const procesando = fase !== undefined;
  const aplicables = informe?.resumen.validas ?? 0;
  const paginasOmitidas = informe?.paginasPdfOmitidas ?? [];
  const totalOmitidas = informe?.totalPaginasPdfOmitidas ?? paginasOmitidas.length;
  const lineasIgnoradas = informe?.lineasPdfIgnoradas ?? [];
  const faltanCorrecciones = Boolean(recibo && (recibo.filasInvalidas || paginasOmitidas.length));
  // Una sola acción principal por vista: cargar un archivo mientras no haya informe o falten correcciones; si no, el paso
  // siguiente (aplicar o ver la noche).
  const cargarEsPrincipal = !informe || faltanCorrecciones || (!recibo && aplicables === 0);
  const filasGuardadas = recibo?.filasAplicadas;
  const resumenAplicado = filasGuardadas === 1 ? '1 fila guardada en la planificación.'
    : `${formato.format(filasGuardadas ?? 0)} filas guardadas en la planificación.`;

  return (
    <>
      <div className="importar-carga" data-revisada={informe && !faltanCorrecciones ? 'true' : undefined} data-arrastrado={arrastrado ? 'true' : undefined}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          setArrastrado(!ocupado.current);
        }}
        onDragLeave={(event) => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setArrastrado(false);
        }}
        onDrop={soltar}>
        <div>
          <FileTextIcon className="importar-icono" size={32} aria-hidden="true" focusable="false" />
          <h2>{faltanCorrecciones ? 'Cargar un reporte corregido' : 'Reporte de la empresa'}</h2>
          {faltanCorrecciones && <p>{paginasOmitidas.length
            ? 'Pasa al Excel las filas rechazadas o de páginas omitidas y carga solo esas filas.'
            : 'Corrige las filas rechazadas en el Excel del estándar y carga solo esas filas.'}</p>}
          {!seleccion && <p id="importar-formatos">Excel (.xlsx) o PDF con tablas de texto, hasta 5 MB<span className="importar-ayuda-arrastre">. También puedes arrastrar el archivo aquí</span>.</p>}
          {seleccion && <p className="importar-nombre"><strong>Archivo</strong> {seleccion.archivo.name}</p>}
          {error && <p className="importar-fallo" role="alert">{typeof error === 'string' ? error : error.message}</p>}
        </div>
        <div className="importar-acciones">
          <input ref={entrada} type="file" accept=".xlsx,.pdf" aria-label="Archivo del reporte" hidden
            onChange={(event) => {
              const archivo = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (archivo) void revisar(archivo);
            }} />
          <Boton variante={cargarEsPrincipal ? 'principal' : 'secundario'} aria-disabled={procesando || undefined}
            aria-describedby={seleccion ? undefined : 'importar-formatos'}
            onClick={() => { if (!ocupado.current) entrada.current?.click(); }}>
            {informe || recibo ? 'Seleccionar otro archivo' : 'Seleccionar archivo'}
          </Boton>
          {typeof error === 'string' && error && seleccion && !informe && (
            <Boton onClick={() => revisar(seleccion.archivo, seleccion.id)}>Reintentar revisión</Boton>
          )}
        </div>
      </div>
      <p className="importar-progreso" role="status">
        {fase === 'leyendo' && 'Revisando el archivo…'}
        {fase === 'aplicando' && 'Guardando las filas en la planificación…'}
      </p>
      {error instanceof ErrorPaginasPdf && error.paginas.length > 1 && (
        <DiagnosticosPdf clase="paginas omitidas" detalles={error.paginas} total={error.total} />
      )}
      {informe && (
        <section className="importar-informe" aria-labelledby="importar-informe">
          <header className="importar-informe-cabecera">
            <div>
              <h2 id="importar-informe" ref={titulo} tabIndex={-1}>
                {recibo ? 'Importación aplicada' : 'Vista previa'}
              </h2>
              <p>{recibo
                ? resumenAplicado
                : 'Puedes guardar las filas aptas, incluso las que tienen avisos. Corrige las rechazadas antes de volver a cargarlas.'}</p>
              {!recibo && aplicables === 0 && <p>{informe.resumen.invalidas
                ? 'Revisa las observaciones y corrige las filas en el Excel del estándar.'
                : 'El reporte no tiene filas nuevas para guardar.'}</p>}
              {recibo && <p>Las fechas del plan preventivo están en <Link className="importar-enlace" to="/preventivo">Plan preventivo · próximas fechas</Link>.</p>}
            </div>
            {recibo ? (
              <Link {...atributosBoton({ variante: cargarEsPrincipal ? 'secundario' : 'principal' })} to={volverAlTablero ? destinoTablero(recibo) : '/noche'}>
                <span className="ui-boton-texto">{volverAlTablero ? 'Ver trabajos importados' : 'Ver la noche en Trabajos'}</span>
                <IconoFlechaDerecha tamano={16} />
              </Link>
            ) : aplicables > 0 && (
              <Boton variante="principal" aria-disabled={procesando || undefined} onClick={confirmar}>
                {aplicables === 1 ? 'Aplicar 1 fila apta' : `Aplicar ${formato.format(aplicables)} filas aptas`}
              </Boton>
            )}
          </header>
          {errorAplicacion && <p className="importar-fallo" role="alert">{errorAplicacion}</p>}
          <dl className="importar-conteos">
            <div><dt>Aptas sin avisos</dt><dd>{formato.format(aplicables - advertidas)}</dd></div>
            <div><dt>Aptas con avisos</dt><dd>{formato.format(advertidas)}</dd></div>
            <div><dt>Rechazadas</dt><dd>{formato.format(informe.resumen.invalidas)}</dd></div>
            {informe.resumen.sinCambio > 0 && <div><dt>Ya guardadas, sin cambios</dt><dd>{formato.format(informe.resumen.sinCambio)}</dd></div>}
            {totalOmitidas > 0 && <div><dt>Páginas omitidas</dt><dd>{formato.format(totalOmitidas)}</dd></div>}
          </dl>
          {paginasOmitidas.length > 0 && <DiagnosticosPdf key={`${informe.id}-omitidas`} clase="paginas omitidas" detalles={paginasOmitidas} total={totalOmitidas} />}
          {lineasIgnoradas.length > 0 && <DiagnosticosPdf key={`${informe.id}-ignoradas`} clase="lineas ignoradas" detalles={lineasIgnoradas} total={informe.totalLineasPdfIgnoradas} />}
          <TablaAvisos key={informe.id} informe={informe} />
          {informe.tablasPdf && <RevisionPdf key={informe.id} informe={informe} />}
        </section>
      )}
    </>
  );
}

export default function Pantalla() {
  const rol = useRolSimulado();
  return (
    <section className="pantalla importar">
      <header className="importar-encabezado">
        <h1>Importar</h1>
        <p>Revisa el reporte semanal de la empresa antes de guardarlo en la planificación.</p>
        {rol === 'supervisor' && (
          <div className="importar-alta">O crea uno a mano con <Link className="importar-enlace" to="/trabajo/nuevo" state={{ desdeImportar: true }}>Nuevo trabajo</Link>.</div>
        )}
      </header>
      {rol === 'supervisor' ? (
        <>
          <section className="importar-estandar" aria-labelledby="importar-estandar">
            <div>
              <h2 id="importar-estandar">Estándar de reporte Pilas v1.1</h2>
              <p>Conserva los nombres de las columnas de la plantilla y sustituye los ejemplos por tus datos.</p>
            </div>
            <a {...atributosBoton({ variante: 'secundario' })} href={plantilla} download="plantilla-estandar-pilas-v1.1.xlsx">
              <span className="ui-boton-texto">Descargar plantilla estándar</span>
            </a>
          </section>
          <Importador key={rol} actor={rol} />
        </>
      ) : (
        <p role="status">Importar el plan es tarea del Supervisor. Cambia a Supervisor en el selector de rol de la cabecera.</p>
      )}
    </section>
  );
}
