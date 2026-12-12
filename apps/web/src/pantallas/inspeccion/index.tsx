import {
  ViewTransition,
  addTransitionType,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { Link, useParams } from 'react-router';
import { Radio, RadioGroup } from '@ui-sdk/react/radio';
import { roles, useRolSimulado } from '../../carcasa/rol-simulado';
import type { AlcanceLocal } from '../../datos/outbox';
import { alRevisarCola } from '../../sincronizacion/sync-nativo';
import {
  abrirSesion,
  antecedentesDe,
  baseDesde,
  cargarProyeccion,
  guardarBorrador,
  guardarEnTelefono,
  leerBorrador,
  leerEstadoDeCampo,
  propiosDe,
  type Asiento,
  type Carga,
  type EstadoDeCampo,
  type ItemChecklist,
  type NuevaCaptura,
  versionSiguiente,
} from './campo';
import { Cola, IndicadorRed, type EstadoEnvio } from './cola';
import {
  PREFIJO_NO_APLICA,
  SEVERIDADES,
  aplicarCapturas,
  criterioDelPunto,
  evaluarMedida,
  exigenciasDe,
  leerMedida,
  limitesDe,
  rangoDe,
  resumirAvance,
  valorDeRespuesta,
  veredictoDe,
  type Severidad,
  type Veredicto,
} from './dominio';
import { FotoError, prepararFoto, type FotoPreparada } from './foto';
import { Icono, type NombreIcono } from './iconos';
import { Tecla } from './tecla';
import { codigoEvento, formatoHora, formatoHoraCorta, formatoMedida, TEXTO_SEVERIDAD, TEXTO_VEREDICTO, textoDelLimite, textoDelRango, textoHallazgo } from './texto';
import { leerEnvioCampo, sincronizarCampo } from './transporte';
import { CONSECUENCIA_CRITICO } from '../entrega/bloqueos';
import './inspeccion.css';

const RESPUESTAS: { veredicto: Veredicto; tecla: string; icono: NombreIcono }[] = [
  { veredicto: 'cumple', tecla: '1', icono: 'aprobado' },
  { veredicto: 'no_cumple', tecla: '2', icono: 'critico' },
  { veredicto: 'no_aplica', tecla: '3', icono: 'noAplica' },
];

function consecuenciaDe(item: ItemChecklist, veredicto: Veredicto): string {
  if (veredicto === 'no_cumple') return item.critico ? 'Abre el hallazgo crítico con foto' : 'Abre el hallazgo';
  if (veredicto === 'no_aplica') return 'Pide una nota para quien verifique';
  return 'Guarda la respuesta en el teléfono';
}

type Vista = 'punto' | 'hallazgo' | 'justificar' | 'resumen';

// Secuencia ordenada de puntos: «siguiente» entra por la derecha y «anterior» por la izquierda (ADR 0005).
const ENTRA = { 'punto-adelante': 'punto-entra-adelante', 'punto-atras': 'punto-entra-atras', default: 'none' };
const SALE = { 'punto-adelante': 'punto-sale-adelante', 'punto-atras': 'punto-sale-atras', default: 'none' };
type ValorRespuesta = boolean | number | string;

interface Borrador {
  severidad: Severidad;
  severidadFija: boolean;
  nota: string;
  foto: (FotoPreparada & { url: string }) | null;
  preparando: boolean;
  error: string | null;
  // Respuesta que se guarda después del hallazgo (el registro exige el hallazgo crítico antes del «No cumple»).
  respuesta: ValorRespuesta | null;
  // IDs del intento: si el guardado queda a medias, repetirlo no crea otro hallazgo ni otra captura (TMP-52 P2-4).
  ids: { hallazgo: string; capturaHallazgo: string; capturaRespuesta: string };
}

type IdsIntento = Borrador['ids'];
const idsNuevos = (): IdsIntento => ({ hallazgo: crypto.randomUUID(), capturaHallazgo: crypto.randomUUID(), capturaRespuesta: crypto.randomUUID() });

function useEnLinea() {
  const [enLinea, setEnLinea] = useState(() => navigator.onLine);
  useEffect(() => {
    const actualizar = () => setEnLinea(navigator.onLine);
    window.addEventListener('online', actualizar);
    window.addEventListener('offline', actualizar);
    return () => {
      window.removeEventListener('online', actualizar);
      window.removeEventListener('offline', actualizar);
    };
  }, []);
  return enLinea;
}

export default function Pantalla() {
  const { id = 'demo' } = useParams();
  return <Inspeccion id={id} />;
}

/**
 * Inspección de una intervención. `nivel` 1: con su propio h1 (pantalla suelta o ficha sin el trabajo en el tablero).
 * `nivel` 2: dentro de la ficha del trabajo, cuyo h2 «Inspección» la titula; sus encabezados bajan un nivel y la
 * franja de la acción deja de pegarse abajo, porque la ficha tiene su propia barra flotante (ADR 0011, TMP-96).
 */
export function Inspeccion({ id, nivel = 1, alVerEntrega }: { id: string; nivel?: 1 | 2; alVerEntrega?: () => void }) {
  const rol = useRolSimulado();
  const H2 = nivel === 1 ? 'h2' : 'h3';
  const H3 = nivel === 1 ? 'h3' : 'h4';
  const enLinea = useEnLinea();
  const [alcance, setAlcance] = useState<AlcanceLocal | null>(null);
  const [carga, setCarga] = useState<Carga | null>(null);
  const [campo, setCampo] = useState<EstadoDeCampo>({ diario: [], pendientes: [] });
  const [envio, setEnvio] = useState<EstadoEnvio>({ fase: 'quieto', pendientes: 0, fallo: null, enviados: 0 });
  const [orden, setOrden] = useState<number | null>(null);
  const [vista, setVista] = useState<Vista>('punto');
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [nota, setNota] = useState('');
  const [idsNota, setIdsNota] = useState(idsNuevos);
  const [borradorGuardadoEn, setBorradorGuardadoEn] = useState<string | null>(null);
  const borradorLeido = useRef<string | null>(null);
  const [medida, setMedida] = useState('');
  const [resultado, setResultado] = useState('');
  const [recibo, setRecibo] = useState<Asiento | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [campoInvalido, setCampoInvalido] = useState(false);
  const campoRespuesta = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const registrarCampo = useCallback((elemento: HTMLInputElement | HTMLTextAreaElement | null) => {
    campoRespuesta.current = elemento;
  }, []);
  const [colaAbierta, setColaAbierta] = useState(false);
  const [ultimoEnvio, setUltimoEnvio] = useState<{ hora: string; cambios: number } | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const inicializada = useRef<string | null>(null);
  const urlFoto = useRef<string | null>(null);
  const enfocarTitulo = useRef(false);
  // Al abrir el hallazgo o la nota, el foco entra en el panel; al volver, regresa al título del punto (TMP-52 P2-2).
  const tituloPanel = useRef<HTMLHeadingElement>(null);
  const enfocarPanel = useRef(false);

  // El envío termina después de cambiar de intervención o de rol: solo la sesión vigente toca la pantalla.
  const vigente = useRef({ alcance, id, rol });
  vigente.current = { alcance, id, rol };
  const lecturaCola = useRef(0);
  const esVigente = useCallback((actual: AlcanceLocal) => (
    actual.actorId === rol && vigente.current.alcance === actual && vigente.current.id === id && vigente.current.rol === rol
  ), [id, rol]);

  const refrescarCampo = useCallback(async (actual: AlcanceLocal) => {
    if (!esVigente(actual)) return;
    const lectura = ++lecturaCola.current;
    const local = await leerEstadoDeCampo(actual, id);
    const cola = await leerEnvioCampo(actual, local.pendientes);
    if (lectura !== lecturaCola.current || !esVigente(actual)) return;
    setCampo(local);
    setEnvio((previo) => ({ ...previo, ...cola }));
  }, [esVigente, id]);

  const enviar = useCallback(async (actual: AlcanceLocal, ahora = false) => {
    if (!navigator.onLine) {
      // Sin red no se intenta: así el transporte no programa reintentos que retrasen el envío al volver.
      await refrescarCampo(actual);
      return;
    }
    setEnvio((previo) => ({ ...previo, fase: 'enviando' }));
    const resultado = await sincronizarCampo(actual, ahora).finally(() => {
      if (esVigente(actual)) setEnvio((previo) => ({ ...previo, fase: 'quieto' }));
    });
    await refrescarCampo(actual);
    if (!esVigente(actual)) return;
    setEnvio((previo) => ({ ...previo, enviados: resultado.enviados }));
    if (resultado.enviados > 0 && resultado.pendientes === 0) {
      setUltimoEnvio({ hora: new Date().toISOString(), cambios: resultado.enviados });
    }
    // La proyección se lee después del envío, nunca en paralelo: así refleja los acuses recién recibidos (TMP-52 P1-1).
    const leida = await cargarProyeccion(actual, id);
    if (leida.tipo === 'lista' && leida.origen === 'servidor' && esVigente(actual)) setCarga(leida);
  }, [esVigente, refrescarCampo, id]);

  useEffect(() => {
    let vigente = true;
    setCarga(null);
    setOrden(null);
    setVista('punto');
    setRecibo(null);
    setUltimoEnvio(null);
    inicializada.current = null;
    void (async () => {
      const actual = await abrirSesion(rol);
      const [leida, local] = await Promise.all([cargarProyeccion(actual, id), leerEstadoDeCampo(actual, id)]);
      if (!vigente) return;
      setCampo(local);
      setAlcance(actual);
      setCarga(leida);
    })();
    return () => { vigente = false; };
  }, [id, rol]);

  useEffect(() => {
    if (!alcance || alcance.actorId !== rol) return;
    // El aviso solo señala que hay un acuse. El diario y la cola se releen para el alcance activo.
    return alRevisarCola(() => { void refrescarCampo(alcance).catch(() => undefined); });
  }, [alcance, refrescarCampo, rol]);

  useEffect(() => {
    if (alcance?.actorId === rol) void enviar(alcance, enLinea);
  }, [enLinea, alcance, enviar, rol]);

  useEffect(() => () => { if (urlFoto.current) URL.revokeObjectURL(urlFoto.current); }, []);

  // WCAG 2.4.11 (TMP-52 P1-4): el campo con foco no queda debajo de la franja fija de la acción. `scroll-margin`
  // cubre el caso normal; con el texto ampliado la franja crece, así que se mide la caja real tras el desplazamiento
  // propio del navegador. El dock lo vigila la carcasa (App.tsx, usarFocoSinTapar).
  useEffect(() => {
    let cuadro = 0;
    const revisar = (evento: FocusEvent) => {
      const objetivo = evento.target;
      if (!(objetivo instanceof HTMLElement) || !objetivo.closest('.punto') || objetivo.closest('.accion-fija, .respuestas')) return;
      cancelAnimationFrame(cuadro);
      cuadro = requestAnimationFrame(() => {
        const franja = objetivo.closest('.punto')?.querySelector<HTMLElement>(':scope .accion-fija, :scope > .respuestas');
        if (!franja || getComputedStyle(franja).position !== 'sticky' || document.activeElement !== objetivo) return;
        const caja = objetivo.getBoundingClientRect();
        const tope = franja.getBoundingClientRect().top;
        if (caja.bottom > tope) window.scrollBy({ top: Math.min(caja.bottom - tope, caja.top), behavior: 'instant' });
      });
    };
    document.addEventListener('focusin', revisar);
    return () => {
      cancelAnimationFrame(cuadro);
      document.removeEventListener('focusin', revisar);
    };
  }, []);

  const proyeccion = carga?.tipo === 'lista' ? carga.proyeccion : null;
  const checklist = useMemo(() => proyeccion?.checklist ?? [], [proyeccion]);
  const actorId = alcance?.actorId ?? rol;
  // `demo` es un ensayo de solo lectura (TMP-52 P2-6): el registro común exige una intervención registrada y no
  // admite custodia para él. Para capturar se abre una intervención planificada (UUID) desde Noche o «Qué revisar primero».
  const ensayo = id === 'demo';
  const puedeRegistrar = rol !== 'operador' && !ensayo;
  // Quien registra ve su propia serie; el operador, que solo consulta, ve el avance de todas.
  const serie = puedeRegistrar ? actorId : null;
  // Procedencia comprobada de lo propio: el diario de este alcance (TMP-52 P1-2).
  const propios = useMemo(() => propiosDe(campo), [campo]);
  const estado = useMemo(
    () => aplicarCapturas(checklist, proyeccion ? baseDesde(proyeccion, serie, propios) : { respuestas: [], hallazgos: [] }, campo.diario),
    [checklist, proyeccion, serie, propios, campo.diario],
  );
  const avance = useMemo(() => resumirAvance(checklist, estado), [checklist, estado]);
  const puntoActual = checklist.find((item) => item.orden === (orden ?? avance.siguiente ?? checklist.at(-1)?.orden)) ?? null;
  const indice = puntoActual ? checklist.indexOf(puntoActual) : -1;
  const respondido = puntoActual ? estado.respuestas.has(puntoActual.orden) : false;
  const respuestaActual = puntoActual ? estado.respuestas.get(puntoActual.orden) ?? null : null;
  const noAplicaActual = puntoActual ? estado.noAplica.has(puntoActual.orden) : false;
  // La tecla marca lo elegido; «No aplica» sin respuesta se ve elegido pero no cuenta como respondido (TMP-52 P1-3).
  const eleccion = respuestaActual ?? (noAplicaActual ? 'no_aplica' : null);
  const antecedentes = puntoActual && proyeccion ? antecedentesDe(proyeccion, actorId, puntoActual.orden, propios) : [];
  const medidaActual = puntoActual ? estado.medidas.get(puntoActual.orden) : undefined;
  const hallazgosDelPunto = puntoActual
    ? estado.hallazgos.filter(({ ordenChecklist, clase }) => ordenChecklist === puntoActual.orden && clase !== 'observacion')
    : [];
  const faltaHallazgo = respuestaActual === 'no_cumple' && hallazgosDelPunto.length === 0;
  const reciboActual = recibo ? campo.diario.find(({ id: asientoId }) => asientoId === recibo.id) ?? recibo : null;
  const esMedida = puntoActual?.tipoRespuesta === 'medida';
  // El ítem de texto pide su resultado escrito, no un veredicto (TMP-52 P2-8).
  const esTexto = puntoActual?.tipoRespuesta === 'texto';
  const textoActual = puntoActual ? estado.textos.get(puntoActual.orden) : undefined;

  useEffect(() => {
    if (!proyeccion || checklist.length === 0 || inicializada.current === proyeccion.id) return;
    inicializada.current = proyeccion.id;
    if (avance.siguiente === null) setVista('resumen');
    else setOrden(avance.siguiente);
  }, [proyeccion, checklist.length, avance.siguiente]);

  // Al abrir la intervención, un borrador local reabre su panel con lo escrito y la foto (TMP-52 P2-3).
  useEffect(() => {
    // En el ensayo `demo` y para quien solo consulta no hay borrador que reabrir (TMP-52 P2-6).
    if (!alcance || !proyeccion || checklist.length === 0 || !puedeRegistrar) return;
    const clave = `${alcance.actorId}:${alcance.dispositivoId}:${id}`;
    if (borradorLeido.current === clave) return;
    borradorLeido.current = clave;
    let vigente = true;
    void leerBorrador(alcance, id).then((guardado) => {
      const item = guardado ? checklist.find(({ orden: o }) => o === guardado.orden) : undefined;
      if (!vigente || !guardado || !item) return;
      setOrden(guardado.orden);
      setBorradorGuardadoEn(guardado.guardadoEn);
      if (guardado.vista === 'justificar') {
        setNota(guardado.nota);
        setIdsNota(guardado.ids);
      } else {
        const exigencias = exigenciasDe(item, 'no_cumple').hallazgo!;
        let foto: Borrador['foto'] = null;
        if (guardado.foto) {
          const url = URL.createObjectURL(guardado.foto.bytes);
          urlFoto.current = url;
          foto = { ...guardado.foto, url };
        }
        setBorrador({
          severidad: exigencias.severidadFija ? exigencias.severidadSugerida : guardado.severidad ?? exigencias.severidadSugerida,
          severidadFija: exigencias.severidadFija, nota: guardado.nota, foto, preparando: false, error: null,
          respuesta: guardado.respuesta ?? null, ids: guardado.ids,
        });
      }
      setVista(guardado.vista);
    });
    return () => { vigente = false; };
  }, [alcance, proyeccion, checklist, id, puedeRegistrar]);

  // Lo escrito en el panel se guarda solo en el teléfono mientras se trabaja; guardar o volver lo descarta.
  useEffect(() => {
    if (!alcance || !puntoActual || (vista !== 'hallazgo' && vista !== 'justificar')) return;
    if (vista === 'hallazgo' && (!borrador || borrador.preparando)) return;
    const temporizador = setTimeout(() => {
      const guardadoEn = new Date().toISOString();
      const comun = { orden: puntoActual.orden, guardadoEn };
      const local = vista === 'justificar'
        ? { ...comun, vista, nota, ids: idsNota }
        : {
          ...comun, vista, nota: borrador!.nota, severidad: borrador!.severidad, respuesta: borrador!.respuesta, ids: borrador!.ids,
          foto: borrador!.foto ? { sha256: borrador!.foto.sha256, bytes: borrador!.foto.bytes, ancho: borrador!.foto.ancho, alto: borrador!.foto.alto } : null,
        };
      void guardarBorrador(alcance, id, local).then(() => setBorradorGuardadoEn(guardadoEn), () => undefined);
    }, 250);
    return () => clearTimeout(temporizador);
  }, [alcance, id, puntoActual, vista, borrador, nota, idsNota]);

  function descartarBorrador() {
    setBorradorGuardadoEn(null);
    if (alcance) void guardarBorrador(alcance, id, null).catch(() => undefined);
  }

  function soltarFoto() {
    if (urlFoto.current) URL.revokeObjectURL(urlFoto.current);
    urlFoto.current = null;
  }

  function irA(destino: number | null) {
    soltarFoto();
    enfocarTitulo.current = true;
    const adelante = destino === null || puntoActual === null || vista === 'resumen' ? destino === null : destino > puntoActual.orden;
    startTransition(() => {
      addTransitionType(adelante ? 'punto-adelante' : 'punto-atras');
      setOrden(destino);
      setVista(destino === null ? 'resumen' : 'punto');
      setBorrador(null);
      setMedida('');
      setResultado('');
      setAviso(null);
      setCampoInvalido(false);
    });
  }

  useEffect(() => {
    if (enfocarPanel.current && (vista === 'hallazgo' || vista === 'justificar')) {
      enfocarPanel.current = false;
      tituloPanel.current?.focus();
      return;
    }
    if (!enfocarTitulo.current) return;
    enfocarTitulo.current = false;
    titulo.current?.focus();
  }, [orden, vista]);

  function abrirPanel(destino: 'hallazgo' | 'justificar') {
    setAviso(null);
    setCampoInvalido(false);
    enfocarPanel.current = true;
    setVista(destino);
  }

  function volverAlPunto() {
    limpiarErrorDeCampo();
    descartarBorrador();
    enfocarTitulo.current = true;
    setVista('punto');
  }

  async function guardar(capturas: NuevaCaptura[]): Promise<Asiento | null> {
    if (!alcance || !proyeccion) return null;
    setGuardando(true);
    setAviso(null);
    try {
      let ultimo: Asiento | null = null;
      let versionBase = versionSiguiente(proyeccion.version, campo);
      for (const captura of capturas) {
        ultimo = await guardarEnTelefono(alcance, id, versionBase, { ...captura, predecesores: ultimo ? [ultimo.id] : captura.predecesores });
        // Una captura ya guardada en un intento anterior conserva su versión: la siguiente va detrás de ella.
        versionBase = ultimo.versionBase + 1;
      }
      setRecibo(ultimo);
      await refrescarCampo(alcance);
      void enviar(alcance);
      return ultimo;
    } catch {
      // Lo que sí quedó en la cola se muestra; el reintento reutiliza los mismos IDs.
      await refrescarCampo(alcance).catch(() => undefined);
      setAviso('No se pudo guardar en este teléfono: falta espacio o el navegador lo bloqueó. Tu respuesta sigue en pantalla; vuelve a intentarlo.');
      return null;
    } finally {
      setGuardando(false);
    }
  }

  function respuestaVigente(item: ItemChecklist): string | undefined {
    const local = [...campo.diario].reverse().find(({ tipo, datos }) => tipo === 'respuesta-checklist' && datos.orden === item.orden);
    if (local) return local.id;
    return proyeccion?.respuestas.find(({ orden: o, actorId }) => o === item.orden && actorId === alcance?.actorId)?.eventoId;
  }

  function capturaDeRespuesta(item: ItemChecklist, valor: ValorRespuesta, idCaptura?: string): NuevaCaptura {
    const reemplaza = respuestaVigente(item);
    return { id: idCaptura, tipo: 'respuesta-checklist', datos: { orden: item.orden, valor, ...(reemplaza && reemplaza !== idCaptura ? { reemplazaEventoId: reemplaza } : {}) } };
  }

  function abrirHallazgo(item: ItemChecklist, respuesta: ValorRespuesta | null, nota = '') {
    const exigencias = exigenciasDe(item, 'no_cumple').hallazgo!;
    soltarFoto();
    setBorrador({
      severidad: exigencias.severidadSugerida, severidadFija: exigencias.severidadFija, nota,
      foto: null, preparando: false, error: null, respuesta, ids: idsNuevos(),
    });
    abrirPanel('hallazgo');
  }

  async function responder(veredicto: Veredicto) {
    if (!puntoActual || guardando || !puedeRegistrar || esMedida || esTexto) return;
    if (veredicto === 'no_aplica') {
      setNota('');
      setIdsNota(idsNuevos());
      abrirPanel('justificar');
      return;
    }
    if (veredicto === 'no_cumple') {
      if (respuestaActual === 'no_cumple' && hallazgosDelPunto.length > 0) return;
      abrirHallazgo(puntoActual, respuestaActual === 'no_cumple' ? null : valorDeRespuesta(puntoActual, 'no_cumple'));
      return;
    }
    if (respuestaActual === 'cumple') return;
    await guardar([capturaDeRespuesta(puntoActual, valorDeRespuesta(puntoActual, 'cumple'))]);
  }

  function indicarCampoInvalido(mensaje: string) {
    setAviso(mensaje);
    setCampoInvalido(true);
    campoRespuesta.current?.focus();
  }

  function limpiarErrorDeCampo() {
    if (!campoInvalido) return;
    setCampoInvalido(false);
    setAviso(null);
  }

  async function guardarMedida() {
    if (!puntoActual || guardando || !puedeRegistrar) return;
    const valor = leerMedida(medida);
    if (valor === null) {
      indicarCampoInvalido('Escribe la medida con números, por ejemplo 3,1.');
      return;
    }
    if (evaluarMedida(puntoActual, valor) === 'no_cumple') {
      const unidad = puntoActual.unidad ? ` ${puntoActual.unidad}` : '';
      abrirHallazgo(puntoActual, valor, `Medida fuera del rango del plan: ${formatoMedida(valor)}${unidad} (rango ${puntoActual.rangoAceptable}${unidad}).`);
      return;
    }
    if (await guardar([capturaDeRespuesta(puntoActual, valor)])) setMedida('');
  }

  async function guardarResultado() {
    if (!puntoActual || guardando || !puedeRegistrar) return;
    const texto = resultado.trim();
    if (!texto) {
      indicarCampoInvalido('Escribe el resultado que pide el punto para poder guardarlo.');
      return;
    }
    if (await guardar([capturaDeRespuesta(puntoActual, texto)])) setResultado('');
  }

  async function guardarJustificacion() {
    if (!puntoActual || guardando || !puedeRegistrar) return;
    if (!nota.trim()) {
      indicarCampoInvalido('Escribe por qué no aplica este punto.');
      return;
    }
    const guardado = await guardar([{
      id: idsNota.capturaHallazgo,
      tipo: 'hallazgo-registrado',
      datos: { hallazgoId: idsNota.hallazgo, clase: 'observacion', severidad: 'menor', descripcion: `${PREFIJO_NO_APLICA}${nota.trim()}`, ordenChecklist: puntoActual.orden },
    }]);
    if (guardado) volverAlPunto();
  }

  async function tomarFoto(archivo: File | undefined) {
    if (!archivo || !borrador) return;
    setBorrador({ ...borrador, preparando: true, error: null });
    try {
      const foto = await prepararFoto(archivo);
      soltarFoto();
      const url = URL.createObjectURL(foto.bytes);
      urlFoto.current = url;
      setBorrador((previo) => previo && { ...previo, preparando: false, foto: { ...foto, url } });
    } catch (error) {
      const mensaje = error instanceof FotoError ? error.message : 'No se pudo preparar la foto. Tómala otra vez.';
      setBorrador((previo) => previo && { ...previo, preparando: false, error: mensaje });
    }
  }

  async function guardarHallazgo() {
    if (!puntoActual || !borrador || guardando || !puedeRegistrar || borrador.preparando) return;
    if (exigenciasDe(puntoActual, 'no_cumple').fotoObligatoria && !borrador.foto) {
      setBorrador({ ...borrador, error: 'Falta la foto del hallazgo crítico. Tómala para guardarlo.' });
      return;
    }
    const { foto, respuesta } = borrador;
    const guardado = await guardar([
      {
        id: borrador.ids.capturaHallazgo,
        tipo: 'hallazgo-registrado',
        datos: {
          hallazgoId: borrador.ids.hallazgo,
          clase: 'no_conformidad',
          severidad: borrador.severidad,
          descripcion: borrador.nota.trim() || `No cumple: ${puntoActual.item}`,
          ordenChecklist: puntoActual.orden,
          ...(foto ? { evidencias: [foto.sha256] } : {}),
        },
        fotos: foto ? [{ sha256: foto.sha256, bytes: foto.bytes }] : [],
      },
      ...(respuesta === null ? [] : [capturaDeRespuesta(puntoActual, respuesta, borrador.ids.capturaRespuesta)]),
    ]);
    if (guardado) {
      soltarFoto();
      setBorrador(null);
      setMedida('');
      setResultado('');
      volverAlPunto();
    }
  }

  function alPulsar(evento: KeyboardEvent<HTMLElement>) {
    // Los eventos de React cruzan la hoja de cola; con ella abierta, las teclas no tocan el punto de atrás.
    if (colaAbierta || !evento.currentTarget.contains(evento.target as Node)) return;
    if (evento.target instanceof HTMLTextAreaElement || evento.target instanceof HTMLInputElement) return;
    if (evento.altKey || evento.ctrlKey || evento.metaKey || vista !== 'punto') return;
    const atajo = esMedida || esTexto ? undefined : RESPUESTAS.find(({ tecla }) => tecla === evento.key);
    if (atajo) {
      evento.preventDefault();
      void responder(atajo.veredicto);
    } else if (evento.key === 'ArrowRight' && indice >= 0) {
      evento.preventDefault();
      irA(checklist[indice + 1]?.orden ?? null);
    } else if (evento.key === 'ArrowLeft' && indice > 0) {
      evento.preventDefault();
      irA(checklist[indice - 1]!.orden);
    }
  }

  const iot = proyeccion?.planResuelto.entrada.numeroIot ?? proyeccion?.planResuelto.entrada.numeroOrden ?? id;
  const inventados = proyeccion?.planResuelto.supuestos.includes('Datos inventados') ?? false;
  const valorMedida = leerMedida(medida);
  const juicioMedida = puntoActual && valorMedida !== null ? evaluarMedida(puntoActual, valorMedida) : undefined;

  return (
    <section
      className={nivel === 1 ? 'pantalla inspeccion' : 'inspeccion'}
      data-nivel={nivel}
      aria-labelledby={nivel === 1 ? 'titulo-inspeccion' : undefined}
      onKeyDown={alPulsar}
    >
      <header className="inspeccion-barra">
        {nivel === 1 && <h1 id="titulo-inspeccion" tabIndex={-1}>Inspección <span className="dato">{iot}</span></h1>}
        {nivel === 1 && proyeccion && (
          <p className="inspeccion-contexto">
            <span className="contexto-descripcion">{proyeccion.planResuelto.entrada.descripcion} · </span>
            {proyeccion.planResuelto.zona.nombre}
          </p>
        )}
        <div className="inspeccion-condiciones">
          {inventados && <span className="marca-condicion">Datos inventados</span>}
          {carga?.tipo === 'lista' && carga.origen === 'telefono' && (
            <span className="marca-condicion">Copia del teléfono de las {formatoHoraCorta(carga.copiadaEn)}</span>
          )}
          {alcance && <IndicadorRed alcance={alcance} enLinea={enLinea} envio={envio} onAbrir={() => setColaAbierta(true)} />}
        </div>
      </header>

      <p className="inspeccion-estado" role="status">{carga === null ? 'Abriendo la inspección…' : ''}</p>
      {carga?.tipo === 'no_encontrada' && (
        <p className="inspeccion-estado">Esta intervención no existe o no está en tu alcance. Vuelve a «Qué revisar primero» y elige otro trabajo.</p>
      )}
      {carga?.tipo === 'sin_copia' && (
        <div className="inspeccion-estado">
          <H2>Sin lista de chequeo en este teléfono</H2>
          <p>Ábrela una vez con red antes de bajar al túnel. Así queda guardada y funciona sin señal.</p>
        </div>
      )}
      {proyeccion && checklist.length === 0 && (
        <p className="inspeccion-estado">El plan de este trabajo no trae puntos de la lista de chequeo. No hay nada que marcar aquí.</p>
      )}

      <p className="aviso-campo" role="alert">{campoInvalido ? null : aviso}</p>

      {proyeccion && checklist.length > 0 && (
        <>
          <div className="inspeccion-avance">
            <ol
              className="tira"
              aria-hidden="true"
            >
              {checklist.map((item, posicion) => {
                const respuesta = estado.respuestas.get(item.orden);
                const marca = estado.respuestas.has(item.orden) ? respuesta ?? 'sin_veredicto' : estado.noAplica.has(item.orden) ? 'no_aplica' : undefined;
                return (
                  <li
                    key={item.orden}
                    data-respuesta={marca}
                    data-critico={item.critico ? '' : undefined}
                    data-actual={vista !== 'resumen' && posicion === indice ? '' : undefined}
                  />
                );
              })}
            </ol>
            <p className="avance-texto" aria-live="polite">{avance.texto}</p>
            <p className="envio-resumen" role="status">
              {enLinea && ultimoEnvio && envio.pendientes === 0
                ? `Todo enviado ${formatoHoraCorta(ultimoEnvio.hora)} · ${ultimoEnvio.cambios} ${ultimoEnvio.cambios === 1 ? 'cambio' : 'cambios'}, sin duplicados`
                : ''}
            </p>
          </div>

          {vista === 'resumen' ? (
            <ViewTransition key="resumen" default="none" enter={ENTRA} exit={SALE}>
            <Resumen
              nivel={nivel}
              alVerEntrega={alVerEntrega}
              total={avance.total}
              respondidos={avance.respondidos}
              noAplica={avance.noAplica}
              criticos={avance.criticosAbiertos}
              intervencionId={id}
              titulo={titulo}
              onRevisar={() => irA(checklist[0]!.orden)}
              onPendiente={avance.siguiente === null ? null : () => irA(avance.siguiente)}
            />
            </ViewTransition>
          ) : puntoActual && (
            <ViewTransition key={puntoActual.orden} default="none" enter={ENTRA} exit={SALE}>
            <article className="punto" aria-labelledby="titulo-punto">
              <p className="punto-posicion">
                Punto {indice + 1} de {checklist.length}
                {puntoActual.critico && <span className="etiqueta-critico"><Icono nombre="critico" />Punto crítico</span>}
              </p>
              <H2 id="titulo-punto" ref={titulo} tabIndex={-1}>{puntoActual.item}{unidadEnTitulo(puntoActual)}</H2>
              <Criterio item={puntoActual} />

              {vista === 'punto' && (
                <>
                  {ensayo && (
                    <p className="inspeccion-estado">
                      {/* Un solo nodo de texto envuelve frase y enlace: en la rejilla de .inspeccion-estado el punto final no cae en otra fila. */}
                      <span>
                        Ensayo de solo lectura: este punto no se puede registrar porque la intervención no existe en el
                        registro. Para inspeccionar, abre un trabajo planificado desde <Link to="/trabajos">Trabajos</Link>.
                      </span>
                    </p>
                  )}
                  {!ensayo && !puedeRegistrar && (
                    <p className="inspeccion-estado">
                      {antecedentes.length === 0 ? 'Sin respuesta todavía. ' : ''}
                      El operador consulta la inspección; la registran el mantenedor o el supervisor.
                    </p>
                  )}
                  {puedeRegistrar && esMedida && (
                    <div className="medida">
                      {medidaActual !== undefined && (
                        <p className="medida-registrada">
                          Medida guardada: <span className="dato">{formatoMedida(medidaActual)}{puntoActual.unidad ? ` ${puntoActual.unidad}` : ''}</span>
                          {' · '}{respuestaActual ? TEXTO_VEREDICTO[respuestaActual] : 'sin rango comprobable'}
                        </p>
                      )}
                      <label className="campo-medida">
                        <span>{medidaActual === undefined ? 'Medida' : 'Corregir la medida'}{puntoActual.unidad ? ` en ${puntoActual.unidad}` : ''}</span>
                        {/* Campo numérico con su unidad a la vista (PULIDO-PANTALLAS): el nombre accesible ya la dice. */}
                        <span className="campo-medida-caja" data-con-unidad={puntoActual.unidad ? '' : undefined}>
                          <input
                            inputMode="decimal"
                            enterKeyHint="done"
                            autoComplete="off"
                            value={medida}
                            ref={registrarCampo}
                            aria-invalid={campoInvalido || undefined}
                            aria-describedby={campoInvalido ? 'juicio-medida aviso-inspeccion' : 'juicio-medida'}
                            onChange={(evento) => {
                              setMedida(evento.target.value);
                              limpiarErrorDeCampo();
                            }}
                            onKeyDown={(evento) => { if (evento.key === 'Enter') void guardarMedida(); }}
                          />
                          {puntoActual.unidad && <span className="campo-medida-unidad dato" aria-hidden="true">{puntoActual.unidad}</span>}
                        </span>
                      </label>
                      <p className="aviso-campo" id="aviso-inspeccion" role="alert">{campoInvalido ? aviso : null}</p>
                      <Regla item={puntoActual} valor={valorMedida ?? medidaActual ?? null} />
                      <p id="juicio-medida" className="juicio-medida" data-juicio={juicioMedida ?? 'sin_juicio'} aria-live="polite">
                        {medida.trim() === '' ? 'Escribe lo que marca el instrumento.'
                          : valorMedida === null ? 'Escribe solo números, por ejemplo 3,1.'
                            : juicioMedida === 'cumple' ? 'Dentro del rango del plan.'
                              : juicioMedida === 'no_cumple' ? 'Fuera del rango del plan: al guardar se abre el hallazgo.'
                                : 'El plan no fija un rango comprobable: el supervisor confirma el criterio.'}
                      </p>
                      <div className="acciones accion-fija">
                        <Tecla
                          principal={valorMedida !== null}
                          accion="Guardar medida"
                          consecuencia={valorMedida === null ? 'Escribe la medida para poder guardar' : 'Queda en este teléfono hasta tener red'}
                          icono="telefono"
                          aria-disabled={guardando}
                          onClick={() => void guardarMedida()}
                        />
                      </div>
                      <div className="acciones">
                        <Tecla accion="No aplica" consecuencia={consecuenciaDe(puntoActual, 'no_aplica')} icono="noAplica" onClick={() => { setNota(''); setIdsNota(idsNuevos()); abrirPanel('justificar'); }} />
                      </div>
                    </div>
                  )}
                  {puedeRegistrar && esTexto && (
                    <div className="medida">
                      {textoActual !== undefined && (
                        <p className="medida-registrada">Resultado guardado: <span>{textoActual}</span></p>
                      )}
                      <label className="campo-texto">
                        <span>{textoActual === undefined ? 'Resultado' : 'Corregir el resultado'}</span>
                        <textarea
                          ref={registrarCampo}
                          aria-invalid={campoInvalido || undefined}
                          aria-describedby={campoInvalido ? 'aviso-inspeccion' : undefined}
                          value={resultado}
                          onChange={(evento) => {
                            setResultado(evento.target.value);
                            limpiarErrorDeCampo();
                          }}
                          rows={3}
                          maxLength={1900}
                        />
                      </label>
                      <p className="aviso-campo" id="aviso-inspeccion" role="alert">{campoInvalido ? aviso : null}</p>
                      <div className="acciones accion-fija">
                        <Tecla
                          principal={Boolean(resultado.trim())}
                          accion="Guardar resultado"
                          consecuencia={resultado.trim() ? 'Queda en este teléfono hasta tener red' : 'Escribe el resultado para poder guardar'}
                          icono="telefono"
                          aria-disabled={guardando}
                          onClick={() => void guardarResultado()}
                        />
                      </div>
                      <div className="acciones">
                        <Tecla
                          accion="No cumple"
                          consecuencia={consecuenciaDe(puntoActual, 'no_cumple')}
                          icono="critico"
                          onClick={() => abrirHallazgo(puntoActual, resultado.trim() || null)}
                        />
                        <Tecla accion="No aplica" consecuencia={consecuenciaDe(puntoActual, 'no_aplica')} icono="noAplica" onClick={() => { setNota(''); setIdsNota(idsNuevos()); abrirPanel('justificar'); }} />
                      </div>
                    </div>
                  )}
                  {puedeRegistrar && !esMedida && !esTexto && (
                    // Control segmentado: tres botones con aria-pressed; cada uno pinta su propia marca al elegirlo.
                    // El anillo compartido absoluto se salía del grupo dentro de la ficha (PULIDO-PANTALLAS).
                    <div className="respuestas" role="group" aria-label={`Respuesta al punto ${indice + 1}`} data-elegida={eleccion ?? undefined}>
                      {RESPUESTAS.map(({ veredicto, tecla, icono }) => (
                        <Tecla
                          key={veredicto}
                          className="respuesta"
                          data-veredicto={veredicto}
                          aria-pressed={eleccion === veredicto}
                          aria-keyshortcuts={tecla}
                          aria-disabled={guardando}
                          accion={TEXTO_VEREDICTO[veredicto]}
                          consecuencia={consecuenciaDe(puntoActual, veredicto)}
                          icono={icono}
                          extra={eleccion === veredicto ? <span className="respuesta-marca" aria-hidden="true">Elegida</span> : null}
                          onClick={() => void responder(veredicto)}
                        />
                      ))}
                    </div>
                  )}
                  {antecedentes.map((antecedente, posicion) => (
                    <p className="antecedente" key={antecedente.actorId ?? `observacion-${posicion}`}>
                      {antecedente.tipo === 'respuesta'
                        ? <>{nombreDeRol(antecedente.actorId)} respondió: {textoDeValor(puntoActual, antecedente.valor)}</>
                        : <>Antecedente compartido: hay una nota «No aplica» ({antecedente.nota}) que no se guardó con tu rol en este teléfono. No cuenta como tu respuesta.</>}
                    </p>
                  ))}
                  {noAplicaActual && (
                    <p className="aviso-campo" data-tono="pendiente">
                      Nota de «No aplica» guardada. El punto queda por decidir: el registro aún no acepta «No aplica» como respuesta y no cuenta como respondido.
                    </p>
                  )}
                  {faltaHallazgo && puedeRegistrar && (
                    <p className="aviso-campo">
                      <span>Falta registrar el hallazgo de este punto.</span>
                      <button type="button" className="enlace-accion" onClick={() => abrirHallazgo(puntoActual, null)}>Registrar hallazgo</button>
                    </p>
                  )}
                  {hallazgosDelPunto.map((hallazgo) => (
                    <p className="hallazgo-resumen" key={hallazgo.hallazgoId}>
                      {hallazgo.severidad === 'crítica' && <Icono nombre="critico" />}
                      <span>{textoHallazgo(hallazgo.severidad)} registrado en este punto</span>
                    </p>
                  ))}
                </>
              )}

              {vista === 'justificar' && (
                <div className="panel-campo">
                  <H3 ref={tituloPanel} tabIndex={-1}>Por qué no aplica</H3>
                  <p>Queda como observación del punto para quien verifique.</p>
                  <BorradorLocal guardadoEn={borradorGuardadoEn} />
                  <label className="campo-texto">
                    <span>Nota</span>
                    <textarea
                      ref={registrarCampo}
                      aria-invalid={campoInvalido || undefined}
                      aria-describedby={campoInvalido ? 'aviso-inspeccion' : undefined}
                      value={nota}
                      onChange={(evento) => {
                        setNota(evento.target.value);
                        limpiarErrorDeCampo();
                      }}
                      rows={3}
                      maxLength={1900}
                    />
                  </label>
                  <p className="aviso-campo" id="aviso-inspeccion" role="alert">{campoInvalido ? aviso : null}</p>
                  <div className="acciones">
                    <Tecla
                      principal
                      accion="Guardar observación"
                      consecuencia={nota.trim() ? 'Queda en este teléfono hasta tener red' : 'Escribe la nota para poder guardar'}
                      icono="telefono"
                      aria-disabled={guardando}
                      onClick={() => void guardarJustificacion()}
                    />
                    <Tecla accion="Volver al punto" onClick={volverAlPunto} />
                  </div>
                </div>
              )}

              {vista === 'hallazgo' && borrador && (
                <PanelHallazgo
                  nivel={nivel}
                  borrador={borrador}
                  critico={puntoActual.critico}
                  guardando={guardando}
                  onSeveridad={(severidad) => setBorrador({ ...borrador, severidad })}
                  onNota={(valor) => setBorrador({ ...borrador, nota: valor })}
                  onFoto={(archivo) => void tomarFoto(archivo)}
                  onGuardar={() => void guardarHallazgo()}
                  titulo={tituloPanel}
                  guardadoEn={borradorGuardadoEn}
                  onVolver={() => { soltarFoto(); setBorrador(null); volverAlPunto(); }}
                />
              )}
            </article>
            </ViewTransition>
          )}

          <Recibo asiento={reciboActual} />

          {vista === 'punto' && puntoActual && (
            <nav className="navegar-puntos" aria-label="Puntos de la lista de chequeo">
              <Tecla
                accion="Punto anterior"
                consecuencia={indice <= 0 ? 'Estás en el primer punto' : undefined}
                icono="atras"
                aria-disabled={indice <= 0}
                onClick={() => { if (indice > 0) irA(checklist[indice - 1]!.orden); }}
              />
              <Tecla
                principal={(respondido || noAplicaActual) && !faltaHallazgo}
                accion={indice + 1 < checklist.length ? 'Siguiente punto' : 'Terminar inspección'}
                consecuencia={indice + 1 < checklist.length ? `Punto ${indice + 2} de ${checklist.length}` : 'Ver el resumen de la inspección'}
                icono="siguiente"
                onClick={() => irA(checklist[indice + 1]?.orden ?? null)}
              />
            </nav>
          )}
        </>
      )}

      {alcance && (
        <Cola
          abierta={colaAbierta}
          onCambio={setColaAbierta}
          asientos={campo.diario}
          checklist={checklist}
          enLinea={enLinea}
          envio={envio}
          onReintentar={() => void enviar(alcance, true)}
        />
      )}
    </section>
  );
}

// Indicación expresa de que lo escrito solo está en este teléfono y aún no es una captura.
function BorradorLocal({ guardadoEn }: { guardadoEn: string | null }) {
  return (
    <p className="borrador-local" role="status">
      {guardadoEn && <>Borrador guardado en este teléfono · <span className="dato">{formatoHoraCorta(guardadoEn)}</span>. Aún no está en la cola.</>}
    </p>
  );
}

function nombreDeRol(actorId: string): string {
  return roles.find(({ id: rolId }) => rolId === actorId)?.nombre ?? actorId;
}

function textoDeValor(item: ItemChecklist, valor: unknown): string {
  const veredicto = veredictoDe(item, valor);
  const juicio = veredicto ? TEXTO_VEREDICTO[veredicto] : 'sin veredicto comprobable';
  if (typeof valor === 'number') return `${formatoMedida(valor)}${item.unidad ? ` ${item.unidad}` : ''} · ${juicio}`;
  return juicio;
}

// Unidad en el título de un punto de medida, «Nivel del agua en el pozo (cm)», salvo que el plan ya la nombre.
function unidadEnTitulo(item: ItemChecklist) {
  const unidad = item.unidad?.trim();
  if (item.tipoRespuesta !== 'medida' || !unidad || item.item.includes(`(${unidad})`)) return null;
  return <span className="punto-unidad"> ({unidad})</span>;
}

// Qué se espera: con un rango numérico del plan se lee «Se espera entre 30 y 50 cm».
function Criterio({ item }: { item: ItemChecklist }) {
  const criterio = criterioDelPunto(item);
  const limites = criterio.origen === 'rango_del_plan' ? limitesDe(item) : null;
  return (
    <p className="criterio" data-origen={criterio.origen}>
      <span className="criterio-rotulo">{limites ? 'Se espera' : criterio.origen === 'rango_del_plan' ? 'Rango del plan' : 'Criterio'}</span>
      <span className={criterio.origen === 'rango_del_plan' ? 'dato' : undefined}>
        {limites ? textoDelRango(limites, item.unidad) : criterio.texto}
      </span>
    </p>
  );
}

// Regla del instrumento: banda del plan y aguja de la medida; el juicio en texto va aparte (no solo color).
// Los números de `rangoDe` colocan la banda y la aguja; las marcas pintan las cadenas del plan de `limitesDe`.
function Regla({ item, valor }: { item: ItemChecklist; valor: number | null }) {
  const rango = rangoDe(item);
  const limites = limitesDe(item);
  if (!rango || !limites) return null;
  const margen = (rango.max - rango.min) / 2 || 1;
  const desde = rango.min - margen;
  const hasta = rango.max + margen;
  const posicion = (medida: number) => Math.min(100, Math.max(0, ((medida - desde) / (hasta - desde)) * 100));
  const juicio = valor === null ? undefined : evaluarMedida(item, valor);
  const unidad = item.unidad ? ` ${item.unidad}` : '';
  return (
    <div className="regla" aria-hidden="true" data-juicio={juicio}>
      <div className="regla-pista">
        <div className="regla-banda" style={{ insetInlineStart: `${posicion(rango.min)}%`, insetInlineEnd: `${100 - posicion(rango.max)}%` }} />
        <div className="regla-cursor" data-visible={valor === null ? undefined : ''} style={{ translate: `${valor === null ? posicion(rango.min) : posicion(valor)}% 0` }}>
          <span className="regla-aguja" />
        </div>
      </div>
      {/* Con medio rango de margen a cada lado, la banda va del 25 al 75 %: cada marca se centra en su mitad de la fila
          y, si no cabe, se parte dentro de ella sin pisar a la otra (P1-1 de r2, TMP-166). Un rango de un solo valor, una marca. */}
      <div className="regla-marcas" data-unica={rango.min === rango.max ? '' : undefined}>
        {rango.min === rango.max ? <span className="dato">{textoDelLimite(limites.max)}{unidad}</span> : <>
          <span className="dato">{textoDelLimite(limites.min)}</span>
          <span className="dato">{textoDelLimite(limites.max)}{unidad}</span>
        </>}
      </div>
    </div>
  );
}

function Recibo({ asiento }: { asiento: Asiento | null | undefined }) {
  return (
    <div className="recibo" data-recibido={asiento?.acuse ? '' : undefined} role="status">
      {asiento && <>{asiento.acuse ? (
        <p className="recibo-sello">
          <Icono nombre="recibido" />
          <strong>Recibido en el servidor</strong>
          <span className="dato">{formatoHora(asiento.acuse.sincronizadoEnServidor)} hora del servidor</span>
        </p>
      ) : (
        <p className="recibo-sello">
          <Icono nombre="telefono" />
          <strong>Guardado en este teléfono</strong>
        </p>
      )}
      <p className="recibo-detalle">
        <span className="dato">{codigoEvento(asiento.id)}</span>
        <span className="dato">{formatoHora(asiento.capturadoEnDispositivo)}</span>
        <span>hora del dispositivo</span>
      </p></>}
    </div>
  );
}

interface PropsHallazgo {
  nivel: 1 | 2;
  borrador: Borrador;
  critico: boolean;
  guardando: boolean;
  titulo: RefObject<HTMLHeadingElement | null>;
  guardadoEn: string | null;
  onSeveridad(severidad: Severidad): void;
  onNota(nota: string): void;
  onFoto(archivo: File | undefined): void;
  onGuardar(): void;
  onVolver(): void;
}

function PanelHallazgo({ nivel, borrador, critico, guardando, titulo, guardadoEn, onSeveridad, onNota, onFoto, onGuardar, onVolver }: PropsHallazgo) {
  const faltaFoto = critico && !borrador.foto;
  const entradaFoto = useRef<HTMLInputElement>(null);
  const H3 = nivel === 1 ? 'h3' : 'h4';
  return (
    <div className="panel-campo">
      <H3 ref={titulo} tabIndex={-1}>Hallazgo en este punto</H3>
      <p>Añade una foto y describe lo que encontraste.</p>
      <BorradorLocal guardadoEn={guardadoEn} />
      {borrador.severidadFija ? (
        <p className="severidad-fija">Severidad crítica: es un punto crítico del plan.</p>
      ) : (
        <div className="severidad">
          <span id="rotulo-severidad">Severidad</span>
          <RadioGroup
            aria-labelledby="rotulo-severidad"
            value={borrador.severidad}
            onValueChange={(valor) => {
              const elegida = SEVERIDADES.find((candidata) => candidata === valor);
              if (elegida) onSeveridad(elegida);
            }}
          >
            {SEVERIDADES.map((valor) => <Radio key={valor} value={valor}>{TEXTO_SEVERIDAD[valor]}</Radio>)}
          </RadioGroup>
        </div>
      )}
      <label className="tecla boton-foto" data-tiene-foto={borrador.foto ? '' : undefined}>
        <input
          ref={entradaFoto}
          aria-invalid={Boolean(faltaFoto && borrador.error) || undefined}
          aria-describedby={borrador.error ? 'aviso-foto-inspeccion' : undefined}
          type="file"
          accept="image/*"
          capture="environment"
          className="solo-lector"
          onChange={(evento) => {
            onFoto(evento.target.files?.[0]);
            evento.target.value = '';
          }}
        />
        <span className="tecla-icono"><Icono nombre="foto" /></span>
        <span className="tecla-rotulo">
          <span className="tecla-accion">{borrador.preparando ? 'Preparando foto…' : borrador.foto ? 'Tomar otra foto' : 'Tomar foto'}</span>
          <span className="tecla-consecuencia">Se comprime en el teléfono y se guarda con su huella</span>
        </span>
      </label>
      {borrador.foto && (
        <figure className="foto-previa">
          <img src={borrador.foto.url} alt="Foto del hallazgo recién tomada" width={borrador.foto.ancho} height={borrador.foto.alto} />
          <figcaption>
            <span className="dato">{borrador.foto.ancho} × {borrador.foto.alto} px · {Math.round(borrador.foto.bytes.size / 1024)} KB</span>
            <span className="dato">SHA-256 {borrador.foto.sha256.slice(0, 12)}…</span>
          </figcaption>
        </figure>
      )}
      <label className="campo-texto">
        <span>Nota (opcional)</span>
        <textarea value={borrador.nota} onChange={(evento) => onNota(evento.target.value)} rows={3} maxLength={2000} />
      </label>
      <p className="aviso-campo" id="aviso-foto-inspeccion" role="alert">{borrador.error}</p>
      <div className="acciones">
        <Tecla
          principal
          accion="Guardar hallazgo"
          consecuencia={faltaFoto ? 'Falta la foto del hallazgo crítico' : 'Queda en este teléfono hasta tener red'}
          icono="telefono"
          aria-disabled={guardando || borrador.preparando}
          onClick={() => {
            onGuardar();
            if (faltaFoto && !guardando && !borrador.preparando) entradaFoto.current?.focus();
          }}
        />
        <Tecla accion="Volver al punto" consecuencia="Descarta el borrador de este hallazgo" onClick={onVolver} />
      </div>
    </div>
  );
}

interface PropsResumen {
  nivel: 1 | 2;
  /** Dentro de la ficha la entrega está en la misma pantalla: se va a su sección en vez de cambiar de ruta. */
  alVerEntrega?: () => void;
  total: number;
  respondidos: number;
  noAplica: number;
  criticos: number;
  intervencionId: string;
  titulo: RefObject<HTMLHeadingElement | null>;
  onRevisar(): void;
  onPendiente: (() => void) | null;
}

function Resumen({ nivel, alVerEntrega, total, respondidos, noAplica, criticos, intervencionId, titulo, onRevisar, onPendiente }: PropsResumen) {
  const completa = respondidos === total;
  const H2 = nivel === 1 ? 'h2' : 'h3';
  const verEntrega = (
    <>
      <span className="tecla-icono"><Icono nombre="siguiente" /></span>
      <span className="tecla-rotulo">
        <span className="tecla-accion">Ver entrega de vía</span>
        {/* El resumen ya da la consecuencia del crítico: el botón se rotula por su destino (OF-FICHA r2, P2-4). */}
        <span className="tecla-consecuencia">{criticos > 0 ? 'Compuerta y evidencia del hallazgo' : 'Sigue la cadena de entrega'}</span>
      </span>
    </>
  );
  return (
    <article className="punto resumen" aria-labelledby="titulo-resumen">
      <H2 id="titulo-resumen" ref={titulo} tabIndex={-1}>{completa ? 'Inspección guardada' : 'Inspección sin terminar'}</H2>
      {/* Con varios críticos, su número va en el progreso; la consecuencia, con la fórmula única, debajo (FICHA-ADJ r3). */}
      <p>{respondidos} de {total} {total === 1 ? 'punto' : 'puntos'}{criticos === 0 ? ', sin hallazgos críticos.'
        : criticos === 1 ? '.' : `, ${criticos} hallazgos críticos.`}</p>
      {/* Una sola fórmula en toda la app (OF-FICHA r2, P2-4): la consecuencia va aquí y solo aquí. */}
      {criticos > 0 && <p>{CONSECUENCIA_CRITICO}</p>}
      {noAplica > 0 && (
        <p>
          {noAplica} {noAplica === 1 ? 'punto con «No aplica» queda' : 'puntos con «No aplica» quedan'} por decidir: el registro todavía no los acepta como respuesta.
        </p>
      )}
      <div className="acciones">
        {onPendiente ? (
          <Tecla principal accion="Responder lo que falta" icono="siguiente" onClick={onPendiente} />
        ) : alVerEntrega ? (
          <button type="button" className="tecla tecla-principal" onClick={alVerEntrega}>{verEntrega}</button>
        ) : (
          <Link className="tecla tecla-principal" to={`/entrega/${encodeURIComponent(intervencionId)}`}>{verEntrega}</Link>
        )}
        <Tecla accion="Revisar puntos" onClick={onRevisar} />
      </div>
    </article>
  );
}
