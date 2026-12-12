import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useOutletContext, useSearchParams } from 'react-router';
import { Button } from '@ui-sdk/react/button';
import {
  ConsultaTrabajosSchema, type ColaTrabajos, type Trabajo,
} from '../../../../../packages/dominio/src/sincronizacion/trabajos.js';
import { nocheActual } from './vista.js';
import type { EstadoDesdeTurno } from '../../carcasa/rutas.js';
import { usarMovimientoReducido } from '../../carcasa/movimiento.js';
import { useRolSimulado, useSesionSimulada, type RolSimulado } from '../../carcasa/rol-simulado.js';
import { useTurno } from './consulta.js';
import sprite from '../../../../../docs/diseno/iconos/sprite.svg?url';
import './trabajos.css';

type Estado = ColaTrabajos['grupos'][number]['estado'];

const estados: Record<Estado, string> = {
  planificada: 'Planificados', en_curso: 'En curso', entregada: 'Entregados', recibida: 'Recibidos',
  verificada: 'Verificados', aprobada: 'Aprobados', cancelada: 'Cancelados',
};
const iconosEstado = {
  planificada: 'pendiente', en_curso: 'herramienta', entregada: 'entregar', recibida: 'recibir',
  verificada: 'verificar', aprobada: 'aprobado', cancelada: 'bloqueado',
} as const satisfies Record<Estado, string>;

function IconoEstado({ nombre }: { nombre: (typeof iconosEstado)[Estado] | 'critico' | 'hallazgo' }) {
  return (
    <svg className="trabajos-icono" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" focusable="false">
      <use href={`${sprite}#i-${nombre}`} />
    </svg>
  );
}

const subtitulos = {
  supervisor: 'Avance de los trabajos por empresa y sistema.',
  mantenedor: 'Inicia el trabajo, completa la lista de chequeo y registra la entrega.',
  operador: 'Revisa las entregas por recibir y el avance de los demás trabajos.'
} satisfies Record<RolSimulado, string>;

const fechaLarga = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeZone: 'America/Guayaquil' });

function nombreGrupo(estado: Estado, rol: RolSimulado) {
  return rol === 'operador' && estado === 'entregada' ? 'Por recibir' : estados[estado];
}

function notaTrabajo(trabajo: Trabajo, estado: Estado, rol: RolSimulado): string | null {
  if (estado === 'entregada' && rol !== 'mantenedor') {
    return trabajo.criticosAbiertos > 0 ? 'Recepción bloqueada por hallazgos críticos' : 'Recepción pendiente';
  }
  if (trabajo.checklistPendiente) {
    const total = trabajo.checklistPendiente;
    return total === 1 ? 'Falta 1 punto de la lista de chequeo' : `Faltan ${total} puntos de la lista de chequeo`;
  }
  if (rol === 'supervisor') {
    switch (estado) {
      case 'en_curso': return 'Entrega pendiente';
      case 'recibida': return 'Verificación pendiente';
      case 'verificada': return 'Aprobación pendiente';
    }
  }
  return null;
}

function AccionTrabajo({
  trabajo, estado, rol, disponible, principal, iniciar,
}: {
  trabajo: Trabajo; estado: Estado; rol: RolSimulado; disponible: boolean; principal: boolean;
  iniciar: (trabajo: Trabajo) => Promise<void>;
}) {
  const ubicacion = useLocation();
  const clase = `trabajos-control${principal ? ' trabajos-control-principal' : ''}`;
  if (rol === 'mantenedor' && estado === 'planificada') {
    return <Button className={clase} disabled={!disponible} focusableWhenDisabled
      aria-label={`Iniciar ${trabajo.referencia}`} aria-describedby={disponible ? undefined : 'trabajos-aviso'}
      onClick={() => iniciar(trabajo)}
      pendingAnnouncement="Registrando inicio">
      <span data-show="idle">Iniciar</span><span data-show="pending">Iniciando…</span>
    </Button>;
  }
  const continuable = rol === 'mantenedor' && estado === 'en_curso';
  const listaPendiente = continuable && Boolean(trabajo.checklistPendiente);
  const texto = rol === 'operador' && estado === 'entregada' ? 'Revisar recepción' : !continuable ? 'Ver custodia'
    : listaPendiente ? 'Continuar lista de chequeo' : 'Entregar';
  const estadoDetalle: EstadoDesdeTurno = { volverATurno: { clave: ubicacion.key, trabajo: trabajo.id } };
  return <Link className={clase} to={`/${listaPendiente ? 'inspeccion' : 'entrega'}/${trabajo.id}`} state={estadoDetalle}
    aria-label={`${texto}: ${trabajo.referencia}`}>{texto}</Link>;
}

function Fila({
  trabajo, estado, rol, disponible, principal, iniciar, movido, alTerminarMovimiento,
}: Parameters<typeof AccionTrabajo>[0] & { movido: boolean; alTerminarMovimiento: (id: string) => void }) {
  const nota = notaTrabajo(trabajo, estado, rol);
  const via = trabajo.via === 'ambas' ? 'Ambas vías' : trabajo.via ? `Vía ${trabajo.via}` : 'Vía: dato pendiente';
  return (
    <li className="trabajos-fila" id={`trabajo-${trabajo.id}`} data-trabajo data-movido={movido ? '' : undefined}
      onAnimationEnd={(evento) => { if (evento.target === evento.currentTarget) alTerminarMovimiento(trabajo.id); }}>
      <div className="trabajos-horario">
        {trabajo.hora
          ? <time dateTime={`${trabajo.fecha}T${trabajo.hora}:00-05:00`}>{trabajo.hora}</time>
          : <span>Hora no consta</span>}
        <span>{via}</span>
      </div>
      <div className="trabajos-datos">
        <div className="trabajos-referencia">{trabajo.referencia} <span>· {trabajo.zona}</span></div>
        <h3 tabIndex={-1}>{trabajo.descripcion}</h3>
        <p>{trabajo.empresa} · {trabajo.sistema ?? 'Sistema: dato pendiente'} · Confianza {trabajo.confianza ?? 'pendiente'}</p>
        {nota && <p className="trabajos-nota">
          {estado === 'entregada' && trabajo.criticosAbiertos > 0 && <IconoEstado nombre="bloqueado" />}{nota}
        </p>}
        {rol === 'supervisor' && trabajo.hallazgosAbiertos > 0 && (
          <p className="trabajos-hallazgos">
            <IconoEstado nombre={trabajo.criticosAbiertos ? 'critico' : 'hallazgo'} />
            {trabajo.hallazgosAbiertos === 1 ? '1 hallazgo abierto' : `${trabajo.hallazgosAbiertos} hallazgos abiertos`}
            {trabajo.criticosAbiertos > 0 && ` · ${trabajo.criticosAbiertos} de severidad crítica`}
          </p>
        )}
      </div>
      <AccionTrabajo trabajo={trabajo} estado={estado} rol={rol} disponible={disponible} principal={principal} iniciar={iniciar} />
    </li>
  );
}

function Selector({
  nombre, valor, opciones, defecto, cambiar,
}: {
  nombre: string; valor: string; opciones: string[]; defecto: string; cambiar: (valor: string) => void;
}) {
  const id = useId();
  return (
    <div className="trabajos-campo">
      <label htmlFor={id}>{nombre}</label>
      <select id={id} value={valor} onChange={(evento) => cambiar(evento.target.value)}>
        <option value="">{defecto}</option>
        {opciones.map((opcion) => <option key={opcion} value={opcion}>{opcion}</option>)}
      </select>
    </div>
  );
}

function Cola({
  noche, rol, seleccionar, focoTurno,
}: { noche: string; rol: RolSimulado; seleccionar: (noche: string) => void; focoTurno?: string }) {
  const { cola, movidos, olvidarMovido, enLinea, fallo, mensaje, actualizar, iniciar } = useTurno(noche, rol, usarMovimientoReducido());
  const [parametros, cambiarParametros] = useSearchParams();
  const empresa = rol === 'supervisor' ? parametros.get('empresa') ?? '' : '';
  const sistema = rol === 'supervisor' ? parametros.get('sistema') ?? '' : '';
  const [fecha, setFecha] = useState(noche);
  const focoRestaurado = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!focoTurno) focoRestaurado.current = undefined;
    if (!focoTurno || focoTurno === focoRestaurado.current || (!cola && enLinea && !fallo)) return;
    const cuadro = requestAnimationFrame(() => {
      // La carcasa enfoca main al navegar. Espera ese paso y respeta cualquier foco de teclado posterior.
      focoRestaurado.current = focoTurno;
      if (document.activeElement !== document.body && document.activeElement !== document.getElementById('contenido')) return;
      const fila = document.getElementById(`trabajo-${focoTurno}`);
      const destino = fila?.querySelector<HTMLElement>('.trabajos-control') ?? document.getElementById('trabajos-titulo');
      destino?.focus();
    });
    return () => cancelAnimationFrame(cuadro);
  }, [cola, enLinea, fallo, focoTurno]);

  function filtrar(clave: 'empresa' | 'sistema', valor: string) {
    const nuevos = new URLSearchParams(parametros);
    if (valor) nuevos.set(clave, valor);
    else nuevos.delete(clave);
    cambiarParametros(nuevos, { replace: true });
  }
  const todos = cola?.grupos.flatMap((grupo) => grupo.trabajos) ?? [];
  const opciones = (valores: string[]) => [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const sistemaDe = (trabajo: Trabajo) => trabajo.sistema ?? 'Sistema: dato pendiente';
  const visibles = cola?.grupos.map((grupo) => {
    const trabajos = grupo.trabajos.filter((trabajo) => (!empresa || empresa === trabajo.empresa) && (!sistema || sistema === sistemaDe(trabajo)));
    return { ...grupo, trabajos, total: trabajos.length };
  }) ?? [];
  const principal = rol === 'mantenedor'
    ? (visibles.find(({ estado }) => estado === 'en_curso')?.trabajos[0]
      ?? visibles.find(({ estado }) => estado === 'planificada')?.trabajos[0])?.id
    : undefined;
  const aviso = !enLinea ? cola ? 'Sin conexión. Se muestra la última consulta.' : 'Sin conexión. Conéctate para ver los trabajos.'
    : fallo ? cola ? `Datos sin actualizar. ${fallo}` : fallo : '';
  useEffect(() => {
    const foco = document.activeElement;
    if (!(foco instanceof HTMLElement) || !foco.closest('[data-trabajo]') || !foco.matches(':focus-visible')) return;
    // Los avisos pueden aparecer por encima del trabajo mientras su acción conserva el foco.
    foco.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [aviso, mensaje]);

  const resumen = visibles.map(({ estado, total }) => `${nombreGrupo(estado, rol)}: ${total}`).join('. ');
  const hayFilas = visibles.some(({ total }) => total > 0);
  const vacio = empresa || sistema ? 'Ningún trabajo coincide con los filtros.'
    : 'No hay trabajos para esta noche. Puedes consultar otra fecha.';

  const resultado = !cola ? 'Consultando los trabajos…' : hayFilas ? resumen : vacio;
  const mostrarResultado = !aviso && (!cola || !hayFilas);

  function consultarFecha(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (fecha === noche) void actualizar(true);
    else seleccionar(fecha);
  }

  return (
    <>
      <div className="trabajos-barra">
        <form className="trabajos-filtros" onSubmit={consultarFecha}>
          <label className="trabajos-campo">Noche del
            <input type="date" required value={fecha} onChange={(evento) => setFecha(evento.target.value)}
              aria-describedby="trabajos-ventana" />
          </label>
          <Button type="submit" className="trabajos-control">Ver noche</Button>
        </form>
        {rol === 'supervisor' && cola && (
          <div className="trabajos-filtros" role="group" aria-label="Filtrar trabajos">
            <Selector nombre="Empresa" valor={empresa} opciones={opciones([empresa, ...todos.map((trabajo) => trabajo.empresa)])}
              defecto="Todas" cambiar={(valor) => filtrar('empresa', valor)} />
            <Selector nombre="Sistema" valor={sistema} opciones={opciones([sistema, ...todos.map(sistemaDe)])}
              defecto="Todos" cambiar={(valor) => filtrar('sistema', valor)} />
          </div>
        )}
      </div>
      <div className="trabajos-ventana" id="trabajos-ventana">
        <strong>{fechaLarga.format(new Date(`${noche}T17:00:00.000Z`))}</strong>
        <span>Del mediodía al mediodía siguiente · Guayaquil</span>
      </div>
      <div role="status" id="trabajos-aviso" className={aviso ? 'trabajos-estado' : 'trabajos-solo-lectura'}>{aviso}</div>
      <div role="status" className={mensaje || mostrarResultado ? 'trabajos-estado' : 'trabajos-solo-lectura'}>
        {mensaje || (aviso ? '' : resultado)}
      </div>
      {enLinea && fallo && <Button className="trabajos-control" onClick={() => actualizar(true)}>Reintentar consulta</Button>}
      {cola && !hayFilas && (mensaje || aviso) && <p className="trabajos-estado">{vacio}</p>}
      <div className="trabajos-grupos">
        {visibles.map(({ estado, trabajos, total }) => (
          <section className="trabajos-grupo" key={estado} data-estado={estado} data-vacio={total === 0}
            aria-labelledby={`trabajos-${estado}`}>
            <h2 id={`trabajos-${estado}`} className="trabajos-grupo-titulo">
              <span><IconoEstado nombre={iconosEstado[estado]} />{nombreGrupo(estado, rol)}</span>{' '}
              <span className="trabajos-contador">{total}</span>
            </h2>
            {rol === 'operador' && estado === 'entregada' && total === 0 && <p>No hay vías por recibir en esta noche.</p>}
            {total > 0 && <ul className="trabajos-lista">{trabajos.map((trabajo) => (
              <Fila key={trabajo.id} trabajo={trabajo} estado={estado} rol={rol} iniciar={iniciar}
                disponible={enLinea && !fallo} principal={trabajo.id === principal} movido={movidos?.has(trabajo.id) ?? false}
                alTerminarMovimiento={olvidarMovido} />
            ))}</ul>}
          </section>
        ))}
      </div>
    </>
  );
}

export default function PantallaTrabajos() {
  const focoTurno = useOutletContext<string | undefined>();
  const rol = useRolSimulado();
  const [parametros, cambiar] = useSearchParams();
  const consulta = ConsultaTrabajosSchema.safeParse({ noche: parametros.get('noche'), rol });
  const [nocheEnCurso] = useState(() => nocheActual());
  const nocheDemo = useSesionSimulada()?.nocheDemo;
  const noche = consulta.success ? consulta.data.noche : nocheDemo ?? nocheEnCurso;
  return (
    <section className="pantalla trabajos" aria-labelledby="trabajos-titulo">
      <header className="trabajos-cabecera">
        <h1 id="trabajos-titulo" tabIndex={-1}>Mis trabajos</h1>
        <p>{subtitulos[rol]}</p>
      </header>
      <Cola key={`${noche}/${rol}`} noche={noche} rol={rol} focoTurno={focoTurno} seleccionar={(fecha) => {
        document.getElementById('trabajos-titulo')?.focus();
        // Conserva el resto de la URL: dentro del tablero, «Míos» vive en `seccion=mios` (ADR 0011).
        cambiar((previos) => {
          const siguientes = new URLSearchParams(previos);
          siguientes.set('noche', fecha);
          return siguientes;
        });
      }} />
    </section>
  );
}
