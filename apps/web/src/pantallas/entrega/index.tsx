import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { Link, useParams } from 'react-router';
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@ui-sdk/react/alert-dialog';
import type { BloqueoEntrega, EstadoEntrega, EtapaEntrega } from '@compufest/dominio';
import { useRolSimulado, type RolSimulado } from '../../carcasa/rol-simulado';
import { atributosBoton, Boton, Volver } from '../../ui';
import { guardarVistaLocal, IntervencionNoEncontrada, leerVistaLocal, obtenerVista, prepararPropuesta, registrarEnComun, subirEvidencia } from './cliente';
import { SinConexion } from '../trabajos/fuente';
import { anclaHallazgo, Cadena, Evidencia, Hora, nombreRol, Reloj } from './custodia';
import { agruparCriticos, bloqueaVerificacion, etiquetaHallazgo, faltaEvidenciaRegistrada, mensajeBloqueo } from './bloqueos';
import {
  confirmarCorreccion, conCorreccionConfirmada, leerCorreccionesEnCola, MENSAJE_RECHAZO_CORRECCION, registrarCorreccion,
  type CorreccionRegistrada,
} from './evidencia';
import type { EventoConfirmadoV2 } from '../../datos/contrato-v2';
import { BotonSubirEvidencia, FormularioEvidencia, idBotonEvidencia } from './subir-evidencia';
import { ListaEntrega } from './lista';
import './entrega.css';

type Accion = 'entregar' | 'recibir' | 'verificar' | 'aprobar' | 'cerrar';

/** Corrección en la cola del teléfono, aún sin acuse del servidor (OF-FICHA, TMP-121). */
type CorreccionEnCola = Pick<CorreccionRegistrada, 'id' | 'alcance'> & { url: string; descripcion: string };
const REINTENTO_COLA_MS = 3000;

const entregaPendiente = { rol: 'mantenedor', accion: 'entregar', texto: 'Entregar trabajo', firma: 'la entrega del mantenedor' } as const;
const accionesOrden: Partial<Record<EstadoEntrega, { rol: RolSimulado; accion: Accion; texto: string; firma: string }>> = {
  planificada: entregaPendiente,
  en_curso: entregaPendiente,
  entregada: { rol: 'operador', accion: 'recibir', texto: 'Recibir vía', firma: 'la recepción del operador' },
  recibida: { rol: 'supervisor', accion: 'verificar', texto: 'Verificar trabajo', firma: 'la verificación del supervisor' },
};
const instrucciones: Record<RolSimulado, string> = {
  mantenedor: 'Entrega el trabajo con su foto. Después lo recibe el operador.',
  operador: 'Registra la recepción cuando el mantenedor haya entregado el trabajo. La vía la decides tú desde el PCC.',
  supervisor: 'Verifica el trabajo cuando conste la recepción del operador. Aprueba el trabajo una vez confirmada la evidencia y resueltos los hallazgos y conflictos pendientes.',
};
const tiposEvento = {
  entregar: 'entrega-registrada', recibir: 'recepcion-registrada', verificar: 'verificacion-registrada', aprobar: 'aprobacion-registrada',
  cerrar: 'hallazgo-cerrado',
} satisfies Record<Accion, EtapaEntrega | 'hallazgo-cerrado'>;
const prioridad: BloqueoEntrega['codigo'][] = ['R05', 'HALLAZGO_TRAMO', 'CONFLICTO_TRAMO', 'DATOS_PENDIENTES', 'R07', 'R06', 'CHECKLIST_INCOMPLETA', 'ETAPA_INVALIDA', 'ROL'];

function visitarHallazgo(evento: MouseEvent<HTMLAnchorElement>, ancla: string) {
  const destino = document.getElementById(ancla);
  if (!destino) return;
  evento.preventDefault();
  window.history.replaceState(window.history.state, '', `#${encodeURIComponent(ancla)}`);
  destino.focus();
  destino.scrollIntoView({ block: 'nearest' });
}

function Bloqueos({ lista, numeros, id }: {
  lista: readonly BloqueoEntrega[];
  numeros: ReadonlyMap<string, number>;
  id?: string;
}) {
  // El contrato da la regla y el destino, sin IOT para el trabajo relacionado.
  const relacionados = [...new Set(lista.flatMap(({ intervencionId }) => intervencionId ? [intervencionId] : []))];
  return (
    <ul id={id} className="entrega-motivos">
      {agruparCriticos(lista).map((grupo, i) => {
        const primero = grupo[0]!;
        const { codigo, intervencionId } = primero;
        const trabajoRelacionado = intervencionId ? (relacionados.length > 1 ? `trabajo relacionado n.º ${relacionados.indexOf(intervencionId) + 1}` : 'trabajo en conflicto') : '';
        const enlaces = grupo.flatMap((bloqueo) => {
          const { referencia } = bloqueo;
          const hallazgo = referencia && (codigo === 'R05' || codigo === 'HALLAZGO_TRAMO' || codigo === 'R07') ? referencia : null;
          if (!hallazgo) return [];
          const ancla = anclaHallazgo(hallazgo);
          const enlace = `Ver ${etiquetaHallazgo(bloqueo, numeros).toLowerCase()}`;
          return [bloqueo.intervencionId
            ? <Link key={hallazgo} to={`/entrega/${encodeURIComponent(bloqueo.intervencionId)}#${encodeURIComponent(ancla)}`}>{enlace} del {trabajoRelacionado}</Link>
            : <a key={hallazgo} href={`#${encodeURIComponent(ancla)}`} onClick={(evento) => visitarHallazgo(evento, ancla)}>{enlace}</a>];
        });
        return (
          <li key={`${codigo}-${intervencionId ?? ''}-${primero.referencia ?? ''}-${i}`}>
            <span>{mensajeBloqueo(primero, numeros)}</span>
            {enlaces}
            {!enlaces.length && intervencionId && (
              <Link to={`/entrega/${encodeURIComponent(intervencionId)}`}>
                Ver {trabajoRelacionado}{primero.referencia ? ` por la regla ${primero.referencia}` : ''}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Entrega de vía de una intervención. `nivel` 1: con su propio h1 (pantalla suelta o ficha sin el trabajo en el
 * tablero). `nivel` 2: dentro de la ficha del trabajo, cuyo h2 «Entrega de vía» la titula; sus encabezados bajan un
 * nivel y la cabecera del plan no se repite (ADR 0011, TMP-96).
 * `alCambiarDestino` publica el primer hallazgo cuya evidencia pendiente puede subir este rol (o null): el atajo de un
 * comentario que la pide solo se ofrece si existe (OF-FICHA r2, P2-2).
 */
export function Entrega({ id, rol, nivel = 1, alCambiarDestino }: {
  id: string; rol: RolSimulado; nivel?: 1 | 2; alCambiarDestino?: (hallazgoId: string | null) => void;
}) {
  const H2 = nivel === 1 ? 'h2' : 'h3';
  const H3 = nivel === 1 ? 'h3' : 'h4';
  const clase = nivel === 1 ? 'pantalla entrega' : 'entrega';
  const [datos, setDatos] = useState<Awaited<ReturnType<typeof obtenerVista>>>();
  const [error, setError] = useState<Error | null>(null);
  /** Hora de la copia del teléfono que se está mostrando (sin red o sin servidor), o null con la vista en vivo. */
  const [copiaDe, setCopiaDe] = useState<string | null>(null);
  const [enLinea, setEnLinea] = useState(navigator.onLine);
  const [mensaje, setMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [foto, setFoto] = useState<File>();
  const peticion = useRef<AbortController | null>(null);
  const escritura = useRef(false);
  const reintento = useRef<{ clave: string; enviar: () => Promise<void> } | null>(null);
  const enfocarSello = useRef(false);
  const motivo = useRef<HTMLHeadingElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const recuperarFoco = useRef(false);
  // Evidencia donde se pide: formulario abierto, correcciones en cola y aviso por hallazgo.
  const [abierta, setAbierta] = useState<string | null>(null);
  const [enCola, setEnCola] = useState<Record<string, CorreccionEnCola>>({});
  const [avisoEvidencia, setAvisoEvidencia] = useState<{ hallazgoId: string; texto: string; error: boolean } | null>(null);

  // Sin red o sin servidor, la última vista guardada en este teléfono para esta sesión (FICHA-ADJ r3, P2-1): con ella
  // «Después» enseña las correcciones que siguen en la cola. Nunca pisa una vista en vivo.
  const conVista = useRef(false);
  const cargarCopia = useCallback(async () => {
    if (conVista.current) return;
    const copia = await leerVistaLocal(id, rol);
    if (!copia || conVista.current) return;
    conVista.current = true;
    setDatos({ vista: copia.vista, cabeceras: copia.cabeceras });
    setCopiaDe(copia.guardadaEn ?? '');
  }, [id, rol]);

  const actualizar = useCallback(async () => {
    peticion.current?.abort();
    const actual = new AbortController();
    peticion.current = actual;
    try {
      const respuesta = await obtenerVista(id, rol, actual.signal);
      if (actual.signal.aborted) return;
      conVista.current = true;
      setDatos(respuesta);
      setError(null);
      setCopiaDe(null);
      void guardarVistaLocal(id, rol, respuesta, actual.signal);
    } catch (fallo) {
      if (actual.signal.aborted) return;
      // Sin red o sin servidor (no una respuesta del servidor), la copia del teléfono.
      setError(fallo instanceof Error ? fallo : new Error('No se pudo consultar la cadena.'));
      if (fallo instanceof SinConexion) void cargarCopia();
    }
  }, [id, rol, cargarCopia]);

  useEffect(() => {
    const red = () => {
      setEnLinea(navigator.onLine);
      if (navigator.onLine) void actualizar();
      else {
        peticion.current?.abort();
        void cargarCopia();
      }
    };
    const refrescarVisible = () => {
      if (navigator.onLine && document.visibilityState === 'visible') void actualizar();
    };
    red();
    const interval = window.setInterval(refrescarVisible, 8000);
    window.addEventListener('online', red);
    window.addEventListener('offline', red);
    document.addEventListener('visibilitychange', refrescarVisible);
    return () => {
      peticion.current?.abort();
      window.clearInterval(interval);
      window.removeEventListener('online', red);
      window.removeEventListener('offline', red);
      document.removeEventListener('visibilitychange', refrescarVisible);
    };
  }, [actualizar, cargarCopia]);

  const vista = datos?.vista;
  const soloLectura = vista?.modo === 'legado';
  // La corrección con su foto va por la cola del teléfono: se puede registrar también sin red (guardas v2: mantenedor y supervisor).
  const puedeCorregir = Boolean(vista) && !soloLectura && rol !== 'operador' && vista?.proyeccion.estado !== 'cancelada';
  const registrable = enLinea && !error && !soloLectura;
  const sellada = registrable && Boolean(vista?.liberada);
  const puedeAprobar = Boolean(rol === 'supervisor' && vista && registrable
    && vista.proyeccion.estado === 'verificada' && vista.bloqueosAprobacion.length === 0);

  useEffect(() => {
    if (sellada && enfocarSello.current) {
      motivo.current?.focus();
      enfocarSello.current = false;
    }
  }, [sellada]);

  // Si la firma retiró el botón (o lo desactivó) el foco cae a <body>: tras pintar el nuevo estado se lleva al
  // encabezado de la compuerta, que lo nombra, junto al anuncio del servidor (WCAG 2.4.3). Ligado a `datos`: corre
  // tras el render con la cadena nueva, aunque la traiga el sondeo y no la lectura de `guardar`.
  useEffect(() => {
    if (!recuperarFoco.current) return;
    recuperarFoco.current = false;
    const foco = document.activeElement;
    if (!foco || foco === document.body) motivo.current?.focus();
  }, [datos]);

  const idCargado = vista?.id;
  useEffect(() => {
    if (!idCargado || !window.location.hash.startsWith('#hallazgo-')) return;
    try {
      const objetivo = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
      objetivo?.focus({ preventScroll: true });
      objetivo?.scrollIntoView({ block: 'nearest' });
    } catch { /* Un fragmento inválido no identifica un hallazgo. */ }
  }, [idCargado]);

  // El acuse del registro es el estado confirmado de la corrección: se pinta ya, sin esperar a la lectura ni al sondeo.
  const aplicarAcuse = useCallback((acuse: EventoConfirmadoV2) => {
    setDatos((actual) => actual && { ...actual, vista: conCorreccionConfirmada(actual.vista, acuse) });
  }, []);

  // La cola del teléfono sube sola la corrección al volver la red; mientras quede alguna sin acuse se reintenta.
  const colaActual = useRef(enCola);
  useEffect(() => { colaActual.current = enCola; }, [enCola]);
  const quitarDeCola = useCallback((hallazgos: readonly string[]) => {
    for (const hallazgoId of hallazgos) {
      const url = colaActual.current[hallazgoId]?.url;
      if (url) URL.revokeObjectURL(url);
    }
    setEnCola((previa) => Object.fromEntries(Object.entries(previa).filter(([hallazgoId]) => !hallazgos.includes(hallazgoId))));
  }, []);
  useEffect(() => () => { for (const { url } of Object.values(colaActual.current)) URL.revokeObjectURL(url); }, []);
  useEffect(() => {
    if (!enLinea || Object.keys(enCola).length === 0) return;
    let vigente = true;
    let temporizador: number | undefined;
    const intentar = async () => {
      const confirmadas: string[] = [];
      const rechazadas: string[] = [];
      const acuses: EventoConfirmadoV2[] = [];
      for (const [hallazgoId, entrada] of Object.entries(enCola)) {
        const resultado = await confirmarCorreccion(entrada);
        if (resultado.estado === 'rechazada') rechazadas.push(hallazgoId);
        if (resultado.estado === 'confirmada') {
          confirmadas.push(hallazgoId);
          acuses.push(resultado.ack);
        }
      }
      if (!vigente) return;
      for (const acuse of acuses) aplicarAcuse(acuse);
      if (!confirmadas.length && !rechazadas.length) {
        temporizador = window.setTimeout(() => void intentar(), REINTENTO_COLA_MS);
        return;
      }
      // Una rechazada sale de la vista (queda en revisión en la cola de sincronización) y lo dice; si no, la subida.
      setAvisoEvidencia(rechazadas.length
        ? { hallazgoId: rechazadas[0]!, error: false, texto: MENSAJE_RECHAZO_CORRECCION }
        : { hallazgoId: confirmadas[0]!, error: false, texto: 'Evidencia subida al volver la conexión. La corrección queda pendiente de cierre.' });
      if (confirmadas.length) await actualizar();
      if (vigente) quitarDeCola([...confirmadas, ...rechazadas]);
    };
    void intentar();
    return () => {
      vigente = false;
      window.clearTimeout(temporizador);
    };
  }, [enLinea, enCola, actualizar, quitarDeCola, aplicarAcuse]);

  // Al reabrir la ficha, una corrección que sigue en la cola se ve en su hallazgo con su foto (OF-FICHA r2, P2-1): se
  // lee una vez por trabajo y rol; la cola de arriba la confirma cuando el registro responda. Hasta leerla no se ofrece
  // «Subir evidencia»: un solo envío por hallazgo.
  const hidratada = useRef<string | null>(null);
  const [colaLeida, setColaLeida] = useState<string | null>(null);
  const cabeceras = datos?.cabeceras;
  useEffect(() => {
    if (!idCargado || !cabeceras || !puedeCorregir) return;
    const clave = `${idCargado}:${rol}`;
    if (hidratada.current === clave) return;
    hidratada.current = clave;
    void leerCorreccionesEnCola({ intervencionId: idCargado, cabeceras, rol }).then((leidas) => {
      if (hidratada.current !== clave) return;
      // Una por hallazgo: la que esta vista ya guardó manda. Las URL se crean aquí, no en el actualizador (puro).
      const nuevas = leidas.filter(({ hallazgoId }) => !colaActual.current[hallazgoId]).map(({ hallazgoId, id: capturaId, alcance, descripcion, foto }) => (
        [hallazgoId, { id: capturaId, alcance, descripcion, url: foto ? URL.createObjectURL(foto) : '' }] as const));
      if (nuevas.length) setEnCola((previa) => ({ ...Object.fromEntries(nuevas), ...previa }));
    }, () => {
      // Sin acceso a la cola local tampoco se podría guardar otra: se sigue como si estuviera vacía.
    }).finally(() => { if (hidratada.current === clave) setColaLeida(clave); });
  }, [idCargado, cabeceras, puedeCorregir, rol]);
  useEffect(() => () => { hidratada.current = null; }, []);
  const colaLista = colaLeida === `${idCargado}:${rol}`;

  // Destino del atajo de los comentarios: el primer hallazgo con evidencia pendiente que este rol puede subir.
  const destinoEvidencia = puedeCorregir && colaLista && vista
    ? vista.proyeccion.hallazgos.find(({ registro, correccion, cierre }) => !cierre && !correccion && !enCola[registro.datos.hallazgoId])
      ?.registro.datos.hallazgoId ?? null
    : null;
  useEffect(() => { alCambiarDestino?.(destinoEvidencia); }, [alCambiarDestino, destinoEvidencia]);
  useEffect(() => () => alCambiarDestino?.(null), [alCambiarDestino]);

  async function subirCorreccion(hallazgoId: string, entrada: { archivo: File; descripcion: string }) {
    if (!datos || !vista || escritura.current) return;
    escritura.current = true;
    setEnviando(true);
    setAvisoEvidencia(null);
    let guardada = false;
    try {
      const registrada = await registrarCorreccion({
        intervencionId: vista.id, version: vista.proyeccion.version, hallazgoId, descripcion: entrada.descripcion,
        archivo: entrada.archivo, cabeceras: datos.cabeceras, rol,
      });
      guardada = true;
      if (registrada.ack) {
        // El hallazgo pasa a «Pendiente de cierre» con el acuse del registro; la lectura de abajo trae el resto.
        aplicarAcuse(registrada.ack);
        setAvisoEvidencia({ hallazgoId, error: false, texto: 'Evidencia subida. La corrección queda pendiente de cierre.' });
      } else {
        const url = URL.createObjectURL(registrada.foto.bytes);
        const anterior = colaActual.current[hallazgoId]?.url;
        if (anterior) URL.revokeObjectURL(anterior);
        setEnCola((previa) => ({ ...previa, [hallazgoId]: { id: registrada.id, alcance: registrada.alcance, url, descripcion: entrada.descripcion } }));
        setAvisoEvidencia({
          hallazgoId, error: false, texto: navigator.onLine
            ? 'La evidencia quedó guardada en este teléfono. Se subirá en cuanto el servidor responda.'
            : 'Sin red: la evidencia quedó guardada en este teléfono. Se subirá al volver la conexión.',
        });
      }
    } catch (fallo) {
      setAvisoEvidencia({ hallazgoId, error: true, texto: fallo instanceof Error ? fallo.message : 'No se pudo guardar la corrección.' });
    } finally {
      if (guardada && navigator.onLine) await actualizar();
      setEnviando(false);
      escritura.current = false;
      if (guardada) {
        setAbierta(null);
        // El formulario se va con el foco: pasa al encabezado del hallazgo, que anuncia su nuevo estado.
        requestAnimationFrame(() => document.getElementById(anclaHallazgo(hallazgoId))?.focus());
      }
    }
  }

  async function guardar(accion: Accion, hallazgoId?: string) {
    if (!datos || !vista || escritura.current || !registrable || (accion === 'aprobar' && !puedeAprobar)) return;
    escritura.current = true;
    setEnviando(true);
    setMensaje('');
    const version = vista.proyeccion.version;
    const clave = JSON.stringify([
      vista.id, datos.cabeceras['X-Servidor-Id'], datos.cabeceras['X-Revision-Permisos'], version, accion, hallazgoId,
      foto?.name, foto?.size, foto?.lastModified,
    ]);
    let enviado = false;
    try {
      if (reintento.current?.clave !== clave) {
        const argumentos: Record<string, string | string[]> = {};
        if (accion === 'entregar' && foto) argumentos.evidencias = [await subirEvidencia(vista.id, foto, datos.cabeceras)];
        if (accion === 'cerrar' && hallazgoId) {
          const evidencia = vista.proyeccion.hallazgos.find(({ registro }) => registro.datos.hallazgoId === hallazgoId)?.correccion;
          if (!evidencia) return;
          argumentos.hallazgoId = hallazgoId;
          argumentos.correccionEventoId = evidencia.id;
          argumentos.observacion = 'Corrección revisada con evidencia.';
        }
        const propuesta = await prepararPropuesta(vista.id, version, tiposEvento[accion], argumentos);
        reintento.current = { clave, enviar: () => registrarEnComun(propuesta, datos.cabeceras) };
      }
      await reintento.current.enviar();
      reintento.current = null;
      enviado = true;
      recuperarFoco.current = true;
      if (accion === 'aprobar') {
        enfocarSello.current = true;
        setConfirmar(false);
      }
      setMensaje('Acción confirmada por el servidor.');
    } catch (fallo) {
      setMensaje(fallo instanceof Error ? fallo.message : 'No se pudo confirmar la acción. Revisa el estado antes de reintentar.');
    } finally {
      await actualizar();
      setEnviando(false);
      escritura.current = false;
      if (enviado && accion === 'entregar') setFoto(undefined);
    }
  }

  if (error instanceof IntervencionNoEncontrada) return (
    <section className={clase} data-nivel={nivel}>
      {nivel === 1 && <h1 id="titulo-entrega" tabIndex={-1}>Entrega de vía</h1>}
      <p className="entrega-no-encontrada" role="status">{error.message}</p>
      <Volver to="/trabajos">Volver a Trabajos</Volver>
    </section>
  );

  if (!vista || !datos) return (
    <section className={clase} data-nivel={nivel}>
      {nivel === 1 && <h1 id="titulo-entrega" tabIndex={-1}>Entrega de vía</h1>}
      <p role="status">{!enLinea ? 'Sin conexión. Conéctate para consultar la cadena.' : error?.message ?? 'Consultando la cadena de custodia…'}</p>
      {enLinea && error && <Boton className="entrega-accion" onClick={actualizar}>Reintentar consulta</Boton>}
    </section>
  );

  const { proyeccion, plan, modo, bloqueosAprobacion } = vista;
  const etapa = accionesOrden[proyeccion.estado];
  const bloqueosEtapa = vista.bloqueosProximaEtapa.filter(({ codigo }) => codigo !== 'R07' || etapa?.accion !== 'entregar');
  const accionDelRol = etapa?.rol === rol && !soloLectura ? etapa : undefined;
  const requiereFoto = accionDelRol?.accion === 'entregar';
  const orden = plan.numeroIot ?? plan.numeroOrden;
  const firma = [...proyeccion.custodia].reverse().find(({ tipo }) => tipo === 'aprobacion-registrada');
  const numerosHallazgo = new Map(proyeccion.hallazgos.map(({ registro }, indice) => [registro.datos.hallazgoId, indice + 1]));
  const { estado } = proyeccion;
  const razones = bloqueosAprobacion.filter((bloqueo) => {
    if (bloqueo.codigo === 'R07') return faltaEvidenciaRegistrada(bloqueo, estado);
    if (bloqueo.codigo === 'ROL' || bloqueo.codigo === 'ETAPA_INVALIDA') return false;
    return bloqueo.codigo !== 'R06' || rol === 'supervisor' || estado === 'aprobada';
  }).sort((a, b) => prioridad.indexOf(a.codigo) - prioridad.indexOf(b.codigo));
  const cancelada = estado === 'cancelada';
  const aprobada = estado === 'aprobada';
  const bloqueada = !cancelada && razones.some((bloqueo) => bloqueaVerificacion(bloqueo, estado));
  const lista = estado === 'verificada' && registrable && razones.length === 0;
  const estadoCompuerta = cancelada ? 'cancelada' : sellada ? 'sellada' : bloqueada ? 'bloqueada' : lista ? 'lista' : 'en-cadena';
  const tituloCompuerta = cancelada ? 'Trabajo cancelado'
    : sellada ? 'Aprobación registrada'
      : aprobada ? bloqueada && registrable ? 'Trabajo aprobado · revisión pendiente' : 'Trabajo aprobado · confirmación pendiente'
        : bloqueada ? 'Verificación técnica bloqueada'
          : lista ? 'Lista para aprobar el trabajo'
            : etapa ? `En cadena · falta ${etapa.firma}` : 'En cadena · faltan condiciones por confirmar';
  const mostrarAprobacion = rol === 'supervisor' && estado === 'verificada' && !soloLectura;
  const motivosEtapa = bloqueosEtapa.filter((bloqueo) => !razones.some((razon) =>
    razon.codigo === bloqueo.codigo && razon.referencia === bloqueo.referencia && razon.intervencionId === bloqueo.intervencionId));
  // El crítico no retiene la recepción (acta CUX2-L2 r2, ADR 0012): el operador recibe con el crítico y su motivo a la vista.
  const recibeConCritico = accionDelRol?.accion === 'recibir' && razones.some(({ codigo }) => codigo === 'R05');

  return (
    <section className={clase} data-nivel={nivel}>
      <div className="entrega-cabecera">
        {nivel === 1 ? (
          <div>
            <h1 id="titulo-entrega" tabIndex={-1}>Entrega de vía</h1>
            <p className="entrega-tramo">{plan.zona.nombre} · {plan.via ? plan.via === 'ambas' ? 'Ambas vías' : `Vía ${plan.via}` : 'Vía: dato pendiente'}</p>
            <p><span className="entrega-dato">{orden}</span> · {plan.descripcion}</p>
            <p className="entrega-secundario">{plan.empresa} · Inicio {plan.inicio.hora ?? 'hora no consta'} · Confianza {plan.confianza ?? 'por determinar'}</p>
          </div>
        ) : (
          <p className="entrega-secundario">Inicio {plan.inicio.hora ?? 'hora no consta'} · Confianza {plan.confianza ?? 'por determinar'}</p>
        )}
        <Reloj apertura={vista.apertura} consultadoEn={vista.consultadoEn} />
      </div>
      <p className="entrega-contexto">{modo === 'sintetico' ? 'Datos inventados · Roles simulados' : 'Roles simulados'} · Regla a validar con el Metro</p>

      <div className="entrega-columnas">
        <section className="entrega-compuerta" data-estado={estadoCompuerta} aria-labelledby="titulo-compuerta">
          {accionDelRol && (
            <div className="entrega-etapa-accion">
              {requiereFoto && estado === 'planificada' && (
                <p>El inicio no consta. La entrega quedará registrada con ese aviso.</p>
              )}
              {requiereFoto && <CampoFoto rotulo="Evidencia de la entrega" alElegir={setFoto} />}
              <Boton className="entrega-accion" variante="principal" tamano="lg"
                icono={<span className="entrega-icono" data-icono={accionDelRol.accion} aria-hidden="true" />}
                disabled={!registrable || Boolean(bloqueosEtapa.length) || (requiereFoto && !foto)} cargando={enviando}
                aria-describedby={recibeConCritico ? 'condiciones-compuerta motivos-compuerta' : undefined}
                onClick={() => guardar(accionDelRol.accion)}>
                {accionDelRol.texto}
              </Boton>
              {accionDelRol.accion === 'recibir' && bloqueosEtapa.length > 0 && <p>Recepción en espera.</p>}
              {motivosEtapa.length > 0 && <Bloqueos lista={motivosEtapa} numeros={numerosHallazgo} />}
            </div>
          )}
          {mostrarAprobacion && (
            <Boton className="entrega-accion" variante="principal" tamano="lg" ref={boton}
              icono={<span className="entrega-icono" data-icono="aprobar" aria-hidden="true" />}
              aria-disabled={!puedeAprobar} cargando={enviando}
              aria-describedby={`titulo-compuerta condiciones-compuerta${razones.length ? ' motivos-compuerta' : ''}${!registrable ? ' estado-consulta-entrega' : ''}`}
              onClick={() => setConfirmar(true)}>
              Aprobar el trabajo
            </Boton>
          )}
          <div className="entrega-compuerta-titulo" aria-live="polite">
            <span className="entrega-senal" aria-hidden="true" />
            <H2 id="titulo-compuerta" className={sellada ? 'entrega-sello' : undefined}
              data-confirmada={sellada && mensaje === 'Acción confirmada por el servidor.' ? '' : undefined}
              ref={motivo} tabIndex={-1}>{tituloCompuerta}</H2>
          </div>
          {sellada ? (
            <>
              <p>Cadena sellada · <Hora instante={firma?.sincronizadoEnServidor} fecha /></p>
              <p>El operador decide sobre la vía según su procedimiento.</p>
            </>
          ) : !cancelada && <>
            {!aprobada && <p id="condiciones-compuerta">
              {recibeConCritico ? 'Puedes registrar la recepción con el hallazgo crítico abierto. La vía la decides tú desde el PCC.' : instrucciones[rol]}
            </p>}
            {razones.length > 0 && <Bloqueos id="motivos-compuerta" lista={razones} numeros={numerosHallazgo} />}
          </>}
          {(!enLinea || error) && (
            <div className="entrega-fallo">
              <p id="estado-consulta-entrega">{!enLinea ? 'Sin conexión. El último estado queda pendiente de confirmación.' : error?.message}</p>
              {copiaDe !== null && <p>Copia guardada en este teléfono{copiaDe ? <> el <Hora instante={copiaDe} fecha /></> : null}.</p>}
              {enLinea && <Boton className="entrega-accion" onClick={actualizar}>Reintentar consulta</Boton>}
            </div>
          )}
          {soloLectura && <Link to="/trabajos" className="entrega-enlace">Volver a Trabajos</Link>}
          <p role="status" className={mensaje ? 'entrega-aviso' : 'entrega-solo-lectura'}>{mensaje}</p>
        </section>

        <Cadena vista={vista} nivel={nivel} />
      </div>

      {proyeccion.hallazgos.length > 0 && <section className="entrega-hallazgos" aria-labelledby="titulo-evidencia">
        <H2 id="titulo-evidencia">Hallazgos y evidencia</H2>
        {proyeccion.hallazgos.map(({ registro, correccion, cierre }) => {
          const { hallazgoId, severidad, descripcion } = registro.datos;
          const ancla = anclaHallazgo(hallazgoId);
          const nombre = `Hallazgo n.º ${numerosHallazgo.get(hallazgoId)}`;
          const corrige = !cierre && puedeCorregir;
          // El reemplazo en cola manda sobre la foto confirmada hasta que el registro lo confirme o lo rechace (P2-1).
          const local = enCola[hallazgoId];
          const alternar = () => setAbierta((actual) => actual === hallazgoId ? null : hallazgoId);
          const aviso = avisoEvidencia?.hallazgoId === hallazgoId ? avisoEvidencia : null;
          return (
            <article className="entrega-hallazgo" key={registro.id} aria-labelledby={ancla}>
              <div className="entrega-hallazgo-titulo">
                <H3 id={ancla} tabIndex={-1}>{nombre}</H3>
                <span className="entrega-secundario">{cierre ? 'Cerrado' : correccion ? 'Pendiente de cierre' : 'Abierto'} · Severidad {severidad}</span>
              </div>
              <p>{descripcion}</p>
              {local ? <p>{local.descripcion}</p> : correccion ? <p>{correccion.datos.descripcion}</p> : null}
              {cierre && <p className="entrega-secundario">Cierre aceptado · {nombreRol[cierre.actor.rol]} · <Hora instante={cierre.sincronizadoEnServidor} fecha /></p>}
              <div className="entrega-fotos">
                <Evidencia titulo="Antes" evento={registro} vista={vista} cabeceras={datos.cabeceras} />
                <Evidencia titulo="Después" evento={local ? null : correccion} vista={vista} cabeceras={datos.cabeceras} local={local}
                  accion={corrige && colaLista && !correccion && !local
                    ? <BotonSubirEvidencia hallazgoId={hallazgoId} abierta={abierta === hallazgoId} alPulsar={alternar} />
                    : undefined} />
              </div>
              {corrige && correccion && colaLista && !local && (
                <BotonSubirEvidencia hallazgoId={hallazgoId} abierta={abierta === hallazgoId} alPulsar={alternar}
                  texto="Subir otra evidencia" />
              )}
              {corrige && !local && abierta === hallazgoId && (
                <FormularioEvidencia hallazgoId={hallazgoId} enviando={enviando} error={aviso?.error ? aviso.texto : ''}
                  alGuardar={(entrada) => void subirCorreccion(hallazgoId, entrada)}
                  alCancelar={() => {
                    setAbierta(null);
                    requestAnimationFrame(() => document.getElementById(idBotonEvidencia(hallazgoId))?.focus());
                  }} />
              )}
              <p role="status" className="entrega-aviso-evidencia">{aviso && !aviso.error ? aviso.texto : ''}</p>
              {/* Con un reemplazo en cola no se acepta la corrección anterior, cuya foto ya no se ve (FICHA-ADJ r3). */}
              {!cierre && registrable && proyeccion.estado !== 'cancelada' && rol === 'supervisor' && correccion && !local && (
                correccion.actor.id === datos.cabeceras['X-Actor-Id']
                  ? <p className="entrega-secundario">Otro supervisor debe aceptar esta corrección.</p>
                  : <Boton className="entrega-accion" disabled={enviando || !correccion.datos.evidencias.every((hash) => vista.evidenciasDisponibles.includes(hash))}
                    onClick={() => guardar('cerrar', hallazgoId)}>Aceptar cierre del {nombre.toLowerCase()}</Boton>
              )}
            </article>
          );
        })}
      </section>}

      <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
        <AlertDialogBackdrop className="entrega-dialogo-fondo" />
        <AlertDialogContent className="entrega-dialogo" finalFocus={() => boton.current ?? motivo.current}>
          <AlertDialogTitle>¿Aprobar el trabajo {orden}?</AlertDialogTitle>
          <AlertDialogDescription>El servidor volverá a comprobar la cadena de firmas, la evidencia y los hallazgos antes de registrar tu aprobación técnica.</AlertDialogDescription>
          <div className="entrega-dialogo-acciones">
            <AlertDialogClose {...atributosBoton({}, 'entrega-accion')}>Seguir revisando</AlertDialogClose>
            <AlertDialogClose {...atributosBoton({ variante: 'principal' }, 'entrega-accion')} disabled={!puedeAprobar || enviando}
              value="confirm" action={() => guardar('aprobar')}>
              <span className="entrega-icono" data-icono="aprobar" aria-hidden="true" />
              Confirmar aprobación
            </AlertDialogClose>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function CampoFoto({ rotulo, alElegir }: {
  rotulo: string;
  alElegir?: (foto: File | undefined) => void;
}) {
  const [archivo, setArchivo] = useState('');
  return (
    <label className="entrega-campo">
      <span>{rotulo} · JPG de hasta 2 MB</span>
      <span className="entrega-boton entrega-archivo">
        <input name="foto" type="file" accept="image/jpeg" onChange={(evento) => {
          const foto = evento.target.files?.[0];
          setArchivo(foto?.name ?? '');
          alElegir?.(foto);
        }} />
        <span>Elegir foto</span>
      </span>
      {archivo && <span className="entrega-secundario" aria-hidden="true">{archivo}</span>}
    </label>
  );
}

export default function Pantalla() {
  const { id } = useParams();
  const rol = useRolSimulado();
  return id ? <Entrega key={`${id}:${rol}`} id={id} rol={rol} /> : <ListaEntrega key={rol} rol={rol} />;
}
