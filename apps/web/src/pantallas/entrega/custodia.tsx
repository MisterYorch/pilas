import { useEffect, useState, type ReactNode } from 'react';
import type { ActorEntrega, EventoCadena, EtapaEntrega, RolEntrega, EstadoEntrega } from '@compufest/dominio';
import type { VistaEntrega } from '../../../../../packages/dominio/src/entrega/contrato.js';
import { exigirRespuesta, rutaFoto } from './cliente';

const hora = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const fechaHora = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23',
});

export const nombreRol: Record<RolEntrega, string> = {
  mantenedor: 'Mantenedor', operador: 'Operador / PCC', supervisor: 'Supervisor',
};

function nombreFirmante({ id, rol }: ActorEntrega) {
  return rol === 'supervisor' && id === 'supervisor-revisor' ? 'Supervisor revisor' : nombreRol[rol];
}

export function Hora({ instante, fecha = false }: { instante: string | null | undefined; fecha?: boolean }) {
  return instante
    ? <time className="entrega-dato" dateTime={instante}>{(fecha ? fechaHora : hora).format(new Date(instante))}</time>
    : <>Hora no consta</>;
}

export function anclaHallazgo(id: string): string {
  return `hallazgo-${id}`;
}

const tramos: { paso: EtapaEntrega; nombre: string; estado: EstadoEntrega; rol: RolEntrega }[] = [
  { paso: 'entrega-registrada', nombre: 'Entrega', estado: 'entregada', rol: 'mantenedor' },
  { paso: 'recepcion-registrada', nombre: 'Recepción', estado: 'recibida', rol: 'operador' },
  { paso: 'verificacion-registrada', nombre: 'Verificación', estado: 'verificada', rol: 'supervisor' },
  { paso: 'aprobacion-registrada', nombre: 'Aprobación', estado: 'aprobada', rol: 'supervisor' },
];

export function Cadena({ vista, nivel = 1 }: { vista: VistaEntrega; nivel?: 1 | 2 }) {
  const H2 = nivel === 1 ? 'h2' : 'h3';
  const { estado, custodia, cancelacion } = vista.proyeccion;
  const [firmasAlAbrir] = useState(() => new Set(custodia.map(({ id }) => id)));
  const indiceActual = tramos.findIndex((tramo) => tramo.estado === estado);
  const siguiente = estado !== 'cancelada' ? tramos[indiceActual + 1] : undefined;
  return (
    <section aria-labelledby="titulo-cadena" className="entrega-cadena">
      <H2 id="titulo-cadena">Cadena de custodia</H2>
      {estado === 'en_curso' && <p className="entrega-secundario">Estado del trabajo <strong>En curso</strong></p>}
      {siguiente && <p className="entrega-secundario">Siguiente responsable <strong>{nombreRol[siguiente.rol]}</strong></p>}
      {cancelacion && <p>Trabajo cancelado. {cancelacion.datos.motivo} <Hora instante={cancelacion.sincronizadoEnServidor} /></p>}
      <ol className="entrega-riel">
        {tramos.map(({ paso, nombre, rol }, indice) => {
          const ultimo = [...custodia].reverse().find((evento) => evento.tipo === paso);
          const vigente = indice <= indiceActual;
          const proximo = paso === siguiente?.paso;
          return (
            <li key={paso} data-estado={vigente ? 'registrado' : proximo ? 'siguiente' : 'pendiente'} data-trazar={vigente && ultimo && !firmasAlAbrir.has(ultimo.id) ? '' : undefined}
              aria-current={proximo ? 'step' : undefined}>
              <div className="entrega-riel-titulo"><strong>{nombre}</strong><span>{vigente ? 'Registrada' : ultimo ? 'Requiere nueva firma' : 'Pendiente'}</span></div>
              <div className="entrega-secundario">{ultimo ? nombreFirmante(ultimo.actor) : nombreRol[rol]}</div>
              {ultimo && <div className="entrega-secundario"><Hora instante={ultimo.sincronizadoEnServidor} fecha /> · Confirmada en servidor</div>}
            </li>
          );
        })}
      </ol>
      {custodia.length > 0 && <details className="entrega-historial">
        <summary>Ver registro de firmas</summary>
        <ol>
          {custodia.map((evento) => (
            <li key={evento.id}>
              <strong>{tramos.find(({ paso }) => paso === evento.tipo)?.nombre}</strong> · {nombreFirmante(evento.actor)}
              <br />Servidor <Hora instante={evento.sincronizadoEnServidor} fecha />
              <br />Dispositivo <Hora instante={evento.capturadoEnDispositivo} fecha />
            </li>
          ))}
        </ol>
      </details>}
    </section>
  );
}

/**
 * Foto confirmada en el servidor. Una descarga fallida (ficha abierta desde la copia del teléfono, sin servidor) se
 * reintenta con la siguiente lectura. Un intento en curso termina aunque llegue otra lectura, y la foto ya cargada
 * se conserva durante el sondeo (FICHA-ADJ r5, P2-2).
 */
function Foto({
  ruta, cabeceras, descripcion, lectura,
}: { ruta: string; cabeceras: Record<string, string>; descripcion: string; lectura: string }) {
  const [resultado, setResultado] = useState<{ numero: number; url?: string }>();
  const [intento, setIntento] = useState({ lectura, numero: 0 });
  const actor = cabeceras['X-Actor-Id'];
  const servidor = cabeceras['X-Servidor-Id'];
  const permisos = cabeceras['X-Revision-Permisos'];
  if (intento.lectura !== lectura) {
    const fallida = resultado?.numero === intento.numero && !resultado.url;
    setIntento({ lectura, numero: intento.numero + (fallida ? 1 : 0) });
  }

  useEffect(() => {
    const abort = new AbortController();
    let enCurso = true;
    let url: string | undefined;
    const headers = actor && servidor && permisos
      ? { 'X-Actor-Id': actor, 'X-Servidor-Id': servidor, 'X-Revision-Permisos': permisos } : undefined;
    void fetch(ruta, { headers, signal: abort.signal })
      .then(exigirRespuesta)
      .then((respuesta) => respuesta.blob())
      .then((blob) => {
        enCurso = false;
        if (abort.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setResultado({ numero: intento.numero, url });
      }).catch(() => {
        enCurso = false;
        if (!abort.signal.aborted) setResultado({ numero: intento.numero });
      });
    return () => {
      if (enCurso) abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [ruta, actor, servidor, permisos, intento.numero]);

  if (!resultado) return <p className="entrega-foto-vacia">Cargando evidencia…</p>;
  return resultado.url
    ? <img src={resultado.url} width={768} height={512} alt={descripcion} decoding="async" />
    : <p className="entrega-foto-vacia">Evidencia no disponible</p>;
}

type EvidenciaEvento = EventoCadena<'hallazgo-registrado' | 'hallazgo-corregido'> | null;

/** Foto aún en la cola del teléfono (OF-FICHA, TMP-121): se ve con su aviso hasta que el servidor la confirma. */
export interface EvidenciaLocal { url: string; descripcion: string }

export function Evidencia({
  titulo, evento, vista, cabeceras, local, accion,
}: {
  titulo: string; evento: EvidenciaEvento; vista: VistaEntrega; cabeceras: Record<string, string>;
  local?: EvidenciaLocal; accion?: ReactNode;
}) {
  const fotos = evento?.datos.evidencias ?? [];
  const alcance = [vista.id, cabeceras['X-Actor-Id'], cabeceras['X-Servidor-Id'], cabeceras['X-Revision-Permisos']];
  return (
    <section className="entrega-evidencia" aria-label={titulo}>
      <h4>{titulo}</h4>
      {fotos.map((sha256, i) => vista.evidenciasDisponibles.includes(sha256) ? (
        <Foto key={JSON.stringify([...alcance, sha256])} ruta={rutaFoto(vista.id, sha256)} cabeceras={cabeceras} lectura={vista.consultadoEn}
          descripcion={`Foto ${i + 1}. ${evento?.datos.descripcion ?? titulo}`} />
      ) : <p className="entrega-foto-vacia" key={sha256}>Evidencia no disponible</p>)}
      {fotos.length === 0 && local && (
        <>
          {local.url ? <img src={local.url} width={768} height={512} alt={`Foto en cola. ${local.descripcion}`} decoding="async" /> : null}
          <p className="entrega-en-cola">En cola en este teléfono, sin subir</p>
        </>
      )}
      {fotos.length === 0 && !local && (accion
        ? <div className="entrega-foto-vacia entrega-foto-pide"><p>Evidencia pendiente</p>{accion}</div>
        : <p className="entrega-foto-vacia">Evidencia pendiente</p>)}
      {evento && <p className="entrega-secundario">{nombreRol[evento.actor.rol]} · <Hora instante={evento.sincronizadoEnServidor} fecha /></p>}
    </section>
  );
}

export function Reloj({ apertura, consultadoEn }: Pick<VistaEntrega, 'apertura' | 'consultadoEn'>) {
  const [ahora, setAhora] = useState(() => Date.parse(consultadoEn));
  useEffect(() => {
    if (!apertura) return;
    const horaServidor = Date.parse(consultadoEn);
    const recibida = performance.now();
    const hasta = Date.parse(apertura);
    const actualizar = () => {
      const instante = horaServidor + performance.now() - recibida;
      setAhora(instante);
      if (instante >= hasta) window.clearInterval(intervalo);
    };
    const intervalo = window.setInterval(actualizar, 1000);
    actualizar();
    return () => window.clearInterval(intervalo);
  }, [apertura, consultadoEn]);
  if (!apertura) return <div className="entrega-reloj"><strong>Apertura comercial</strong><span>Hora no consta</span></div>;

  const restante = Math.max(0, Math.ceil((Date.parse(apertura) - ahora) / 1000));
  const horas = Math.floor(restante / 3600);
  const minutos = Math.floor(restante / 60) % 60;
  const segundos = restante % 60;
  const duracion = horas > 0 ? `${horas} h ${minutos} min` : `${minutos} min ${segundos} s`;
  return (
    <div className="entrega-reloj">
      <strong className="entrega-reloj-cifras" role="timer" aria-label="Cuenta atrás para la apertura comercial">
        {restante > 0 ? <>Faltan <span className="entrega-dato">{duracion}</span></> : <>Apertura de las <Hora instante={apertura} /> ya pasó</>}
      </strong>
      {restante > 0 && <span>para la apertura de las <Hora instante={apertura} /></span>}
    </div>
  );
}
