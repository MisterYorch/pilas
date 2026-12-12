import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { cifrarSobre } from '../../../../../packages/dominio/src/relevo/crypto.js';
import { ErrorContextoInseguro, TIPOS_RELEVO, sellarSobre, textoUnico, trocear } from '../../../../../packages/dominio/src/relevo/sobre.js';
import { useRolSimulado } from '../../carcasa/rol-simulado';
import type { AlcanceLocal, CapturaPendiente } from '../../datos/contrato-v2';
import { obtenerAlcance } from '../../datos/outbox';
import { claveDeAlcance, leerProyeccionLocal } from '../../sincronizacion/transporte';
import {
  Boton, IconoCirculoVisto, IconoInfo, IconoReloj, Pastilla, Segmentado, Tarjeta, type TonoPastilla,
} from '../../ui';
import { leerColaDeRelevo, marcarRelevadas, type EstadoRelevado, type Relevada } from './cola';
import { leerPreparacion, prepararDispositivo, type ReceptorInscrito } from '../../datos/dispositivo-relevo';
import { CodigoQR } from './qr';
import { contar, detalleDe, rotuloDeTrabajo } from './resumen';
import { armarCabecera, elegirParaRelevo } from './seleccion';

const VELOCIDADES = { normal: 5, lenta: 2 } as const;
type Velocidad = keyof typeof VELOCIDADES;

type Estado =
  | { fase: 'cargando' }
  | { fase: 'sin-sesion' }
  | { fase: 'sin-cola' }
  | { fase: 'lista'; alcance: AlcanceLocal; capturas: CapturaPendiente[]; confirmadas: ReadonlySet<string>; receptores: ReceptorInscrito[]; relevadas: Relevada[]; trabajos: Map<string, string> };

interface Emision { alcance: string; destino: string; cuadros: string[]; texto: string; ids: string[]; haySiguiente: boolean }
const NINGUNO: ReadonlySet<string> = new Set();
const idReceptor = ({ actorId, dispositivoId }: ReceptorInscrito) => `${actorId}:${dispositivoId}`;
const rotuloReceptor = ({ actorId, dispositivoId }: ReceptorInscrito) => `${actorId} · ${dispositivoId.slice(0, 8)}`;

// Estado con forma y palabra, nunca solo color (DESIGN, «La regla de la forma primero»).
const ESTADOS: Record<EstadoRelevado, { tono: TonoPastilla; texto: string; icono: ReactNode }> = {
  'esperando-acuse': { tono: 'pendiente', texto: 'Relevado por QR · esperando acuse', icono: <IconoReloj tamano={14} /> },
  confirmado: { tono: 'aprobado', texto: 'Confirmado por el servidor', icono: <IconoCirculoVisto tamano={14} /> },
  'fuera-de-cola': { tono: 'neutro', texto: 'Resuelto en la cola', icono: <IconoInfo tamano={14} /> },
};

const registros = (n: number) => contar(n, 'registro', 'registros');
const trabajoCorto = (id: string) => `Trabajo ${id.slice(0, 8)}`;

async function nombresDeTrabajos(alcance: AlcanceLocal, ids: Iterable<string>) {
  const nombres = new Map<string, string>();
  for (const id of new Set(ids)) {
    const local = await leerProyeccionLocal(alcance, id).catch(() => undefined);
    nombres.set(id, rotuloDeTrabajo(local?.estado) ?? trabajoCorto(id));
  }
  return nombres;
}

function motivoDeEspera(captura: CapturaPendiente) {
  if (captura.fotos.length > 0) return 'Lleva foto: viaja por el Wi-Fi de la estación';
  if (!TIPOS_RELEVO.has(captura.propuesta.tipo)) return 'Este tipo de registro solo viaja por Wi-Fi';
  return 'Va después de una captura que espera el Wi-Fi';
}

export function Emisor() {
  const rol = useRolSimulado();
  const [estado, setEstado] = useState<Estado>({ fase: 'cargando' });
  const [emision, setEmision] = useState<Emision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preparando, setPreparando] = useState(false);
  const [destino, setDestino] = useState('');
  const [lotesPrevios, setLotesPrevios] = useState<{ alcance: string; ids: ReadonlySet<string> }>();
  const versionLectura = useRef(0);
  const alcanceActual = useRef<string>(undefined);
  const tituloCola = useRef<HTMLHeadingElement>(null);
  const enfocarCola = useRef(false);

  useEffect(() => {
    if (!emision && enfocarCola.current) {
      tituloCola.current?.focus();
      enfocarCola.current = false;
    }
  }, [emision]);

  const leer = useCallback(async (actualizar = false) => {
    const lectura = ++versionLectura.current;
    let alcance: AlcanceLocal;
    try {
      alcance = await obtenerAlcance(rol);
    } catch {
      if (lectura === versionLectura.current) {
        alcanceActual.current = undefined;
        setEmision(null);
        setEstado({ fase: 'sin-sesion' });
      }
      return;
    }
    try {
      if (lectura !== versionLectura.current) return;
      const clave = claveDeAlcance(alcance);
      alcanceActual.current = clave;
      setEmision((actual) => actual?.alcance === clave ? actual : null);
      const [{ capturas, confirmadas, relevadas }, inscripcion] = await Promise.all([
        leerColaDeRelevo(alcance), prepararDispositivo(alcance, actualizar),
      ]);
      const trabajos = await nombresDeTrabajos(alcance, [...capturas.map(({ propuesta }) => propuesta.intervencionId),
        ...relevadas.map(({ intervencionId }) => intervencionId)]);
      if (lectura === versionLectura.current) {
        setEstado({ fase: 'lista', alcance, capturas, confirmadas, receptores: inscripcion?.receptores ?? [], relevadas, trabajos });
      }
    } catch {
      if (lectura === versionLectura.current) setEstado({ fase: 'sin-cola' });
    }
  }, [rol]);

  useEffect(() => {
    void leer();
    const alCambiar = () => void leer();
    for (const evento of ['online', 'offline', 'focus'] as const) window.addEventListener(evento, alCambiar);
    return () => {
      versionLectura.current++;
      alcanceActual.current = undefined;
      for (const evento of ['online', 'offline', 'focus'] as const) window.removeEventListener(evento, alCambiar);
    };
  }, [leer]);

  // Mientras haya relevados sin acuse, se vuelve a mirar la cola: la sincronización normal los confirma sola.
  const esperando = estado.fase === 'lista' && estado.relevadas.some(({ estado: e }) => e === 'esperando-acuse');
  useEffect(() => {
    if (!esperando) return;
    const temporizador = window.setInterval(() => void leer(), 3000);
    return () => window.clearInterval(temporizador);
  }, [esperando, leer]);

  if (estado.fase === 'cargando') return <p className="relevo-estado" role="status">Leyendo la cola de este teléfono…</p>;
  if (estado.fase === 'sin-cola') {
    return (
      <p className="relevo-aviso" role="alert">
        No se pudo leer la cola guardada en este teléfono. Cierra otras pestañas de Pilas y vuelve a abrir esta pantalla.
      </p>
    );
  }
  if (estado.fase === 'sin-sesion') {
    return (
      <p className="relevo-aviso" role="alert">
        Este teléfono todavía no tiene sesión guardada. Abre Pilas una vez con red de la estación y vuelve a esta pantalla.
      </p>
    );
  }

  const { alcance, capturas, confirmadas, receptores, relevadas, trabajos } = estado;
  const clave = claveDeAlcance(alcance);
  const previos = lotesPrevios?.alcance === clave ? lotesPrevios.ids : NINGUNO;
  const receptor = receptores.find((opcion) => idReceptor(opcion) === destino) ?? (receptores.length === 1 ? receptores[0] : undefined);
  const seleccion = receptor ? elegirParaRelevo(alcance, receptor, capturas, confirmadas, previos) : undefined;
  const emisionActual = emision?.alcance === clave ? emision : null;

  async function mostrar() {
    if (!seleccion?.incluidas.length || !receptor || preparando) return;
    setPreparando(true);
    setError(null);
    try {
      const preparado = await leerPreparacion(alcance);
      if (!preparado) {
        if (alcanceActual.current === clave) {
          setError(navigator.onLine ? 'Actualiza las laptops para preparar este teléfono.'
            : 'Este teléfono necesita la red de la estación para prepararse. Pasa tus registros al salir.');
        }
        return;
      }
      const sobre = await sellarSobre(armarCabecera(alcance, receptor, seleccion.incluidas), preparado.claves.firma.privateKey);
      const cifrado = await cifrarSobre(sobre, receptor.cifradoPublico);
      const cuadros = trocear(cifrado);
      if (alcanceActual.current !== clave) return;
      await marcarRelevadas(alcance, seleccion.incluidas, sobre.hashes.sobre);
      if (alcanceActual.current !== clave) return;
      setEmision({ alcance: clave, destino: rotuloReceptor(receptor), cuadros, texto: textoUnico(cifrado),
        ids: seleccion.incluidas.map(({ propuesta }) => propuesta.id), haySiguiente: seleccion.siguiente.length > 0 });
      await leer();
    } catch (fallo) {
      if (alcanceActual.current === clave) {
        setError(fallo instanceof ErrorContextoInseguro ? fallo.message : 'No se pudo preparar el sobre. Vuelve a intentar.');
      }
    } finally {
      setPreparando(false);
    }
  }

  function volverALaCola(siguiente = false) {
    if (siguiente && emisionActual) setLotesPrevios({ alcance: clave, ids: new Set([...previos, ...emisionActual.ids]) });
    enfocarCola.current = true;
    setEmision(null);
  }

  const nombre = (id: string) => trabajos.get(id) ?? trabajoCorto(id);
  return (
    <>
      {error && <p className="relevo-aviso" role="alert">{error}</p>}
      {emisionActual ? (
        <Bucle emision={emisionActual} volver={volverALaCola} />
      ) : (
        <Tarjeta className="relevo-bloque" aria-labelledby="relevo-listos">
          <h2 id="relevo-listos" ref={tituloCola} tabIndex={-1}>{seleccion?.incluidas.length
            ? `${registros(seleccion.incluidas.length)} listos para pasar`
            : !receptor && capturas.length > 0 ? 'Elige la laptop de destino' : 'Nada pendiente para pasar por QR'}</h2>
          {receptores.length > 0 ? (
            <label className="relevo-campo">
              <span>Laptop de destino</span>
              <select disabled={preparando} value={receptor ? idReceptor(receptor) : ''} onChange={(evento) => {
                setDestino(evento.target.value);
                setLotesPrevios(undefined);
              }}>
                <option value="" disabled>Elige una laptop</option>
                {receptores.map((opcion) => (
                  <option key={idReceptor(opcion)} value={idReceptor(opcion)}>
                    {rotuloReceptor(opcion)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="relevo-suave">Con red de la estación, abre «Recibir registros por QR» en la laptop del supervisor y espera su ID. Luego abre esta pantalla en el teléfono y pulsa «Actualizar laptops».</p>
          )}
          <Boton tamano="lg" className="relevo-boton-campo" aria-disabled={preparando || !navigator.onLine}
            aria-describedby={navigator.onLine ? undefined : 'relevo-actualizar-sin-red'} onClick={() => void leer(true)}>
            Actualizar laptops
          </Boton>
          {!navigator.onLine && <p id="relevo-actualizar-sin-red" className="relevo-motivo">Sin red. Puedes usar las laptops guardadas.</p>}
          {Boolean(previos.size) && <Boton tamano="lg" className="relevo-boton-campo" onClick={() => setLotesPrevios(undefined)}>Volver al primer lote</Boton>}
          {seleccion && seleccion.incluidas.length > 0 ? (
            <>
              <ul className="relevo-lista" aria-label="Registros del sobre">
                {seleccion.incluidas.map(({ propuesta }) => {
                  const { accion, detalle } = detalleDe(propuesta);
                  return (
                    <li key={propuesta.id}>
                      <span className="relevo-lista-trabajo">{nombre(propuesta.intervencionId)}</span>
                      <span>{accion}{detalle ? `: ${detalle}` : ''}</span>
                    </li>
                  );
                })}
              </ul>
              {seleccion.siguiente.length > 0 && <p className="relevo-suave">{`${registros(seleccion.siguiente.length)} para los siguientes lotes.`}</p>}
              <div className="relevo-acciones">
                <Boton variante="principal" tamano="lg" className="relevo-boton-campo" cargando={preparando} onClick={() => void mostrar()}>
                  Mostrar los QR
                </Boton>
              </div>
            </>
          ) : (
            <p className="relevo-suave">Las capturas de este teléfono ya están confirmadas o esperan el Wi-Fi de la estación.</p>
          )}
        </Tarjeta>
      )}

      {seleccion && seleccion.esperanWifi.length > 0 && (
        <Tarjeta className="relevo-bloque" aria-labelledby="relevo-wifi">
          <h2 id="relevo-wifi">{`${registros(seleccion.esperanWifi.length)} esperan el Wi-Fi`}</h2>
          <ul className="relevo-lista" aria-label="Registros que esperan el Wi-Fi">
            {seleccion.esperanWifi.map((captura) => (
              <li key={captura.propuesta.id}>
                <span className="relevo-lista-trabajo">{nombre(captura.propuesta.intervencionId)}</span>
                <span>{detalleDe(captura.propuesta).accion}</span>
                <span className="relevo-suave">{motivoDeEspera(captura)}</span>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}

      {relevadas.length > 0 && (
        <Tarjeta className="relevo-bloque" aria-labelledby="relevo-relevados">
          <h2 id="relevo-relevados">Relevados por QR</h2>
          <p className="relevo-suave">
            Siguen en la cola de este teléfono. Al volver la red se envían igual y el servidor los reconoce: no se duplican.
          </p>
          <ul className="relevo-lista" aria-label="Registros relevados por QR" aria-live="polite">
            {relevadas.map((relevada) => (
              <li key={relevada.id}>
                <span className="relevo-lista-trabajo">{nombre(relevada.intervencionId)}</span>
                <span>{detalleDe(relevada).accion}</span>
                <Pastilla tono={ESTADOS[relevada.estado].tono} tamano="sm" icono={ESTADOS[relevada.estado].icono}>
                  {ESTADOS[relevada.estado].texto}
                </Pastilla>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}
    </>
  );
}

function Bucle({ emision, volver }: { emision: Emision; volver: (siguiente?: boolean) => void }) {
  const { destino, cuadros, texto, ids, haySiguiente } = emision;
  const cantidad = ids.length;
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => titulo.current?.focus(), []);
  const total = cuadros.length;
  const [reducido] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const [pausado, setPausado] = useState(reducido && total > 1);
  const [velocidad, setVelocidad] = useState<Velocidad>(reducido ? 'lenta' : 'normal');
  const [paso, setPaso] = useState(0);
  const [copia, setCopia] = useState<'nada' | 'copiado' | 'manual'>('nada');
  const textoManual = useRef<HTMLTextAreaElement>(null);
  const indice = paso % total;

  useEffect(() => {
    if (pausado || total < 2) return;
    const temporizador = window.setInterval(() => setPaso((anterior) => anterior + 1), 1000 / VELOCIDADES[velocidad]);
    return () => window.clearInterval(temporizador);
  }, [pausado, velocidad, total]);

  useEffect(() => {
    if (copia === 'manual') textoManual.current?.select();
  }, [copia]);

  const mover = (delta: number) => {
    setPausado(true);
    setPaso((anterior) => ((anterior % total) + delta + total) % total);
  };

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopia('copiado');
    } catch {
      setCopia('manual');
    }
  }

  const anuncio = total === 1 ? 'El sobre cabe en un solo QR: acércalo a la cámara de la laptop.'
    : pausado ? `En pausa en el cuadro ${indice + 1} de ${total}.`
      : `Mostrando ${total} cuadros en bucle, ${VELOCIDADES[velocidad]} por segundo. Acerca la pantalla a la cámara de la laptop.`;

  return (
    <Tarjeta className="relevo-bloque relevo-emision" aria-labelledby="relevo-emision">
      <h2 id="relevo-emision" ref={titulo} tabIndex={-1}>{`Sobre de ${registros(cantidad)} · ${total === 1 ? '1 cuadro' : `${total} cuadros`}`}</h2>
      <p className="relevo-suave">{`Laptop de destino: ${destino}`}</p>
      <p className="visualmente-oculto" role="status">{anuncio}</p>
      <figure className="relevo-cuadro" data-cuadro={indice + 1} data-total={total}>
        <CodigoQR texto={cuadros[indice]!} etiqueta={`Código QR, cuadro ${indice + 1} de ${total} del sobre`} />
        <figcaption>
          <span className="relevo-contador">{`Cuadro ${indice + 1} de ${total}`}</span>
          {total > 1 && (
            <span className="relevo-vuelta" aria-hidden="true">
              <span className="relevo-vuelta-relleno" style={{ inlineSize: `${((indice + 1) / total) * 100}%` }} />
            </span>
          )}
        </figcaption>
      </figure>
      {total > 1 && (
        <>
          <div className="relevo-acciones">
            <Boton variante="principal" tamano="lg" className="relevo-boton-campo" onClick={() => setPausado(!pausado)}>
              {pausado ? 'Reanudar el bucle' : 'Pausar el bucle'}
            </Boton>
            <Boton tamano="lg" className="relevo-boton-campo" onClick={() => mover(-1)}>Cuadro anterior</Boton>
            <Boton tamano="lg" className="relevo-boton-campo" onClick={() => mover(1)}>Cuadro siguiente</Boton>
          </div>
          <Segmentado
            className="relevo-velocidad"
            etiqueta="Velocidad del bucle"
            etiquetaVisible
            opciones={[
              { valor: 'normal', texto: '5 por segundo' },
              { valor: 'lenta', texto: '2 por segundo' },
            ]}
            valor={velocidad}
            alCambiar={setVelocidad}
          />
        </>
      )}
      <div className="relevo-acciones">
        <Boton tamano="lg" className="relevo-boton-campo" onClick={() => volver()}>Volver a la cola</Boton>
        {haySiguiente && <Boton tamano="lg" className="relevo-boton-campo" onClick={() => volver(true)}>Ir al siguiente lote</Boton>}
      </div>
      {haySiguiente && <p className="relevo-suave">Confirma este sobre en la laptop antes de pasar al siguiente lote.</p>}
      <div className="relevo-sin-camara">
        <h3>Sin cámara en la laptop</h3>
        <p className="relevo-suave">Copia el sobre como texto, pásalo por cable, AirDrop o Quick Share y pégalo en «Pegar texto» de la laptop.</p>
        <Boton tamano="lg" className="relevo-boton-campo" onClick={() => void copiar()}>Copiar como texto</Boton>
        {copia === 'copiado' && <p role="status" className="relevo-suave">Texto del sobre copiado.</p>}
        {copia === 'manual' && (
          <label className="relevo-campo">
            <span>El navegador no permitió copiar. Selecciona el texto y cópialo.</span>
            <textarea ref={textoManual} readOnly value={texto} rows={4} />
          </label>
        )}
      </div>
    </Tarjeta>
  );
}
