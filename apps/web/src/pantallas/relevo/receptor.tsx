import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { descifrarSobre, firmar } from '../../../../../packages/dominio/src/relevo/crypto.js';
import {
  ErrorContextoInseguro, PREFIJO_CUADRO, crearReunion, leerTextoRelevo, verificarSobre,
  type ProgresoReunion, type RespuestaRelevo, type ResultadoRelevo, type SobreRelevo,
} from '../../../../../packages/dominio/src/relevo/sobre.js';
import type { EventoPropuestoV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import { useRolSimulado } from '../../carcasa/rol-simulado';
import type { AlcanceLocal } from '../../datos/contrato-v2';
import { leerProyeccionLocal, obtenerAlcance } from '../../datos/outbox';
import {
  Boton, IconoCirculoVisto, IconoInfo, IconoOctagono, Pastilla, Tarjeta, type TonoPastilla,
} from '../../ui';
import {
  MENSAJES_CAMARA, abrirCamara, cerrarCamara, decodificarImagen, falloDe, leerFotogramas,
} from './camara';
import { cabecerasRelevo, leerPreparacion, prepararDispositivo } from '../../datos/dispositivo-relevo';
import { contar, detalleDe, rotuloDeTrabajo } from './resumen';


type Fase =
  | { fase: 'inicio' }
  | { fase: 'camara' }
  | { fase: 'pegar' }
  | { fase: 'fallo'; mensaje: string }
  | { fase: 'vista-previa'; sobre: SobreRelevo; propuestas: EventoPropuestoV2[]; trabajos: Map<string, string> }
  | { fase: 'enviando'; sobre: SobreRelevo; propuestas: EventoPropuestoV2[]; trabajos: Map<string, string> }
  | { fase: 'hecho'; respuesta: RespuestaRelevo; trabajos: Map<string, string> };

// Estado con forma y palabra, nunca solo color (DESIGN, «La regla de la forma primero»).
const ESTADOS: Record<ResultadoRelevo['estado'], { tono: TonoPastilla; texto: string; icono: ReactNode }> = {
  aplicado: { tono: 'aprobado', texto: 'Registrado', icono: <IconoCirculoVisto tamano={14} /> },
  duplicado: { tono: 'neutro', texto: 'Ya estaba registrado', icono: <IconoInfo tamano={14} /> },
  rechazado: { tono: 'bloqueado', texto: 'Rechazado', icono: <IconoOctagono tamano={14} /> },
};

const CLAVE_PRUEBA = 'pilas:relevo-prueba';
const SIN_PROGRESO: ProgresoReunion = { recibidos: 0, total: 0, faltan: [], completo: false };

async function nombresDeTrabajos(alcance: AlcanceLocal, ids: string[]) {
  const nombres = new Map<string, string>();
  await Promise.all([...new Set(ids)].map(async (id) => {
    try {
      const local = await leerProyeccionLocal(alcance, id);
      let rotulo = rotuloDeTrabajo(local?.estado);
      if (!rotulo && navigator.onLine) {
        const respuesta = await fetch(`/api/v2/intervenciones/${encodeURIComponent(id)}`, {
          headers: cabecerasRelevo(alcance), cache: 'no-store', signal: AbortSignal.timeout(5000),
        });
        if (respuesta.ok) rotulo = rotuloDeTrabajo(await respuesta.json());
      }
      if (rotulo) nombres.set(id, rotulo);
    } catch {
      // Sin nombre se muestra el identificador corto: el servidor decide igual al confirmar.
    }
  }));
  return nombres;
}

const MENSAJES_ENVIO: Record<string, string> = {
  CONTEXTO_CAMBIO: 'El teléfono tiene permisos de otra revisión. Que abra Pilas con red una vez y vuelva a generar el sobre.',

  ACCION_NO_PERMITIDA: 'El relevo lo confirma la laptop del supervisor. Cambia el rol simulado a Supervisor.',
};

export function Receptor() {
  const rol = useRolSimulado();
  const [fase, setFase] = useState<Fase>({ fase: 'inicio' });
  const [progreso, setProgreso] = useState<ProgresoReunion>(SIN_PROGRESO);
  const [anuncio, setAnuncio] = useState('');
  const [textoPegado, setTextoPegado] = useState('');
  const [dispositivo, setDispositivo] = useState<string>();
  const [errorEnvio, setErrorEnvio] = useState('');
  const esSupervisor = rol === 'supervisor';

  useEffect(() => {
    if (!esSupervisor) return;
    let activo = true;
    function preparar() {
      void obtenerAlcance(rol).then(async (alcance) => {
        if (await prepararDispositivo(alcance) && activo) setDispositivo(alcance.dispositivoId);
      }).catch(() => undefined);
    }
    preparar();
    window.addEventListener('online', preparar);
    return () => {
      activo = false;
      window.removeEventListener('online', preparar);
    };
  }, [esSupervisor, rol]);
  const reunion = useRef(crearReunion());
  const video = useRef<HTMLVideoElement>(null);
  const flujo = useRef<MediaStream | undefined>(undefined);
  const detener = useRef<(() => void) | undefined>(undefined);
  const titulo = useRef<HTMLHeadingElement>(null);

  const apagarCamara = useCallback(() => {
    detener.current?.();
    detener.current = undefined;
    cerrarCamara(flujo.current, video.current);
    flujo.current = undefined;
  }, []);

  useEffect(() => apagarCamara, [apagarCamara]);

  // El foco sigue al paso nuevo (no al abrir la pantalla ni mientras se envía): el lector de pantalla oye dónde está.
  const primerPaso = useRef(true);
  useEffect(() => {
    if (primerPaso.current) {
      primerPaso.current = false;
      return;
    }
    if (fase.fase !== 'enviando') titulo.current?.focus();
  }, [fase.fase]);

  const revisar = useCallback(async (valor: unknown) => {
    apagarCamara();
    let alcance: AlcanceLocal;
    try {
      alcance = await obtenerAlcance(rol);
    } catch {
      setFase({ fase: 'fallo', mensaje: 'La laptop no tiene sesión de Pilas. Ábrela con el servidor de la estación encendido.' });
      return;
    }
    try {
      const preparado = await leerPreparacion(alcance);
      if (!preparado) {
        setFase({ fase: 'fallo', mensaje: 'Conecta esta laptop al servidor de la estación para inscribirla antes de recibir.' });
        return;
      }
      const abierto = await descifrarSobre(valor, preparado.claves.cifrado.privateKey);
      const verificado = await verificarSobre(abierto, { servidorId: alcance.servidorId });
      if (!verificado.ok) {
        setFase({ fase: 'fallo', mensaje: verificado.mensaje });
        return;
      }
      if (verificado.sobre.receptor.actorId !== alcance.actorId || verificado.sobre.receptor.dispositivoId !== alcance.dispositivoId) {
        setFase({ fase: 'fallo', mensaje: 'El teléfono preparó el sobre para otra laptop.' });
        return;
      }
      const trabajos = await nombresDeTrabajos(alcance, verificado.propuestas.map(({ intervencionId }) => intervencionId));
      setFase({ fase: 'vista-previa', sobre: verificado.sobre, propuestas: verificado.propuestas, trabajos });
    } catch (error) {
      setFase({ fase: 'fallo', mensaje: error instanceof ErrorContextoInseguro
        ? error.message : 'No se pudo descifrar el sobre. Comprueba la laptop elegida en el teléfono y vuelve a leerlo.' });
    }
  }, [apagarCamara, rol]);

  // Cada cadena leída, de la cámara, del gancho de prueba o del texto pegado, pasa por la misma reunión.
  const recibirCadena = useCallback((cadena: string) => {
    const antes = reunion.current.progreso();
    const { tipo } = reunion.current.agregar(cadena);
    const ahora = reunion.current.progreso();
    if (tipo === 'nuevo' || tipo === 'nuevo-sobre') {
      setProgreso(ahora);
      if (antes.recibidos === 0 || tipo === 'nuevo-sobre') setAnuncio(`Leyendo un sobre de ${ahora.total} cuadros.`);
      if (ahora.completo) setAnuncio('Sobre completo. Comprobando los hashes.');
      else if (antes.recibidos < ahora.total / 2 && ahora.recibidos >= ahora.total / 2) setAnuncio('Va la mitad del sobre.');
      if (ahora.completo) void revisar(reunion.current.sobre());
    }
    return tipo;
  }, [revisar]);

  // Gancho de prueba: con la marca en localStorage, la E2E inyecta cadenas o imágenes de los QR del emisor.
  useEffect(() => {
    let marcado = false;
    try { marcado = localStorage.getItem(CLAVE_PRUEBA) === '1'; } catch { /* sin almacenamiento, sin gancho */ }
    if (!marcado) return;
    const gancho = {
      cadena: (texto: string) => recibirCadena(texto),
      imagen: async (origen: string) => {
        const texto = await decodificarImagen(origen);
        return texto === null ? null : { texto, tipo: recibirCadena(texto) };
      },
    };
    (window as unknown as { __pilasRelevo?: typeof gancho }).__pilasRelevo = gancho;
    return () => { delete (window as unknown as { __pilasRelevo?: typeof gancho }).__pilasRelevo; };
  }, [recibirCadena]);

  function empezar(siguiente: 'camara' | 'pegar') {
    reunion.current.reiniciar();
    setProgreso(SIN_PROGRESO);
    setAnuncio('');
    setErrorEnvio('');
    setFase({ fase: siguiente });
  }

  useEffect(() => {
    if (fase.fase !== 'camara' || !video.current) return;
    let cancelado = false;
    abrirCamara(video.current).then((abierto) => {
      if (cancelado) return cerrarCamara(abierto, null);
      flujo.current = abierto;
      setAnuncio('Cámara abierta. Apunta al QR del teléfono.');
      detener.current = leerFotogramas(video.current!, recibirCadena);
    }).catch((error: unknown) => {
      if (!cancelado) setFase({ fase: 'fallo', mensaje: MENSAJES_CAMARA[falloDe(error)] });
    });
    return () => {
      cancelado = true;
      apagarCamara();
    };
  }, [fase.fase, recibirCadena, apagarCamara]);

  async function confirmar() {
    if (fase.fase !== 'vista-previa' || !esSupervisor) return;
    setErrorEnvio('');
    const { sobre, propuestas, trabajos } = fase;
    setFase({ fase: 'enviando', sobre, propuestas, trabajos });
    try {
      const alcance = await obtenerAlcance(rol);
      const preparado = await leerPreparacion(alcance);
      if (!preparado) throw new Error('La laptop todavía no está inscrita.');
      const firmaReceptor = await firmar('confirmacion', sobre.hashes.sobre, preparado.claves.firma.privateKey);
      const respuesta = await fetch('/api/v2/relevo', {
        method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(15_000),
        headers: { ...cabecerasRelevo(alcance), 'Content-Type': 'application/json' },
        body: JSON.stringify({ sobre, dispositivoReceptor: alcance.dispositivoId, firmaReceptor }),
      });
      const cuerpo = await respuesta.json().catch(() => undefined);
      if (respuesta.status === 429 || respuesta.status >= 500) {
        setFase({ fase: 'vista-previa', sobre, propuestas, trabajos });
        const espera = Number(respuesta.headers.get('Retry-After'));
        setErrorEnvio(espera > 0 ? `Vuelve a confirmar en ${espera} s.` : 'El servidor está ocupado. Vuelve a confirmar en unos segundos.');
        return;
      }
      if (!respuesta.ok) {
        const codigo = cuerpo?.error?.codigo as string | undefined;
        if (codigo === 'RECEPTOR_NO_VERIFICADO') {
          void prepararDispositivo(alcance, true).then((inscripcion) => {
            setDispositivo(inscripcion ? alcance.dispositivoId : undefined);
          }).catch(() => undefined);
        }
        setFase({ fase: 'fallo', mensaje: (codigo && MENSAJES_ENVIO[codigo]) ?? cuerpo?.error?.mensaje ?? 'El servidor no aceptó el sobre.' });
        return;
      }
      setFase({ fase: 'hecho', respuesta: cuerpo as RespuestaRelevo, trabajos });
    } catch {
      setFase({ fase: 'vista-previa', sobre, propuestas, trabajos });
      setErrorEnvio('La laptop no alcanza el servidor de la estación. Vuelve a confirmar cuando recupere la conexión.');
    }
  }

  const nombre = (trabajos: Map<string, string>, id: string) => trabajos.get(id) ?? `Trabajo ${id.slice(0, 8)}`;
  return (
    <>
      <p className="visualmente-oculto" role="status">{anuncio}</p>
      {dispositivo && <p className="relevo-suave">{`ID de esta laptop: ${dispositivo.slice(0, 8)}`}</p>}
      {!esSupervisor && (
        <p className="relevo-aviso" role="note">
          Esta pantalla es para la laptop del supervisor de la estación. Selecciona Supervisor para recibir y confirmar el sobre.
        </p>
      )}

      {(fase.fase === 'inicio' || fase.fase === 'fallo') && (
        <Tarjeta className="relevo-bloque" aria-labelledby="relevo-inicio">
          <h2 id="relevo-inicio" ref={titulo} tabIndex={-1}>{fase.fase === 'fallo' ? 'No se pudo leer el sobre' : 'Leer el sobre del teléfono'}</h2>
          {fase.fase === 'fallo' && <p className="relevo-aviso" role="alert">{fase.mensaje}</p>}
          <p className="relevo-suave">El teléfono muestra los QR en bucle. Da igual el orden: la laptop junta los cuadros que falten en la siguiente vuelta.</p>
          <div className="relevo-acciones">
            <Boton variante="principal" tamano="lg" className="relevo-boton-campo" onClick={() => empezar('camara')}>Leer con la cámara</Boton>
            <Boton tamano="lg" className="relevo-boton-campo" onClick={() => empezar('pegar')}>Pegar texto</Boton>
          </div>
        </Tarjeta>
      )}

      {fase.fase === 'camara' && (
        <Tarjeta className="relevo-bloque" aria-labelledby="relevo-camara">
          <h2 id="relevo-camara" ref={titulo} tabIndex={-1}>Apunta la cámara al QR del teléfono</h2>
          <video ref={video} className="relevo-video" muted playsInline aria-label="Vista de la cámara" />
          <Progreso progreso={progreso} />
          <div className="relevo-acciones">
            <Boton tamano="lg" className="relevo-boton-campo" onClick={() => { apagarCamara(); setFase({ fase: 'inicio' }); }}>Detener la cámara</Boton>
          </div>
        </Tarjeta>
      )}

      {fase.fase === 'pegar' && (
        <Tarjeta className="relevo-bloque" aria-labelledby="relevo-pegar">
          <h2 id="relevo-pegar" ref={titulo} tabIndex={-1}>Pegar el sobre como texto</h2>
          <label className="relevo-campo">
            <span>{`Texto del sobre (empieza por ${PREFIJO_CUADRO})`}</span>
            <textarea value={textoPegado} onChange={(evento) => setTextoPegado(evento.target.value)} rows={5} spellCheck={false} />
          </label>
          <div className="relevo-acciones">
            <Boton variante="principal" tamano="lg" className="relevo-boton-campo" aria-disabled={!textoPegado.trim()}
              aria-describedby={textoPegado.trim() ? undefined : 'relevo-motivo-texto'}
              onClick={() => {
                const sobre = leerTextoRelevo(textoPegado);
                setTextoPegado('');
                if (sobre === undefined) setFase({ fase: 'fallo', mensaje: 'El texto no contiene un sobre completo de Pilas. Cópialo entero desde el teléfono.' });
                else void revisar(sobre);
              }}
            >
              Leer el texto
            </Boton>
            <Boton tamano="lg" className="relevo-boton-campo" onClick={() => setFase({ fase: 'inicio' })}>Cancelar</Boton>
          </div>
          {!textoPegado.trim() && <p id="relevo-motivo-texto" className="relevo-motivo">Pega el texto completo del sobre para leerlo.</p>}
        </Tarjeta>
      )}

      {(fase.fase === 'vista-previa' || fase.fase === 'enviando') && (
        <Tarjeta className="relevo-bloque" aria-labelledby="relevo-vista">
          <h2 id="relevo-vista" ref={titulo} tabIndex={-1}>{`Sobre íntegro: ${contar(fase.propuestas.length, 'registro', 'registros')}`}</h2>
          <dl className="relevo-datos">
            <div><dt>Autor declarado</dt><dd>{fase.sobre.actorId}</dd></div>
            <div><dt>Dispositivo</dt><dd className="relevo-dato">{fase.sobre.dispositivoId.slice(0, 8)}</dd></div>
            <div><dt>Generado</dt><dd className="relevo-dato"><time dateTime={fase.sobre.creado}>{new Date(fase.sobre.creado).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })}</time></dd></div>
          </dl>
          <ul className="relevo-lista" aria-label="Registros del sobre">
            {fase.propuestas.map((propuesta) => {
              const { accion, detalle } = detalleDe(propuesta);
              return (
                <li key={propuesta.id}>
                  <span className="relevo-lista-trabajo">{nombre(fase.trabajos, propuesta.intervencionId)}</span>
                  <span>{accion}{detalle ? `: ${detalle}` : ''}</span>
                </li>
              );
            })}
          </ul>
          <p className="relevo-suave">Al confirmar, el servidor de la estación verifica las firmas de ambos equipos y valida cada registro.</p>
          {errorEnvio && <p className="relevo-aviso" role="alert">{errorEnvio}</p>}
          <div className="relevo-acciones">
            <Boton variante="principal" tamano="lg" className="relevo-boton-campo" cargando={fase.fase === 'enviando'}
              aria-disabled={!esSupervisor || undefined} aria-describedby={esSupervisor ? undefined : 'relevo-motivo-rol'}
              onClick={() => void confirmar()}>
              Confirmar y registrar
            </Boton>
            <Boton tamano="lg" className="relevo-boton-campo" onClick={() => setFase({ fase: 'inicio' })}>Descartar</Boton>
          </div>
          {!esSupervisor && (
            <p id="relevo-motivo-rol" className="relevo-motivo">Solo confirma la laptop del supervisor: cambia el rol simulado a Supervisor.</p>
          )}
        </Tarjeta>
      )}

      {fase.fase === 'hecho' && (
        <Tarjeta className="relevo-bloque" aria-labelledby="relevo-hecho">
          <h2 id="relevo-hecho" ref={titulo} tabIndex={-1}>{resumenRespuesta(fase.respuesta)}</h2>
          <ul className="relevo-lista" aria-label="Resultado por registro">
            {fase.respuesta.resultados.map((resultado) => (
              <li key={resultado.id}>
                <span className="relevo-lista-trabajo">{nombre(fase.trabajos, resultado.intervencionId)}</span>
                <span>{detalleDe({ tipo: resultado.tipo }).accion}</span>
                <Pastilla tono={ESTADOS[resultado.estado].tono} tamano="sm" icono={ESTADOS[resultado.estado].icono}>
                  {ESTADOS[resultado.estado].texto}
                </Pastilla>
                {resultado.mensaje && <span className="relevo-suave">{resultado.mensaje}</span>}
              </li>
            ))}
          </ul>
          {fase.respuesta.sinNota.length > 0 && (
            <p className="relevo-aviso" role="note">
              {`Los registros valen, pero no se pudo anotar la llegada por QR en ${fase.respuesta.sinNota.map((id) => nombre(fase.trabajos, id)).join(', ')}.`}
            </p>
          )}
          <ul className="relevo-enlaces" aria-label="Fichas de los trabajos">
            {[...new Set(fase.respuesta.resultados.map(({ intervencionId }) => intervencionId))].map((id) => (
              <li key={id}><Link to={`/trabajo/${id}`}>{`Abrir la ficha de ${nombre(fase.trabajos, id)}`}</Link></li>
            ))}
          </ul>
          <div className="relevo-acciones">
            <Boton variante="principal" tamano="lg" className="relevo-boton-campo" onClick={() => setFase({ fase: 'inicio' })}>Recibir otro sobre</Boton>
          </div>
        </Tarjeta>
      )}
    </>
  );
}

function resumenRespuesta({ resultados }: RespuestaRelevo) {
  const cuenta = (estado: ResultadoRelevo['estado']) => resultados.filter((resultado) => resultado.estado === estado).length;
  const partes = [contar(cuenta('aplicado'), 'registrado', 'registrados')];
  if (cuenta('duplicado')) partes.push(`${cuenta('duplicado')} ${cuenta('duplicado') === 1 ? 'ya estaba' : 'ya estaban'}`);
  if (cuenta('rechazado')) partes.push(contar(cuenta('rechazado'), 'rechazado', 'rechazados'));
  return `Relevo recibido: ${partes.join(', ')}`;
}

function Progreso({ progreso }: { progreso: ProgresoReunion }) {
  const { recibidos, total, faltan } = progreso;
  if (total === 0) return <p className="relevo-suave">Esperando el primer cuadro…</p>;
  return (
    <div className="relevo-progreso">
      <p>{`${recibidos} de ${total} cuadros`}{faltan.length > 0 && faltan.length <= 8 ? ` · faltan ${faltan.join(', ')}` : ''}</p>
      <progress max={total} value={recibidos} aria-label="Cuadros leídos" />
    </div>
  );
}
