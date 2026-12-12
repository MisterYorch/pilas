import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useRolSimulado } from '../../carcasa/rol-simulado';
import { obtenerAlcance } from '../../datos/outbox';
import { Aviso, Boton, Tarjeta, Volver } from '../../ui';
import { consultaDeNoche, consultarAlta, obtenerCatalogo } from './cliente';
import { Formulario } from './Formulario';
import './alta.css';

type Catalogo = Awaited<ReturnType<typeof obtenerCatalogo>>;

function Alta() {
  const [lectura, setLectura] = useState<Catalogo | string>();
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    const peticion = new AbortController();
    void obtenerCatalogo(peticion.signal).then(
      (datos) => { if (!peticion.signal.aborted) setLectura(datos); },
      (error: unknown) => {
        if (!peticion.signal.aborted) setLectura(error instanceof Error && error.name !== 'ZodError'
          ? error.message : 'No se pudo leer el catálogo de planificación.');
      },
    );
    return () => peticion.abort();
  }, [intento]);

  if (!lectura) return <p role="status">Cargando zonas y actividades…</p>;
  if (typeof lectura === 'string') {
    return (
      <Aviso titulo={lectura} tono="bloqueado" urgente
        accion={<Boton onClick={() => { setLectura(undefined); setIntento((numero) => numero + 1); }}>Reintentar</Boton>} />
    );
  }
  if (lectura.catalogo.zonas.length === 0) {
    return <Aviso titulo="El catálogo está vacío." tono="pendiente">Importa un Excel con las zonas para poder planificar.</Aviso>;
  }
  return <Formulario datos={lectura} />;
}

function Pendiente({ id }: { id: string }) {
  const navegar = useNavigate();
  const [lectura, setLectura] = useState<Awaited<ReturnType<typeof consultarAlta>>>();

  useEffect(() => {
    let activo = true;
    let siguiente = 0;
    let intervalo = 650;
    const alcance = obtenerAlcance('supervisor');

    async function revisar() {
      try {
        const resultado = await consultarAlta(await alcance, id);
        if (!activo) return;
        if (resultado.estado === 'confirmada') {
          navegar(resultado.ruta, { replace: true, state: { altaConfirmada: true } });
          return;
        }
        setLectura(resultado);
        if (resultado.estado === 'pendiente') {
          siguiente = window.setTimeout(() => { void revisar(); }, intervalo);
          intervalo = Math.min(intervalo * 2, 5_000);
        }
      } catch {
        if (activo) setLectura({ estado: 'ausente' });
      }
    }
    void revisar();
    return () => { activo = false; window.clearTimeout(siguiente); };
  }, [id, navegar]);

  if (!lectura || lectura.estado === 'confirmada') return <p role="status">Abriendo el trabajo…</p>;
  if (lectura.estado === 'ausente') {
    return <Aviso titulo="Este trabajo no está disponible en la sesión actual." tono="pendiente" />;
  }
  const { plan } = lectura;
  return (
    <Tarjeta como="article" className="alta-pendiente">
      <h2>{plan.descripcion}</h2>
      <p>{plan.empresa} · {plan.zona}</p>
      <p>Responsable: {plan.responsable}</p>
      {lectura.estado === 'revision' ? (
        <Aviso titulo="El registro requiere revisión." tono="bloqueado" urgente>
          Abre Sincronización para consultar el motivo.
        </Aviso>
      ) : (
        <Aviso titulo="En cola en este dispositivo" tono="pendiente">
          La ficha se abrirá cuando el servidor confirme el trabajo.
        </Aviso>
      )}
      <Link className="alta-enlace" to={`/trabajos?${consultaDeNoche(plan.inicio)}`}>Ver la noche en Trabajos</Link>
    </Tarjeta>
  );
}

export default function PantallaAlta() {
  const rol = useRolSimulado();
  const { state } = useLocation();
  const [consulta] = useSearchParams();
  const pendiente = consulta.get('pendiente');
  const titulo = useRef<HTMLHeadingElement>(null);
  const desdeImportar = state?.desdeImportar === true;

  useEffect(() => {
    if (pendiente && rol === 'supervisor') titulo.current?.focus();
  }, [pendiente, rol]);

  return (
    <section className="pantalla alta">
      <Volver to={desdeImportar ? '/importar' : '/trabajos'}>{desdeImportar ? 'Volver a Importar' : 'Volver a Trabajos'}</Volver>
      <header className="alta-encabezado">
        <h1 id="alta-titulo" ref={titulo} tabIndex={-1}>{pendiente ? 'Trabajo guardado' : 'Nuevo trabajo'}</h1>
      </header>
      {rol !== 'supervisor' ? <p>Selecciona el rol Supervisor para dar de alta un trabajo.</p>
        : pendiente ? <Pendiente key={pendiente} id={pendiente} /> : <Alta />}
    </section>
  );
}
