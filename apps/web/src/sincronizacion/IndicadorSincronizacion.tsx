import { useEffect, useRef, useState } from 'react';
import {
  leerEstadoCola, obtenerAlcance, reintentarSincronizacion, sincronizar, type AlcanceLocal, type EstadoCola,
} from '../datos/outbox.js';
import { Boton } from '../ui/Boton';
import { Popover } from '../ui/Popover';
import { horaCorta, leerDesgloseCola, nombreTipo, type PendienteDesglose } from './desglose';
import { describirEstado, siguienteVisual, textoCapturasEnRevision, VISUAL_INICIAL, type EntradaVisual, type Visual } from './estado-visual';
import { Almacenamiento } from './Almacenamiento';
import { COLA_REVISADA } from './sync-nativo';
import './indicador.css';

interface Lectura {
  actorId: string;
  cola?: EstadoCola;
  error?: string;
}

// La animación de barras dura al menos esto aunque el envío sea instantáneo: si no, solo parpadea.
const SINCRONIZANDO_MIN_MS = 1200;

export function IndicadorSincronizacion({ actorId, enMas }: { actorId: string; enMas?: boolean }) {
  return enMas ? <Almacenamiento /> : <EstadoSincronizacion actorId={actorId} />;
}

function EstadoSincronizacion({ actorId }: { actorId: string }) {
  const [enLinea, setEnLinea] = useState(() => navigator.onLine);
  const [lectura, setLectura] = useState<Lectura>({ actorId });
  const [enviando, setEnviando] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [conReintento, setConReintento] = useState(false);
  const [desglose, setDesglose] = useState<PendienteDesglose[]>();
  const reintentar = useRef<() => void>(undefined);
  const refrescar = useRef<() => void>(undefined);
  const alcanceActual = useRef<AlcanceLocal>(undefined);

  useEffect(() => {
    let activa = true;
    let revisando = false;
    let manualPendiente = false;
    let comprobandoRed = false;
    let alcance: AlcanceLocal | undefined;
    let proximaSesion = 0;
    let desde = 0;
    let apagar = 0;

    function marcarEnvio(encendido: boolean) {
      window.clearTimeout(apagar);
      if (encendido) {
        desde = Date.now();
        setEnviando(true);
        return;
      }
      const resta = SINCRONIZANDO_MIN_MS - (Date.now() - desde);
      if (resta <= 0) setEnviando(false);
      else apagar = window.setTimeout(() => { if (activa) setEnviando(false); }, resta);
    }

    async function revisar(manual = false) {
      if (!activa) return;
      if (revisando) {
        manualPendiente ||= manual;
        return;
      }
      revisando = true;
      const confirmaReconexion = manual && comprobandoRed;
      try {
        if (!alcance && (manual || Date.now() >= proximaSesion)) {
          proximaSesion = Date.now() + 10_000;
          alcance = await obtenerAlcance(actorId);
          alcanceActual.current = alcance;
        }
        if (!activa || !alcance) return;
        let cola = await leerEstadoCola(alcance);
        if (activa && !comprobandoRed) setLectura({ actorId, cola });
        if (activa && navigator.onLine) {
          const hayAlgo = cola.pendientes > 0;
          if (hayAlgo) marcarEnvio(true);
          try {
            await (manual ? reintentarSincronizacion(alcance) : sincronizar(alcance));
          } finally {
            if (hayAlgo) marcarEnvio(false);
          }
          cola = await leerEstadoCola(alcance);
          if (confirmaReconexion) comprobandoRed = false;
          if (activa && !comprobandoRed) setLectura({ actorId, cola });
        }
        if (cola.estadoServidor === 'contexto-cambio') {
          alcance = undefined;
          alcanceActual.current = undefined;
        }
      } catch {
        if (confirmaReconexion) comprobandoRed = false;
        if (activa) setLectura((actual) => ({
          actorId, cola: actual.actorId === actorId ? actual.cola : undefined,
          error: alcance ? 'No se pudo leer la cola local.' : 'No se pudo abrir la sesión.',
        }));
      } finally {
        revisando = false;
        if (manualPendiente && activa) {
          manualPendiente = false;
          void revisar(true);
        }
      }
    }

    function cambioRed() {
      const conectada = navigator.onLine;
      comprobandoRed = conectada;
      if (conectada) {
        setLectura((actual) => actual.cola?.estadoServidor === 'sin-contacto'
          ? { ...actual, cola: { ...actual.cola, estadoServidor: 'pendiente' } } : actual);
      }
      setEnLinea(conectada);
      void revisar(conectada);
    }

    function colaRevisada(evento: MessageEvent) {
      if (evento.data === COLA_REVISADA) void revisar();
    }

    function alVolver() {
      if (!document.hidden) void revisar();
    }

    reintentar.current = () => { void revisar(true); };
    refrescar.current = () => { void revisar(); };
    const intervalo = window.setInterval(() => {
      if (!document.hidden) void revisar();
    }, 3_000);
    navigator.serviceWorker?.addEventListener('message', colaRevisada);
    window.addEventListener('online', cambioRed);
    window.addEventListener('offline', cambioRed);
    window.addEventListener('focus', alVolver);
    document.addEventListener('visibilitychange', alVolver);
    void revisar();
    return () => {
      activa = false;
      window.clearInterval(intervalo);
      window.clearTimeout(apagar);
      navigator.serviceWorker?.removeEventListener('message', colaRevisada);
      window.removeEventListener('online', cambioRed);
      window.removeEventListener('offline', cambioRed);
      window.removeEventListener('focus', alVolver);
      document.removeEventListener('visibilitychange', alVolver);
      reintentar.current = undefined;
      refrescar.current = undefined;
      alcanceActual.current = undefined;
      setEnviando(false);
    };
  }, [actorId]);

  const vigente = lectura.actorId === actorId ? lectura : undefined;
  const cola = vigente?.cola;
  const entrada: EntradaVisual = { enLinea, cola, sincronizando: enviando, error: vigente?.error };
  const [visual, setVisual] = useState<Visual>(VISUAL_INICIAL);
  const siguiente = siguienteVisual(visual, entrada);
  if (siguiente !== visual) setVisual(siguiente);
  const { estado, dibujos } = siguiente;
  const { corto, completo = corto, detalle: detalleEstado, insignia } = describirEstado(estado, entrada);
  const hayQueReintentar = (cola?.pendientes ?? 0) > 0 || estado === 'error' || estado === 'con-avisos';

  // Si la API se recupera con el popover abierto, el botón sigue montado para conservar el foco.
  useEffect(() => {
    if (!abierto) setConReintento(false);
    else if (hayQueReintentar) setConReintento(true);
  }, [abierto, hayQueReintentar]);

  // Al abrir se revisa ya (lee la cola y, con red, envía como el sondeo de 3 s) para que resumen y desglose cuadren.
  useEffect(() => {
    if (abierto) refrescar.current?.();
  }, [abierto]);

  // El desglose se lee al abrir y en cada cambio de la cola mientras está abierto.
  const firmaCola = cola ? `${cola.pendientes}:${cola.enRevision}:${cola.estadoServidor}` : '';
  useEffect(() => {
    if (!abierto) return;
    const alcance = alcanceActual.current;
    if (!alcance) {
      setDesglose([]);
      return;
    }
    let vigenteLectura = true;
    leerDesgloseCola(alcance).then((filas) => { if (vigenteLectura) setDesglose(filas); }, () => { if (vigenteLectura) setDesglose([]); });
    return () => { vigenteLectura = false; };
  }, [abierto, firmaCola]);

  const red = enLinea ? 'Con red' : 'Sin red';
  const cantidad = cola ? `${cola.pendientes} en cola` : 'Cola sin consultar';
  const aviso = vigente?.error ?? (cola?.estadoServidor === 'contexto-cambio'
    ? 'La sesión cambió. Revisa las capturas anteriores.'
    : detalleEstado);
  const textoRevision = cola?.enRevision ? textoCapturasEnRevision(cola.enRevision) : undefined;
  const anteriores = cola?.deContextoAnterior
    ? `${cola.deContextoAnterior} guardadas en el contexto anterior.`
    : undefined;
  const detalle = [aviso, textoRevision && textoRevision !== completo ? `${textoRevision}.` : undefined, anteriores]
    .filter(Boolean).join(' ');

  return (
    <div className="estado-sincronizacion" data-red={enLinea ? 'disponible' : 'sin-red'} data-estado={estado}>
      {/* Región viva sin role=status: la cabecera está en todas las pantallas y no debe competir con el estado
          propio de cada una; los lectores la anuncian igual por aria-live. */}
      <span className="visualmente-oculto estado-sincronizacion__lectura" aria-live="polite" aria-atomic="true">
        <span className="estado-sincronizacion__resumen">{estado !== 'sin-senal' && `${completo}. `}{red} · {cantidad}</span>
        {detalle ? <span className="estado-sincronizacion__detalle">. {detalle}</span> : null}
      </span>
      <Popover
        titulo="Sincronización"
        abierto={abierto}
        alCambiar={setAbierto}
        descripcion={`${red} · ${cantidad}`}
        disparador={(
          <button
            type="button"
            className="ui-boton-icono estado-sincronizacion__boton"
            data-variante="secundario"
            data-estado={estado}
            aria-label={`Sincronización: ${completo}`}
            title={corto}
          >
            <IconoSenal estado={estado} dibujos={dibujos} />
            {insignia ? <span className="ui-insignia" aria-hidden="true">{insignia}</span> : null}
          </button>
        )}
      >
        <p className="estado-sincronizacion__titular" data-estado={estado}>
          <IconoSenal estado={estado} dibujos={dibujos} />
          <span>{estado === 'sin-senal' ? red : completo}</span>
        </p>
        {detalle ? <p className="estado-sincronizacion__aviso">{detalle}</p> : null}
        {desglose && desglose.length > 0 ? (
          <ol className="estado-sincronizacion__cola" aria-label="Capturas en cola">
            {desglose.map((fila) => (
              <li key={fila.id} data-estado={fila.estado}>
                <time className="dato" dateTime={fila.capturadoEn}>{horaCorta(fila.capturadoEn)}</time>
                <span className="estado-sincronizacion__tipo">{nombreTipo(fila.tipo)}</span>
                <span className="estado-sincronizacion__fila-estado">
                  {fila.estado === 'revision' ? 'Requiere revisión'
                    : !enLinea ? 'Sin red'
                      : fila.estado === 'reintento' && fila.reintentoEn ? `Reintento ${horaCorta(fila.reintentoEn)}`
                        : estado === 'sincronizando' ? 'Enviando' : 'En espera'}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="estado-sincronizacion__vacia">{cola ? 'Nada en cola en este dispositivo.' : 'Leyendo la cola de este dispositivo.'}</p>
        )}
        {hayQueReintentar || conReintento ? (
          <Boton
            variante="secundario"
            tamano="sm"
            className="estado-sincronizacion__reintento"
            aria-label="Reintentar ahora la sincronización"
            cargando={estado === 'sincronizando'}
            onClick={() => reintentar.current?.()}
          >
            Reintentar ahora
          </Boton>
        ) : null}
      </Popover>
    </div>
  );
}

// Muestra quieta de un estado para la galería /sistema: mismo icono, insignia y texto que el indicador real.
export function MuestraIndicador({ estado, pendientes }: { estado: Visual['estado']; pendientes: number }) {
  const cola: EstadoCola = {
    pendientes, enRevision: 0, deContextoAnterior: 0,
    estadoServidor: estado === 'error' ? 'sin-contacto' : estado === 'con-avisos' ? 'respuesta-no-valida' : 'disponible',
  };
  const { corto, insignia } = describirEstado(estado, {
    enLinea: estado !== 'sin-senal', cola: estado === 'consultando' ? undefined : cola, sincronizando: estado === 'sincronizando',
  });
  return (
    <span className="estado-sincronizacion__muestra">
      <span className="ui-boton-icono estado-sincronizacion__boton" data-variante="secundario" data-estado={estado} aria-hidden="true">
        <IconoSenal estado={estado} dibujos={0} />
        {insignia ? <span className="ui-insignia">{insignia}</span> : null}
      </span>
      <span>{corto}</span>
    </span>
  );
}

// Señal de tres barras tipo wifi. Sincronizando: se llenan 1 → 2 → 3 en bucle. Al día: el visto se dibuja
// (~400 ms) y queda quieto; la key con «dibujos» reinicia el trazo solo cuando toca.
function IconoSenal({ estado, dibujos }: { estado: Visual['estado']; dibujos: number }) {
  if (estado === 'al-dia') {
    return (
      <svg className="senal senal--visto" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
        <path key={dibujos} className="senal-visto" data-dibujar={dibujos > 0 ? '' : undefined} d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} />
      </svg>
    );
  }
  if (estado === 'error') {
    return (
      <svg className="senal senal--error" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
        <path d="M12 4.5 21 19.5H3L12 4.5Z" />
        <path d="M12 10v4M12 17h.01" />
      </svg>
    );
  }
  return (
    <svg className="senal" data-estado={estado} viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <circle className="senal-punto" cx="12" cy="18.5" r="1.4" />
      <path className="senal-barra senal-barra--1" d="M8.6 15.2a4.8 4.8 0 0 1 6.8 0" />
      <path className="senal-barra senal-barra--2" d="M5.7 12.2a8.9 8.9 0 0 1 12.6 0" />
      <path className="senal-barra senal-barra--3" d="M2.8 9.2a13 13 0 0 1 18.4 0" />
      {estado === 'sin-senal' ? <path className="senal-tachado" d="M4 4l16 16" /> : null}
    </svg>
  );
}
