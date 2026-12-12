import {
  Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle, DialogTrigger,
} from '@ui-sdk/react/dialog';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'react-router';
import {
  ejecutarOrden, interpretarPregunta, LIMITE_BUSQUEDA, LIMITE_ORDEN, sugerirOrdenes,
  type EnlaceAsistente, type PasoAsistente, type RespuestaAsistente,
} from '../../../../packages/dominio/src/asistente/index.js';
import { CreditosIconos } from '../carcasa/creditos';
import { useRolSimulado, type RolSimulado } from '../carcasa/rol-simulado';
import { EVENTO_ABRIR_GUIA, usarAtajoDialogo } from '../carcasa/atajos';
import { MascotaAnimada, type EstadoAnimado } from '../marca/MascotaAnimada';
import { atributosBoton, Boton } from '../ui/Boton';
import { IconoCerrar, IconoFlechaDerecha } from '../ui/iconos';
import { Pastilla } from '../ui/Pastilla';
import type { AperturaGuia } from './apertura';
import { consultarPilas, crearFuentesAsistente } from './cliente';
import './asistente.css';

type EstadoMascota = 'reposo' | 'pensando' | 'listo' | 'alerta' | 'sin-red';
type Resultado = Awaited<ReturnType<typeof ejecutarOrden>>;
type Turno = { id: number; pregunta: string; resultado: Resultado; aviso?: string };

const estadosMarca: Record<EstadoMascota, EstadoAnimado> = {
  reposo: 'reposo', pensando: 'pensando', listo: 'celebra', alerta: 'alerta', 'sin-red': 'alerta',
};

function mascotaGuia(estado: EstadoMascota) {
  return <span className="asistente-mascota" data-estado={estado}>
    <MascotaAnimada key={estado} estado={estadosMarca[estado]} tamano="md" />
  </span>;
}

function observarRed(cambio: () => void) {
  window.addEventListener('online', cambio);
  window.addEventListener('offline', cambio);
  return () => {
    window.removeEventListener('online', cambio);
    window.removeEventListener('offline', cambio);
  };
}

const leerRed = () => navigator.onLine;
const leerRedServidor = () => true;
const formatoCopia = new Intl.DateTimeFormat('es-EC', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Guayaquil' });

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

function destino(enlace: EnlaceAsistente, referencia?: string) {
  if (enlace.pantalla === 'entrega') {
    const url = `/entrega/${encodeURIComponent(enlace.id)}`;
    const codigo = uuid.test(enlace.id) ? referencia?.split(' · ')[1] : enlace.id;
    const nombre = enlace.hallazgoId ? 'Ver hallazgo' : 'Ver entrega del trabajo';
    return {
      url: enlace.hallazgoId ? `${url}#hallazgo-${encodeURIComponent(enlace.hallazgoId)}` : url,
      texto: codigo ? `${nombre} · ${codigo}` : nombre,
    };
  }
  if (enlace.pantalla === 'cumplimiento') {
    const query = new URLSearchParams({ ...enlace.periodo, ...(enlace.corte === undefined ? {} : { corte: enlace.corte }) });
    return { url: `/cumplimiento?${query}#cumplimiento-criterio`, texto: 'Cumplimiento' };
  }
  const parametros = new URLSearchParams({ confianza: 'baja' });
  if (enlace.fecha) parametros.set('noche', enlace.fecha);
  if (enlace.conflicto) parametros.set('conflicto', enlace.conflicto);
  if (enlace.trabajo) parametros.set('trabajo', enlace.trabajo);
  if (enlace.zona) parametros.set('zona', enlace.zona);
  return { url: `/noche?${parametros}`, texto: enlace.conflicto ? `Línea · ${enlace.conflicto}` : 'Línea' };
}

function FichaIndice({ id, descripcion }: { id: string; descripcion?: string }) {
  const ficha = useRef<HTMLDetailsElement>(null);
  const ancla = `${useId().replace(/[^\w-]/gu, '')}-${id}`;
  return (
    <>
      <div className="asistente-enlaces">
        <a href={`#${encodeURIComponent(ancla)}`} onClick={(evento) => {
          if (evento.ctrlKey || evento.metaKey || evento.shiftKey || evento.altKey) return;
          evento.preventDefault();
          if (ficha.current) {
            ficha.current.hidden = false;
            ficha.current.open = true;
            ficha.current.querySelector('summary')?.focus();
          }
        }}>Ver ficha del índice</a>
      </div>
      <details className="asistente-ficha" id={ancla} ref={ficha} hidden>
        <summary>Ficha del índice</summary>
        <p>{id}</p>
        {descripcion && <p>{descripcion}</p>}
      </details>
    </>
  );
}

function Respuesta({ datos, alNavegar }: {
  datos: RespuestaAsistente; alNavegar: () => void;
}) {
  return (
    <section className="asistente-respuesta">
      <h3>{datos.titulo}</h3>
      {datos.criterio && datos.criterio !== datos.titulo && <p className="asistente-criterio"><strong>{datos.criterio}</strong></p>}
      {datos.avisoMetodo && <p className="asistente-criterio">{datos.avisoMetodo}</p>}
      {datos.guardadaEn && <p className="asistente-copia">Lectura guardada · {formatoCopia.format(new Date(datos.guardadaEn))} (Guayaquil)</p>}
      <ul>
        {datos.lineas.map(({ texto, enlaces, referencia, ficha }, indice) => (
          <li key={ficha?.id ?? indice}>
            <p>{texto}</p>
            {referencia && <small>{referencia}</small>}
            {enlaces.length > 0 && (
              <div className="asistente-enlaces">
                {enlaces.map((enlace) => {
                  const { url, texto } = destino(enlace, referencia);
                  return <Link key={url} to={url} onClick={(evento) => {
                    if (!evento.ctrlKey && !evento.metaKey && !evento.shiftKey && !evento.altKey) alNavegar();
                  }}>{texto}</Link>;
                })}
              </div>
            )}
            {ficha && <FichaIndice {...ficha} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Secuencia({ pasos }: { pasos: readonly PasoAsistente[] }) {
  return (
    <section className="asistente-secuencia" aria-label="Pasos de la consulta">
      <ol>
        {pasos.map(({ estado, rotulo, detalle }) => (
          <li key={rotulo} data-estado={estado}>
            <div><span>{rotulo}</span><strong>{estado}</strong></div>
            {detalle && <p>{detalle}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Asistente() {
  const rol = useRolSimulado();
  const ubicacion = useLocation();
  const consulta = new URLSearchParams(ubicacion.search);
  // ADR 0011: la Noche es la vista Línea del tablero (`/trabajos?vista=linea`, alias `/noche`); su contexto es el mismo.
  const enLinea = ubicacion.pathname === '/trabajos' && consulta.get('vista') === 'linea';
  const seleccion = ubicacion.pathname === '/noche' || enLinea ? consulta.get('noche') : null;
  const fecha = seleccion && /^\d{4}-\d{2}-\d{2}$/u.test(seleccion) ? seleccion : undefined;
  const pantalla = enLinea ? 'noche' : ubicacion.pathname.split('/')[1] ?? '';
  return <GuiaPorContexto key={rol} rol={rol} fecha={fecha} pantalla={pantalla} />;
}

function GuiaPorContexto({ rol, fecha, pantalla }: { rol: RolSimulado; fecha?: string; pantalla: string }) {
  const conRed = useSyncExternalStore(observarRed, leerRed, leerRedServidor);
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [errorEntrada, setErrorEntrada] = useState('');
  const [historial, setHistorial] = useState<Turno[]>([]);
  const [pendiente, setPendiente] = useState<Turno>();
  const [anuncio, setAnuncio] = useState('');
  const entrada = useRef<HTMLInputElement>(null);
  const disparador = useRef<HTMLButtonElement>(null);
  usarAtajoDialogo('J', disparador, () => abrir({
    origen: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    pregunta: '',
  }));
  const ejecucion = useRef<AbortController | null>(null);
  const proximoTurno = useRef(0);
  const ultimoTurno = useRef<HTMLLIElement>(null);
  const conversacion = useRef<HTMLDivElement>(null);
  const irAlContenido = useRef(false);
  const volverA = useRef<HTMLElement | null>(null);
  const errorId = useId();

  useEffect(() => () => ejecucion.current?.abort(), []);

  const recibirApertura = useEffectEvent((evento: Event) => {
    if (evento instanceof CustomEvent) abrir(evento.detail as AperturaGuia);
  });
  useEffect(() => {
    const recibir = (evento: Event) => recibirApertura(evento);
    window.addEventListener(EVENTO_ABRIR_GUIA, recibir);
    return () => window.removeEventListener(EVENTO_ABRIR_GUIA, recibir);
  }, []);

  const ultimoId = pendiente?.id ?? historial.at(-1)?.id;
  useEffect(() => {
    if (abierto && conversacion.current) {
      conversacion.current.scrollTop = ultimoTurno.current?.offsetTop ?? 0;
    }
  }, [abierto, ultimoId]);

  function abrir({ origen, pregunta }: AperturaGuia) {
    irAlContenido.current = false;
    volverA.current = origen === document.body ? null : origen;
    setAbierto(true);
    if (pregunta) void ejecutar(pregunta);
  }

  function cerrar() {
    setAbierto(false);
    if (ejecucion.current) {
      ejecucion.current.abort();
      ejecucion.current = null;
      setTexto(pendiente?.pregunta ?? '');
      setPendiente(undefined);
      setAnuncio('');
    }
  }

  function completar(valor: string) {
    setTexto(valor);
    setErrorEntrada('');
    entrada.current?.focus();
  }

  async function ejecutar(pregunta: string) {
    if (ejecucion.current) return;
    const orden = interpretarPregunta(pregunta);
    if (!orden) {
      setErrorEntrada(pregunta.trim()
        ? `Acorta la pregunta a ${LIMITE_BUSQUEDA} caracteres.`
        : 'Escribe una pregunta o elige una sugerencia.');
      entrada.current?.focus();
      return;
    }

    const control = new AbortController();
    ejecucion.current = control;
    const turno = { id: ++proximoTurno.current, pregunta: pregunta.trim(), resultado: { pasos: [] } };
    setErrorEntrada('');
    setTexto('');
    setPendiente(turno);
    entrada.current?.focus();
    try {
      const alCambiar = (nuevos: readonly PasoAsistente[]) => {
        if (control.signal.aborted) return;
        setPendiente({ ...turno, resultado: { pasos: nuevos } });
        const activo = nuevos.find(({ estado }) => estado === 'en curso');
        if (activo) setAnuncio(`En curso. ${activo.rotulo}.`);
      };
      const resultado = await (orden.tipo === 'consulta'
        ? consultarPilas(orden.texto, { rol, senal: control.signal, alCambiar })
        : ejecutarOrden(orden, crearFuentesAsistente(rol, control.signal, fecha), alCambiar, control.signal));
      if (control.signal.aborted) return;
      setHistorial((previo) => [...previo, { ...turno, resultado }]);
      const fallo = resultado.pasos.find(({ estado }) => estado === 'fallo');
      const { titulo, criterio, avisoMetodo } = resultado.respuesta ?? {};
      setAnuncio(fallo ? `${fallo.rotulo}. ${fallo.detalle ?? 'El paso falló.'}`
        : [...new Set([titulo, criterio, avisoMetodo])].filter(Boolean).join('. '));
    } catch {
      if (!control.signal.aborted) {
        const aviso = 'La consulta se interrumpió. Vuelve a intentarlo.';
        setHistorial((previo) => [...previo, { ...turno, aviso }]);
        setAnuncio(aviso);
      }
    } finally {
      if (ejecucion.current === control) {
        ejecucion.current = null;
        setPendiente(undefined);
      }
    }
  }

  const ultima = historial.at(-1);
  const respuesta = ultima?.resultado.respuesta;
  const fallo = ultima?.aviso || ultima?.resultado.pasos.some(({ estado }) => estado === 'fallo');
  const ocupado = pendiente !== undefined;
  const estado: EstadoMascota = !conRed ? 'sin-red' : ocupado ? 'pensando' : respuesta?.guardadaEn ? 'sin-red'
    // Una respuesta sin coincidencias no se celebra (OF-CARCASA-P2 P2-1).
    : fallo || errorEntrada ? 'alerta' : respuesta && !respuesta.vacia ? 'listo' : 'reposo';
  const rotuloEstado: Record<EstadoMascota, string> = {
    reposo: 'Registro local', pensando: 'Pensando…', listo: 'Consulta lista', alerta: 'Revisa la consulta',
    'sin-red': conRed ? 'Lectura guardada' : 'Sin red',
  };
  const sugerencias = (
    <ul>
      {sugerirOrdenes(texto, { rol, pantalla }).map(({ tipo, ejemplo, entrada }) => (
        <li key={tipo}><Boton variante="secundario" forma="pastilla" disabled={ocupado}
          onClick={() => completar(entrada)}>{ejemplo}</Boton></li>
      ))}
    </ul>
  );

  return (
    <Dialog open={abierto} onOpenChange={(valor) => { if (!valor) cerrar(); }}>
      <DialogTrigger hidden ref={disparador} aria-label="Abrir guía" />
      <DialogBackdrop className="asistente-velo" />
      <DialogContent
        className="asistente-panel" initialFocus={() => entrada.current}
        finalFocus={() => {
          const origen = volverA.current;
          if (!irAlContenido.current && origen?.isConnected && origen.getClientRects().length) return origen;
          return document.getElementById('contenido');
        }}
      >
        <div className="asistente-cabecera">
          {mascotaGuia(estado)}
          <div>
            <DialogTitle>Guía de la noche</DialogTitle>
            <p className="asistente-estado">{rotuloEstado[estado]}</p>
          </div>
          <DialogClose {...atributosBoton({ variante: 'fantasma' }, 'asistente-cerrar')}
            aria-label="Cerrar" title="Cerrar"><IconoCerrar /></DialogClose>
        </div>
        <div className="asistente-cuerpo" ref={conversacion}>
          {ultimoId === undefined ? (
            <section className="asistente-sugerencias">
              <h3>Preguntas sugeridas</h3>
              {sugerencias}
            </section>
          ) : (
            <details className="asistente-sugerencias">
              <summary>Preguntas sugeridas</summary>
              {sugerencias}
            </details>
          )}
          <ol className="asistente-conversacion" aria-label="Conversación">
            {(pendiente ? [...historial, pendiente] : historial).map(({ id, pregunta, resultado, aviso }) => (
              <li className="asistente-turno" key={id} ref={id === ultimoId ? ultimoTurno : undefined}>
                <p className="asistente-pregunta"><strong>Tú</strong> <span>{pregunta}</span></p>
                <div className="asistente-burbuja">
                  <Pastilla className="asistente-autor" tamano="sm">Pilas</Pastilla>
                  {resultado.respuesta && <Respuesta datos={resultado.respuesta} alNavegar={() => {
                    irAlContenido.current = true;
                    cerrar();
                  }} />}
                  {aviso && <p>{aviso}</p>}
                  {resultado.pasos.length > 0 && (
                    resultado.respuesta
                      ? <details className="asistente-pasos"><summary>Pasos de la consulta</summary>
                          <Secuencia pasos={resultado.pasos} />
                        </details>
                      : <Secuencia pasos={resultado.pasos} />
                  )}
                </div>
              </li>
            ))}
          </ol>
          <p className="asistente-creditos etiqueta"><CreditosIconos /></p>
        </div>
        <div className="asistente-compositor">
          <form onSubmit={(evento) => {
            evento.preventDefault();
            void ejecutar(texto);
          }} className="asistente-formulario">
            <Field name="pregunta" invalid={!!errorEntrada} className="asistente-campo">
              <FieldLabel>Pregunta u orden</FieldLabel>
              <div className="asistente-captura">
                <Input
                  ref={entrada} value={texto} onValueChange={(valor) => {
                    setTexto(valor);
                    setErrorEntrada('');
                  }} maxLength={LIMITE_ORDEN}
                  autoComplete="off" spellCheck={false} readOnly={ocupado}
                  aria-describedby={errorEntrada ? errorId : undefined}
                  onKeyDown={(evento) => {
                    if (evento.key === 'Enter' && evento.nativeEvent.isComposing) evento.preventDefault();
                  }}
                />
                <Boton className="asistente-ejecutar" variante="principal" type="submit"
                  aria-disabled={ocupado} iconoFinal={<IconoFlechaDerecha tamano={16} />}>
                  Enviar
                </Boton>
              </div>
            </Field>
            {errorEntrada && <p id={errorId} role="alert">{errorEntrada}</p>}
          </form>
          <p className="asistente-lector" role="status" aria-live="polite" aria-atomic="true">{anuncio}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
