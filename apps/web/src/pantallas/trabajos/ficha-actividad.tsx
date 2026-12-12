import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useFlujoEventos } from '../../sincronizacion/flujo';
import { AtajoEvidencia } from './ficha-atajo';
import type { FotoPreparada } from '../inspeccion/foto';
import {
  comentar, leerActividad, leerImagenComentario, observarAlcances, prepararImagenComentario, puedeAdjuntarImagen,
  sincronizarComentarios, vigenciaDe, type ContextoLectura, type LecturaActividad,
} from './fuente';
import { Icono } from './iconos';
import { NOMBRE_ROL, type ActividadItem, type Rol, type TrabajoTablero } from './modelo';
import { dia, haceCuanto, hora } from './piezas';
import './ficha-actividad.css';

/**
 * Esperas entre reintentos de los comentarios en cola tras volver la red (unos 40 s en total). Cubren la concesión de
 * la cola que deja una recarga a mitad de una sincronización (hasta 20 s, sincronizacion/transporte.ts).
 */
const REINTENTOS_COMENTARIOS_MS = [1500, 2000, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000] as const;

function Avatar({ rol }: { rol: ActividadItem['actor']['rol'] }) {
  const letra = rol === 'sistema' ? 'S' : NOMBRE_ROL[rol][0];
  return <span className="tb-avatar" data-rol={rol} aria-hidden="true">{letra}</span>;
}

type EstadoActividad = { items: ActividadItem[]; lectura: LecturaActividad } | null;

function VistaPrevia({ imagen }: { imagen: FotoPreparada }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const temporal = URL.createObjectURL(imagen.bytes);
    setUrl(temporal);
    return () => URL.revokeObjectURL(temporal);
  }, [imagen]);
  return url ? <img className="tb-comentario-previa" src={url} alt="Vista previa de la imagen adjunta" /> : null;
}

type DatosImagen = {
  adjunto: ActividadItem['adjuntos'][number];
  intervencionId: string;
  alcance: ContextoLectura;
  pendiente: boolean;
  descripcion: string;
};

/**
 * Imágenes confirmadas ya leídas, por vigencia del alcance, trabajo y hash (FICHA-ADJ r3, P1-2 de REV-OF-ADJUNTOS-r2).
 * El hash fija el contenido, así que la copia nunca queda vieja; la vigencia cambia con la sesión o los permisos. Cada
 * lectura de la actividad trae un objeto `alcance` nuevo: sin esto, la imagen abierta se volvía a descargar con cada
 * comentario y, con carga, pasaba a «Imagen no disponible». Pocas entradas: son JPEG de hasta 2 MiB en un teléfono.
 */
const IMAGENES_EN_MEMORIA = 6;
const ESPERA_IMAGEN_MS = 30_000;
const imagenesLeidas = new Map<string, Promise<Blob>>();

function leerImagenUnaVez(intervencionId: string, adjunto: string, alcance: ContextoLectura, pendiente: boolean): Promise<Blob> {
  // La imagen en cola se lee del propio dispositivo (IndexedDB): no se guarda aquí, cambia al confirmarse.
  if (pendiente) return leerImagenComentario(intervencionId, adjunto, alcance, true, AbortSignal.timeout(ESPERA_IMAGEN_MS));
  const clave = JSON.stringify([alcance.vigencia, intervencionId, adjunto]);
  let lectura = imagenesLeidas.get(clave);
  if (!lectura) {
    lectura = leerImagenComentario(intervencionId, adjunto, alcance, false, AbortSignal.timeout(ESPERA_IMAGEN_MS));
    lectura.catch(() => { if (imagenesLeidas.get(clave) === lectura) imagenesLeidas.delete(clave); });
    imagenesLeidas.set(clave, lectura);
    if (imagenesLeidas.size > IMAGENES_EN_MEMORIA) imagenesLeidas.delete(imagenesLeidas.keys().next().value!);
  }
  return lectura;
}

function olvidarImagen(intervencionId: string, adjunto: string, alcance: ContextoLectura) {
  imagenesLeidas.delete(JSON.stringify([alcance.vigencia, intervencionId, adjunto]));
}

function ContenidoImagen({ adjunto, intervencionId, alcance, pendiente, descripcion, alAnunciar, alReintentar }: DatosImagen & {
  alAnunciar: (texto: string) => void;
  /** «Reintentar» desaparece al pulsarlo: el foco pasa a la pastilla, que sigue anunciando la carga. */
  alReintentar: () => void;
}) {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState(false);
  const [intento, setIntento] = useState(0);
  // El efecto depende de la vigencia, no del objeto: una relectura de la actividad no vuelve a pedir la imagen.
  const alcanceActual = useRef(alcance);
  useEffect(() => { alcanceActual.current = alcance; });
  const { vigencia } = alcance;
  useEffect(() => {
    let vigente = true;
    let temporal: string | undefined;
    setError(false);
    alAnunciar('Cargando imagen…');
    void leerImagenUnaVez(intervencionId, adjunto.id, alcanceActual.current, pendiente)
      .then((imagen) => {
        if (!vigente) return;
        temporal = URL.createObjectURL(imagen);
        setUrl(temporal);
        alAnunciar('Imagen desplegada.');
      })
      .catch(() => {
        if (!vigente) return;
        setError(true);
        alAnunciar('Imagen no disponible.');
      });
    return () => {
      vigente = false;
      if (temporal) URL.revokeObjectURL(temporal);
    };
  }, [adjunto.id, intervencionId, pendiente, vigencia, intento, alAnunciar]);
  if (error) {
    return (
      <div className="tb-comentario-fallo">
        <p>Imagen no disponible.</p>
        <button type="button" className="tb-boton" onClick={() => {
          olvidarImagen(intervencionId, adjunto.id, alcanceActual.current);
          alReintentar();
          setUrl(undefined);
          setIntento((n) => n + 1);
        }}>Reintentar</button>
      </div>
    );
  }
  if (!url) return <p>Cargando imagen…</p>;
  return (
    <img className="tb-comentario-imagen" src={url} alt={descripcion} loading="lazy" decoding="async"
      onError={() => {
        olvidarImagen(intervencionId, adjunto.id, alcanceActual.current);
        setError(true);
        alAnunciar('Imagen no disponible.');
      }} />
  );
}

function ImagenAdjunta(datos: DatosImagen) {
  const id = useId();
  const [abierta, setAbierta] = useState(false);
  // Región viva fija (P3-6): ya montada antes de que cambie su texto, para que el lector la anuncie.
  const [anuncio, setAnuncio] = useState('');
  const pastilla = useRef<HTMLButtonElement>(null);
  const enfocarPastilla = useCallback(() => pastilla.current?.focus(), []);
  const { bytes } = datos.adjunto;
  return (
    <div className="tb-comentario-adjunto">
      <button ref={pastilla} type="button" className="tb-boton tb-comentario-pastilla" aria-expanded={abierta} aria-controls={id}
        onClick={() => {
          setAbierta((anterior) => !anterior);
          setAnuncio('');
        }}>
        {abierta ? <Icono.anterior /> : <Icono.siguiente />}
        Imagen adjunta{typeof bytes === 'number' ? ` · ${Math.max(1, Math.round(bytes / 1024))} KB` : ''}
      </button>
      <span className="visualmente-oculto" role="status">{abierta ? anuncio : ''}</span>
      <div id={id} hidden={!abierta}>
        {abierta ? <ContenidoImagen key={String(datos.pendiente)} {...datos} alAnunciar={setAnuncio} alReintentar={enfocarPastilla} /> : null}
      </div>
    </div>
  );
}

export function Actividad({ trabajo, rol, puedeComentar }: { trabajo: TrabajoTablero; rol: Rol; puedeComentar: boolean }) {
  const [actividad, setActividad] = useState<EstadoActividad>(null);
  const items = actividad?.items ?? null;
  const vigencia = useSyncExternalStore(observarAlcances, () => vigenciaDe(rol));
  const alcance = actividad?.lectura.estado === 'lista' && actividad.lectura.alcance.vigencia === vigencia
    ? actividad.lectura.alcance : undefined;
  const [texto, setTexto] = useState('');
  const [imagen, setImagen] = useState<FotoPreparada>();
  const [estadoImagen, setEstadoImagen] = useState('');
  const [preparando, setPreparando] = useState(false);
  const [estado, setEstado] = useState<{ tipo: 'idle' | 'enviando' | 'ok' | 'aviso' | 'error'; mensaje: string }>({ tipo: 'idle', mensaje: '' });
  const [version, setVersion] = useState(0);
  const campo = useRef<HTMLTextAreaElement>(null);
  const archivo = useRef<HTMLInputElement>(null);
  const adjuntar = useRef<HTMLButtonElement>(null);
  const enviando = useRef(false);
  /** Si la última lectura válida traía comentarios de este trabajo aún en la cola del dispositivo. */
  const conCola = useRef(false);
  /** Turno de la última lectura pedida: una lectura que llega tarde no pisa a otra pedida después. */
  const turno = useRef(0);

  const refrescar = useCallback(() => setVersion((n) => n + 1), []);
  const leer = useCallback(async (signal: AbortSignal) => {
    const mio = ++turno.current;
    const lectura = await leerActividad(trabajo.id, rol, signal)
      .catch((): LecturaActividad => ({ estado: 'error', mensaje: 'No se pudo leer la actividad de este trabajo.' }));
    if (mio !== turno.current || signal.aborted) return null;
    // Un error no dice si la cola se vació: se conserva lo último que se supo.
    if (lectura.estado === 'lista') conCola.current = lectura.eventos.some((evento) => evento.pendiente);
    setActividad({ lectura, items: lectura.estado === 'lista' ? lectura.eventos : [] });
    return lectura;
  }, [trabajo.id, rol]);

  // Tiempo real (TIEMPO-REAL, TMP-84): un evento de ESTE trabajo en el registro relee la actividad (una vez por ráfaga).
  const { ultimoEvento } = useFlujoEventos({ actorId: rol, intervencionId: trabajo.id });
  useEffect(() => {
    if (!ultimoEvento) return;
    const temporizador = setTimeout(refrescar, 250);
    return () => clearTimeout(temporizador);
  }, [ultimoEvento, refrescar]);

  useEffect(() => {
    const control = new AbortController();
    void leer(control.signal);
    return () => control.abort();
  }, [leer, version]);

  useEffect(() => {
    let vigente = true;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const control = new AbortController();
    // La cola es la misma que usa la inspección de esta ficha: si al volver la red ya había otra sincronización en
    // curso, esa pasada pudo saltarse los comentarios aún en espera de reintento. Se reintenta unas veces mientras
    // queden pendientes y haya red, en vez de esperar al próximo cambio de red (TMP-96).
    const intentar = async (intento: number) => {
      const habia = conCola.current;
      const enviados = await sincronizarComentarios(rol);
      if (!vigente) return;
      // leerActividad ya suma los comentarios en cola de este trabajo (marcados `pendiente`): una sola lectura sirve
      // para pintar la actividad y para decidir si queda algo por reintentar.
      const lectura = await leer(control.signal);
      if (!vigente) return;
      const quedan = conCola.current;
      // También si otra sincronización (la de la inspección, que comparte la cola) envió los comentarios antes: el
      // estado no se queda en «Se enviará al volver la conexión» cuando ya no queda nada en cola.
      if (enviados || (habia && !quedan && lectura?.estado === 'lista')) {
        setEstado((anterior) => anterior.tipo === 'enviando' || anterior.tipo === 'error'
          ? anterior : { tipo: 'ok', mensaje: 'Se sincronizaron cambios de la cola.' });
      }
      if (quedan && navigator.onLine && intento < REINTENTOS_COMENTARIOS_MS.length) {
        temporizador = setTimeout(() => void intentar(intento + 1), REINTENTOS_COMENTARIOS_MS[intento]);
      }
    };
    const alVolverRed = () => {
      clearTimeout(temporizador);
      void intentar(0);
    };
    window.addEventListener('online', alVolverRed);
    return () => {
      vigente = false;
      clearTimeout(temporizador);
      control.abort();
      window.removeEventListener('online', alVolverRed);
    };
  }, [rol, leer]);

  const elegirImagen = async (seleccion: File | undefined) => {
    if (!seleccion || preparando || enviando.current) return;
    setPreparando(true);
    setEstadoImagen('Preparando imagen…');
    try {
      setImagen(await prepararImagenComentario(seleccion));
      setEstadoImagen('Imagen adjunta; se envía con el comentario.');
    } catch (error) {
      setEstadoImagen(error instanceof Error ? error.message : 'No se pudo preparar la imagen.');
    } finally {
      setPreparando(false);
    }
  };

  const quitarImagen = () => {
    setImagen(undefined);
    setEstadoImagen('Imagen retirada.');
    adjuntar.current?.focus();
  };

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    if (!puedeComentar || enviando.current || preparando) return;
    if (!texto.trim()) {
      setEstado({ tipo: 'error', mensaje: 'Escribe el comentario antes de enviarlo.' });
      campo.current?.focus();
      return;
    }
    enviando.current = true;
    setEstado({ tipo: 'enviando', mensaje: 'Guardando el comentario…' });
    try {
      const { enviado, aviso } = await comentar(trabajo, texto, rol, { permitido: puedeComentar, lectura: actividad?.lectura, imagen });
      setTexto((borrador) => borrador === texto ? '' : borrador);
      setImagen(undefined);
      setEstadoImagen('');
      setEstado({
        tipo: aviso ? 'aviso' : 'ok',
        mensaje: aviso ?? (enviado
          ? 'Comentario enviado.'
          : navigator.onLine
            ? 'Comentario guardado en este dispositivo. Se enviará en cuanto el servidor responda.'
            : 'Sin red: comentario guardado en este dispositivo. Se enviará al volver la conexión.'),
      });
      refrescar();
    } catch (error) {
      setEstado({ tipo: 'error', mensaje: error instanceof Error ? error.message : 'No se pudo guardar el comentario.' });
    } finally {
      enviando.current = false;
    }
  };

  return (
    <section className="tb-ficha-seccion tb-ficha-actividad" aria-labelledby="tb-actividad">
      <h2 id="tb-actividad" tabIndex={-1}>Actividad</h2>
      <p className="tb-suave fm-estado" role="status">
        {items === null ? 'Cargando la actividad…'
          : actividad?.lectura.estado === 'error' ? actividad.lectura.mensaje
            : actividad?.lectura.estado === 'lista' && actividad.lectura.origen === 'dispositivo'
              ? `Sin conexión: actividad guardada en este dispositivo${actividad.lectura.guardadaEn ? ` a las ${hora(actividad.lectura.guardadaEn)}` : ''}.`
              : ''}
      </p>
      {actividad?.lectura.estado === 'error' ? (
        <button type="button" className="tb-boton" onClick={refrescar}>Reintentar</button>
      ) : null}
      {actividad?.lectura.estado === 'lista' && !items?.length ? <p className="tb-suave">Aún no hay eventos registrados para este trabajo.</p> : null}
      {items?.length ? (
        <ol className="tb-actividad">
          {items.map((item) => (
            <li key={item.id} className="tb-actividad-item" data-tipo={item.tipo} data-pendiente={item.pendiente || undefined}>
              <Avatar rol={item.actor.rol} />
              <div className="tb-actividad-cuerpo">
                <p className="tb-actividad-linea">
                  <strong>{item.actor.rol === 'sistema' ? 'Sistema' : NOMBRE_ROL[item.actor.rol]}</strong>
                  {item.actor.empresa ? <span className="tb-suave"> · {item.actor.empresa}</span> : null}
                  <span aria-hidden="true"> · </span>
                  <span className="visualmente-oculto">: </span>
                  {item.resumen}
                  <span className="tb-actividad-momento">
                    <time dateTime={item.momento} title={`${dia(item.momento)} ${hora(item.momento)}`}>{haceCuanto(item.momento)}</time>
                  </span>
                </p>
                {/* El texto de un evento (un hallazgo, una corrección) se cita: es lo que escribió quien lo registró y su
                    detalle vive en su sección de la ficha. El comentario es la voz de la persona y va sin comillas. */}
                {item.texto ? (
                  item.tipo === 'comentario-agregado'
                    ? <p className="tb-comentario">{item.texto}</p>
                    : <p className="tb-actividad-texto">«{item.texto}»</p>
                ) : null}
                {item.tipo === 'comentario-agregado' && alcance ? item.adjuntos?.map((adjunto) => (
                  <ImagenAdjunta key={`${alcance.vigencia}:${adjunto.id}`} adjunto={adjunto} alcance={alcance}
                    intervencionId={trabajo.id} pendiente={Boolean(item.pendiente)}
                    descripcion={`Imagen adjunta por ${item.actor.nombre}, ${hora(item.momento)}`} />
                )) : null}
                {item.pendiente ? <p className="tb-pendiente">En cola en este dispositivo, sin enviar</p> : null}
                {item.tipo === 'comentario-agregado' ? <AtajoEvidencia texto={item.texto} rol={rol} /> : null}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {/* Sin soporte confirmado el formulario no se monta (no basta `hidden`: el CSS le da display:grid). */}
      {!puedeComentar ? (
        <p className="tb-nota">
          Los comentarios se activan cuando el servidor publique el tablero. Hasta entonces el registro los rechazaría
          y frenaría la cola de este trabajo en el dispositivo.
        </p>
      ) : (
      <form className="tb-comentar" onSubmit={enviar} noValidate>
        <label htmlFor="tb-comentario" className="tb-menu-rotulo">Comentario como {NOMBRE_ROL[rol].toLowerCase()}</label>
        <textarea
          id="tb-comentario"
          ref={campo}
          className="tb-campo"
          rows={3}
          maxLength={2000}
          value={texto}
          onChange={(evento) => setTexto(evento.target.value)}
          onKeyDown={(evento) => {
            if (evento.key === 'Enter' && (evento.ctrlKey || evento.metaKey)) {
              evento.preventDefault();
              evento.currentTarget.form?.requestSubmit();
            }
          }}
          aria-describedby="tb-comentario-estado"
          aria-invalid={estado.tipo === 'error' || undefined}
          placeholder="Ej. falta la foto del pozo. Vuelve la cuadrilla 2."
        />
        {puedeAdjuntarImagen(rol) ? (
          <div className="tb-comentario-adjunto">
            <input ref={archivo} type="file" hidden accept="image/jpeg,image/png,image/webp"
              onChange={(evento) => {
                const seleccion = evento.currentTarget.files?.[0];
                evento.currentTarget.value = '';
                void elegirImagen(seleccion);
              }} />
            <div className="tb-comentario-herramientas">
              <button ref={adjuntar} type="button" className="tb-boton" aria-disabled={preparando || estado.tipo === 'enviando'}
                aria-describedby="tb-imagen-estado"
                onClick={() => { if (!preparando && !enviando.current) archivo.current?.click(); }}>
                Adjuntar imagen
              </button>
              {imagen ? (
                <>
                  <VistaPrevia key={imagen.sha256} imagen={imagen} />
                  <button type="button" className="tb-boton" aria-disabled={preparando || estado.tipo === 'enviando'}
                    onClick={() => { if (!preparando && !enviando.current) quitarImagen(); }}>
                    Quitar imagen
                  </button>
                </>
              ) : null}
            </div>
            <p id="tb-imagen-estado" className="tb-comentar-estado" role="status">{estadoImagen}</p>
          </div>
        ) : null}
        <div className="tb-comentar-pie">
          <p id="tb-comentario-estado" className="tb-comentar-estado" data-tipo={estado.tipo} role="status" aria-live="polite">{estado.mensaje}</p>
          <button type="submit" className="tb-boton" aria-disabled={preparando || estado.tipo === 'enviando'}><Icono.enviar />Comentar</button>
        </div>
      </form>
      )}
    </section>
  );
}
