import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox';
import { Input } from '@ui-sdk/react/input';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Boton } from '../../ui/Boton';
import { IconoVisto } from '../../ui/iconos';
import type { ConexionIA, CredencialIA, LlamadaIA, SugerenciaIA } from '../../../../../packages/dominio/src/ia/contrato.js';
import type { SesionV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import { claveDeSesionIA, pedirIA, usarLecturaIA, usarSesionIA } from './datos';
import { Instrucciones } from './Instrucciones';
import './conectar-ia.css';

const horas = new Intl.DateTimeFormat('es-EC', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Guayaquil' });
const hora = (fecha: string) => horas.format(new Date(fecha));

const rotulosHerramientas: Record<string, string> = {
  listar_trabajos: 'Listar trabajos', ver_trabajo: 'Ver un trabajo', listar_choques: 'Consultar choques',
  que_revisar_primero: 'Qué revisar primero', cumplimiento: 'Consultar cumplimiento', fallas_repetidas: 'Consultar fallas repetidas',
  proponer_prioridad: 'Sugerir una prioridad', proponer_nota: 'Sugerir una nota', herramienta_desconocida: 'Herramienta desconocida',
};
const resultados = { aceptado: 'Completada', denegado: 'Rechazada', fallido: 'Falló' };
const motivosLlamada: Record<string, string> = {
  PROPUESTAS_NO_PERMITIDAS: 'Clave de solo lectura',
  ACCION_NO_PERMITIDA: 'El rol no tiene permiso',
  LIMITE_LLAMADAS: 'Límite de llamadas alcanzado',
  PARAMETROS_INVALIDOS: 'Revisar los datos de consulta',
  CHOQUE_NO_VIGENTE: 'El choque cambió',
};
const revisarEstados = { pendiente: 'Pendiente de revisión', aceptada: 'Aceptada', descartada: 'Descartada' };
type Decision = 'aceptada' | 'descartada';

function Llamada({ llamada }: { llamada: LlamadaIA }) {
  return (
    <li>
      <div className="ia-fila">
        <strong>{rotulosHerramientas[llamada.herramienta] ?? llamada.herramienta}</strong>
        <span className="ia-estado" data-estado={llamada.resultado}>{resultados[llamada.resultado]}</span>
      </div>
      <p className="ia-meta">{llamada.actor} · <time dateTime={llamada.hora}>{hora(llamada.hora)}</time></p>
      <p className="ia-meta">{llamada.parametros}{llamada.codigo && motivosLlamada[llamada.codigo] ? ` · ${motivosLlamada[llamada.codigo]}` : ''}</p>
    </li>
  );
}

function Propuesta({ sugerencia, puedeRevisar, ocupada, revisar }: {
  sugerencia: SugerenciaIA; puedeRevisar: boolean; ocupada: boolean;
  revisar: (id: string, decision: Decision) => void;
}) {
  const { id, tipo, trabajoId, estado, trabajo, texto, actor, creadaEn, revisadaPor, otrosTrabajos } = sugerencia;
  return (
    <li>
      <div className="ia-fila">
        <strong>{tipo === 'prioridad' ? 'Prioridad sugerida' : 'Nota sugerida'}</strong>
        <span className="ia-estado" data-estado={estado}>{revisarEstados[estado]}</span>
      </div>
      <p className="ia-meta">{actor} · <time dateTime={creadaEn}>{hora(creadaEn)}</time></p>
      <p>
        {tipo === 'prioridad' ? 'Revisar primero ' : 'Trabajo '}
        <Link to={`/trabajo/${encodeURIComponent(trabajoId)}`}>{trabajo}</Link>
      </p>
      {otrosTrabajos.length > 0 && <p className="ia-meta">En choque con {otrosTrabajos.map(({ titulo }) => titulo).join(', ')}</p>}
      <p className="ia-texto-propuesta">{texto}</p>
      {puedeRevisar && estado === 'pendiente' ? (
        <div className="ia-acciones">
          <Boton disabled={ocupada} onClick={() => revisar(id, 'aceptada')}>Aceptar</Boton>
          <Boton variante="fantasma" disabled={ocupada} onClick={() => revisar(id, 'descartada')}>Descartar</Boton>
        </div>
      ) : estado === 'pendiente' ? <p className="ia-meta">La revisa un Supervisor.</p> : (
        <p className="ia-meta">{revisarEstados[estado]} por {revisadaPor}.</p>
      )}
    </li>
  );
}

function Panel({ sesion, alNoDisponible }: { sesion: SesionV2; alNoDisponible: () => void }) {
  const { datos, fallo, noDisponible, refrescar } = usarLecturaIA<ConexionIA>(sesion, '');
  useEffect(() => { if (noDisponible) alNoDisponible(); }, [noDisponible, alNoDisponible]);
  const [nombre, cambiarNombre] = useState('');
  const [permitePropuestas, cambiarPermiso] = useState(false);
  const [nueva, setNueva] = useState<{ token: string; credencial: CredencialIA }>();
  const [ocupada, setOcupada] = useState(false);
  const [estado, setEstado] = useState('');
  const [error, setError] = useState('');
  const aviso = useRef<HTMLParagraphElement>(null);
  const tokenRef = useRef<HTMLInputElement>(null);
  const direccionRef = useRef<HTMLInputElement>(null);
  const direccion = new URL('/api/mcp', window.location.origin).href;
  const origen = window.location.origin;

  function informar(mensaje: string, enfocar = true) {
    setEstado(mensaje);
    if (enfocar) aviso.current?.focus();
  }

  async function actuar(operacion: () => Promise<void>) {
    if (ocupada) return;
    setOcupada(true);
    setError('');
    setEstado('');
    try {
      await operacion();
      refrescar();
    } catch (causa) {
      setError(causa instanceof Error && causa.name === 'Error' ? causa.message : 'Se perdió la conexión con Pilas. Intenta de nuevo.');
    } finally {
      setOcupada(false);
    }
  }

  function crear(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    void actuar(async () => {
      const creada = await pedirIA<{ token: string; credencial: CredencialIA }>(sesion, '/credenciales', {
        method: 'POST', body: JSON.stringify({ nombre, permitePropuestas }),
      });
      setNueva(creada);
      cambiarNombre('');
      cambiarPermiso(false);
      informar('Clave creada. Cópiala para configurar el asistente.');
    });
  }

  function revocar(id: string) {
    void actuar(async () => {
      await pedirIA<void>(sesion, `/credenciales/${id}`, { method: 'DELETE' });
      if (nueva?.credencial.id === id) setNueva(undefined);
      informar('Clave revocada. El asistente perdió el acceso con esa clave.');
    });
  }

  function revisar(id: string, decision: Decision) {
    void actuar(async () => {
      await pedirIA(sesion, `/sugerencias/${id}/revision`, { method: 'POST', body: JSON.stringify({ decision }) });
      informar(decision === 'aceptada' ? 'Sugerencia aceptada y anotada en el trabajo.' : 'Sugerencia descartada.');
    });
  }

  async function copiar(campo: HTMLInputElement | null, mensaje: string) {
    if (!campo) return;
    try {
      await navigator.clipboard.writeText(campo.value);
      informar(mensaje);
    } catch {
      campo.select();
      setEstado('Texto seleccionado. Pulsa Ctrl+C o Cmd+C para copiarlo.');
    }
  }

  if (noDisponible) {
    return (
      <p role="status" className="ia-no-disponible">
        La API no está disponible en esta instalación. Solo se ofrece en instalaciones con cuentas de acceso.
      </p>
    );
  }

  const pendientes = datos?.sugerencias.filter(({ estado }) => estado === 'pendiente');
  const revisadas = datos?.sugerencias.filter(({ estado }) => estado !== 'pendiente');

  return (
    <>
      {!sesion.cuenta && <p className="ia-meta">En el modo de ensayo, la clave pertenece al rol simulado de la sesión.</p>}
      <p className="ia-aviso" role="status" tabIndex={-1} ref={aviso}>{estado}</p>
      {(error || fallo) && <p role="alert" className="ia-error">{error || fallo}</p>}
      <div className="ia-paneles">
        <section className="ia-panel ia-acceso" aria-labelledby="ia-acceso">
          <h2 id="ia-acceso">Acceso del asistente</h2>
          <div className="ia-campo-doble">
            <Field className="ia-campo">
              <FieldLabel>Dirección del servidor</FieldLabel>
              <Input readOnly ref={direccionRef} value={direccion} className="ia-input ia-codigo" />
            </Field>
            <Boton onClick={() => void copiar(direccionRef.current, 'Dirección copiada.')}>Copiar dirección</Boton>
          </div>
          <p className="ia-meta ia-rest">Los agentes entran por MCP con su clave. Contrato OpenAPI: {origen}/api/v2/ia/openapi.json</p>
          <form className="ia-formulario" onSubmit={crear}>
            <Field className="ia-campo">
              <FieldLabel>Nombre de la clave</FieldLabel>
              <Input required maxLength={60} placeholder="IA de Gerencia" value={nombre} onValueChange={cambiarNombre} className="ia-input" />
            </Field>
            <label className="ia-permiso">
              <Checkbox checked={permitePropuestas} onCheckedChange={(valor) => cambiarPermiso(valor === true)} className="ia-checkbox">
                <CheckboxIndicator><IconoVisto tamano={16} /></CheckboxIndicator>
              </Checkbox>
              <span>Permitir que el asistente envíe sugerencias</span>
            </label>
            <Boton type="submit" variante="principal" disabled={ocupada || !nombre.trim()}>Crear clave</Boton>
          </form>
          {nueva && (
            <div className="ia-clave-nueva">
              <p>Copia esta clave ahora. Pilas solo la muestra una vez.</p>
              <Field className="ia-campo">
                <FieldLabel>Clave del asistente</FieldLabel>
                <Input readOnly ref={tokenRef} value={nueva.token} autoComplete="off" spellCheck={false} className="ia-input ia-codigo" />
              </Field>
              <div className="ia-acciones">
                <Boton onClick={() => void copiar(tokenRef.current, 'Clave copiada.')}>Copiar clave</Boton>
                <Boton variante="fantasma" onClick={() => { setNueva(undefined); informar('Clave oculta.'); }}>Ocultar clave</Boton>
              </div>
              <Instrucciones mcp={direccion} clave={nueva.token} permiteSugerir={nueva.credencial.permitePropuestas} rol={sesion.actor.rol} informar={informar} />
            </div>
          )}
          <h3>Claves activas</h3>
          {datos?.credenciales.length ? (
            <ul className="ia-lista">
              {datos.credenciales.map((credencial) => (
                <li key={credencial.id} className="ia-fila">
                  <div>
                    <strong id={`ia-clave-${credencial.id}`}>{credencial.nombre}</strong>
                    <p className="ia-meta">{credencial.permitePropuestas ? 'Lectura y sugerencias' : 'Solo lectura'} · {hora(credencial.creadaEn)}</p>
                  </div>
                  <Boton variante="fantasma" disabled={ocupada} aria-describedby={`ia-clave-${credencial.id}`}
                      onClick={() => revocar(credencial.id)}>Revocar</Boton>
                </li>
              ))}
            </ul>
          ) : <p className="ia-meta">{datos ? 'No hay claves activas en esta sesión.' : 'Cargando claves…'}</p>}
        </section>

        <div className="ia-columna ia-actividad">
          <section className="ia-panel" aria-labelledby="ia-pendientes">
            <h2 id="ia-pendientes">Sugerencias pendientes</h2>
            <p>Al aceptar una sugerencia, Pilas deja una nota con tu decisión en el trabajo.</p>
            {pendientes?.length ? <ul className="ia-lista">
              {pendientes.map((sugerencia) => <Propuesta key={sugerencia.id} sugerencia={sugerencia}
                puedeRevisar={sugerencia.tipo === 'nota' || sesion.actor.rol === 'supervisor'} ocupada={ocupada} revisar={revisar} />)}
            </ul> : <p className="ia-meta">{datos ? 'Todavía no hay sugerencias por revisar.' : 'Cargando sugerencias…'}</p>}
            {!!revisadas?.length && (
              <details>
                <summary>Sugerencias revisadas ({revisadas.length})</summary>
                <ul className="ia-lista">
                  {revisadas.map((sugerencia) => <Propuesta key={sugerencia.id} sugerencia={sugerencia}
                    puedeRevisar={false} ocupada={ocupada} revisar={revisar} />)}
                </ul>
              </details>
            )}
          </section>
          <section className="ia-panel" aria-labelledby="ia-llamadas">
            <h2 id="ia-llamadas">Últimas llamadas</h2>
            <p className="ia-meta">{fallo ? 'Actualización interrumpida.' : 'Se actualizan cada 3 segundos.'}</p>
            {datos?.llamadas.length ? <ul className="ia-lista ia-llamadas">
              {datos.llamadas.slice(0, 5).map((llamada) => <Llamada key={llamada.id} llamada={llamada} />)}
            </ul> : <p className="ia-meta">{datos ? 'Aún no hay llamadas. Conecta el asistente y pídele que consulte un trabajo.' : 'Cargando llamadas…'}</p>}
            {datos && datos.llamadas.length > 5 && <details>
              <summary>Llamadas anteriores ({datos.llamadas.length - 5})</summary>
              <ul className="ia-lista">
                {datos.llamadas.slice(5).map((llamada) => <Llamada key={llamada.id} llamada={llamada} />)}
              </ul>
            </details>}
          </section>
        </div>
        {datos && <section className="ia-panel ia-herramientas" aria-labelledby="ia-herramientas">
          <h2 id="ia-herramientas">Herramientas disponibles</h2>
          <ul className="ia-lista">
            {datos.herramientas.map(({ nombre, descripcion, propuesta }) => (
              <li key={nombre}>
                <div className="ia-fila">
                  <strong>{rotulosHerramientas[nombre] ?? nombre}</strong>
                  <span className="ia-estado">{propuesta ? 'Sugerencia' : 'Consulta'}</span>
                </div>
                <code>{nombre}</code>
                <p className="ia-meta">{descripcion}</p>
              </li>
            ))}
          </ul>
        </section>}
      </div>
    </>
  );
}

export default function ConectarIA() {
  const sesion = usarSesionIA();
  const [noDisponible, setNoDisponible] = useState(false);
  const marcarNoDisponible = useCallback(() => setNoDisponible(true), []);
  return (
    <section className="pantalla ia-conexion">
      <header className="ia-cabecera">
        <h1>API</h1>
        {!noDisponible && <p>Crea una clave para que un agente (Deska, Claude, Codex) use Pilas por MCP; el contrato está en OpenAPI en <code>/api/v2/ia/openapi.json</code>. Las sugerencias quedan pendientes hasta que una persona las revise.</p>}
        {sesion?.cuenta && <p className="ia-meta">Las claves de esta pantalla pertenecen a la cuenta {sesion.cuenta.usuario}.</p>}
      </header>
      {sesion ? <Panel key={claveDeSesionIA(sesion)} sesion={sesion} alNoDisponible={marcarNoDisponible} /> : <p role="status">Conectando con la sesión de Pilas…</p>}
    </section>
  );
}
