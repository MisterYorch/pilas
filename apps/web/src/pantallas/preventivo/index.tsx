import { useEffect, useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { FechaPreventiva, PasoRecurrencia, RespuestaPreventivo, SemanaPreventiva } from '@compufest/dominio';
import { useRolSimulado } from '../../carcasa/rol-simulado';
import { MascotaAnimada } from '../../marca/MascotaAnimada';
import { RielesCompactos } from '../../marca/Rieles';
import { Boton, IconoAlerta, IconoInfo, Pastilla, Segmentado } from '../../ui';
import { consultarPreventivo, SEMANAS_PREVENTIVO, type SemanasPreventivo } from './cliente';
import './preventivo.css';

// TMP-153 · Plan preventivo: próximas fechas sugeridas a partir de las recurrencias del plan importado.
const ROTULO = 'Fechas sugeridas; la ventana la asigna el operador.';
const formato = new Intl.NumberFormat('es-EC');
const diaCorto = new Intl.DateTimeFormat('es-EC', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const diaConAnio = new Intl.DateTimeFormat('es-EC', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const opcionesSemanas = SEMANAS_PREVENTIVO.map((valor) => ({ valor, texto: `${valor} semanas` }));

const instante = (fecha: string) => new Date(`${fecha}T00:00:00Z`);
/** «jue 10 dic», con el año solo si cambia respecto al período. */
const dia = (fecha: string, anio: string) => (fecha.startsWith(anio) ? diaCorto : diaConAnio).formatToParts(instante(fecha))
  .filter(({ type }) => type !== 'literal').map(({ value }) => value.replace(/\.$/, '')).join(' ');
/** «10/12/2026»: la forma compacta, sin nombres que partir, para el Plan de menos de 16 rem. */
const diaNumerico = (fecha: string) => fecha.split('-').reverse().join('/');
const ultimoDia = (hasta: string) => new Date(Date.parse(`${hasta}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
// Espacio duro entre cifra y unidad: «30 días» y «7 h» nunca se parten.
const plural = (n: number, uno: string, varios: string) => `${formato.format(n)}\u00a0${n === 1 ? uno : varios}`;

function textoPaso({ unidad, cantidad }: PasoRecurrencia) {
  if (unidad === 'mes') return cantidad === 1 ? 'cada mes' : cantidad === 12 ? 'cada año' : `cada ${cantidad}\u00a0meses`;
  return cantidad === 1 ? 'cada día' : `cada ${formato.format(cantidad)}\u00a0días`;
}

function textoDuracion(minutos: number) {
  const horas = Math.floor(minutos / 60);
  const resto = Math.round(minutos % 60);
  if (!horas) return `${resto}\u00a0min`;
  return resto ? `${horas}\u00a0h ${resto}\u00a0min` : `${horas}\u00a0h`;
}

function textoTurno(fila: FechaPreventiva, anio: string) {
  const duracion = fila.duracionMin === null ? null : textoDuracion(fila.duracionMin);
  if (fila.turno === 'nocturno' && fila.inicio) {
    const desde = `De noche, desde las ${fila.inicio.slice(11)}`;
    if (!fila.fin || !duracion) return `${desde}. Duración no consta.`;
    const finDia = fila.fin.slice(0, 10);
    const hasta = finDia === fila.fecha ? `hasta las ${fila.fin.slice(11)}` : `hasta las ${fila.fin.slice(11)} del ${dia(finDia, anio)}`;
    return `${desde} ${hasta} (${duracion}).`;
  }
  if (fila.turno === 'diurno') return duracion ? `De día, con servicio (${duracion}).` : 'De día, con servicio. Duración no consta.';
  return duracion ? `Turno no consta (${duracion}).` : 'Turno y duración no constan.';
}

function textoOrigen(fila: FechaPreventiva, anio: string) {
  const paso = textoPaso(fila.paso);
  if (fila.origen === 'ultima-intervencion') {
    const referencia = fila.anclaReferencia ? `${fila.anclaReferencia}, ` : '';
    // En nocturnas el ancla es la noche de servicio, aunque la entrega se capture pasada la medianoche.
    const cuando = fila.turno === 'nocturno' ? `noche del ${dia(fila.ancla, anio)}` : dia(fila.ancla, anio);
    return `Última intervención validada (${referencia}${cuando}), ${paso}.`;
  }
  return `Inicio del plan (${dia(fila.ancla, anio)}), todavía sin ejecución validada en Pilas, ${paso}.`;
}

/** TMP-169 r2 · Texto largo y su forma compacta; el CSS muestra solo una según el ancho del Plan (16 rem). */
function Doble({ largo, corto }: { largo: string; corto: string }) {
  return <><span className="preventivo-largo">{largo}</span><span className="preventivo-corto">{corto}</span></>;
}

/** Fecha entera en una línea: «mar 10 nov» o, con poco ancho, «10/11/2026». */
function Dia({ fecha, anio, className }: { fecha: string; anio: string; className?: string }) {
  return <time className={className} dateTime={fecha}><Doble largo={dia(fecha, anio)} corto={diaNumerico(fecha)} /></time>;
}

function Fila({ fila, anio }: { fila: FechaPreventiva; anio: string }) {
  const periodicidad = [fila.periodicidadTexto, plural(fila.periodicidadDias, 'día', 'días')].filter(Boolean).join(', ');
  const estado = fila.condicionadaAReprogramacion ? 'Fecha del ciclo'
    : fila.primeraFecha ? <Doble largo="Primera fecha sugerida" corto="Primera" /> : 'En plazo';
  return (
    <li className="preventivo-fila" data-vencida={fila.vencida ? '' : undefined}>
      <div className="preventivo-fecha">
        <Dia className="preventivo-dia" fecha={fila.fecha} anio={anio} />
        {/* TMP-169 r2 · La píldora dice solo el estado; la fecha prevista va aparte y entera. */}
        {fila.vencida ? (
          <>
            <Pastilla tono="conflicto" tamano="sm" icono={<IconoAlerta tamano={14} />}>Vencida</Pastilla>
            <p className="preventivo-desde">Desde el <Dia fecha={fila.fechaPrevista} anio={anio} /></p>
          </>
        ) : <Pastilla tamano="sm">{estado}</Pastilla>}
      </div>
      <div className="preventivo-actividad">
        <p className="preventivo-titulo">{fila.descripcion}</p>
        <p className="preventivo-codigo">{fila.codigoActividad}</p>
      </div>
      <dl className="preventivo-datos">
        <div><dt>Sistema</dt><dd>{fila.sistema}</dd></div>
        <div><dt>Empresa</dt><dd>{fila.empresa}</dd></div>
        <div>
          <dt>Turno</dt>
          <dd>{textoTurno(fila, anio)}{fila.excedeApertura && <span className="preventivo-nota"> Pasa la apertura del servicio.</span>}</dd>
        </div>
        <div className="preventivo-origen">
          <dt>De dónde sale</dt>
          <dd>
            {fila.vencida && (
              <span className="preventivo-nota-fuerte">
                {plural(fila.ciclosPendientes, 'ciclo sin hacer', 'ciclos sin hacer')} ({plural(fila.diasVencida, 'día', 'días')} de atraso).
                Reprogramación sugerida para esta fecha.{' '}
              </span>
            )}
            {textoOrigen(fila, anio)}
            <span className="preventivo-nota"> Plan: {periodicidad}.</span>
            {fila.condicionadaAReprogramacion && <span className="preventivo-nota"> Esta fecha puede cambiar al validar el trabajo vencido.</span>}
          </dd>
        </div>
      </dl>
    </li>
  );
}

function Semana({ semana, anio }: { semana: SemanaPreventiva; anio: string }) {
  const id = useId();
  const vencidas = semana.fechas.filter(({ vencida }) => vencida).length;
  return (
    <section className="preventivo-semana" aria-labelledby={id}>
      <h2 id={id} className="preventivo-semana-titulo">
        Semana {semana.numero}
        <span className="preventivo-semana-rango"> · <span>{dia(semana.inicio, anio)}</span> – <span>{dia(semana.fin, anio)}</span></span>
        <span className="preventivo-semana-cuenta">
          {' · '}{semana.fechas.length ? plural(semana.fechas.length, 'fecha', 'fechas') : 'sin fechas'}
          {vencidas ? `, ${plural(vencidas, 'vencida', 'vencidas')}` : ''}
        </span>
      </h2>
      {semana.fechas.length > 0 && (
        <ol className="preventivo-lista">
          {semana.fechas.map((fila) => <Fila key={`${fila.empresa}|${fila.codigoActividad}|${fila.fechaPrevista}`} fila={fila} anio={anio} />)}
        </ol>
      )}
    </section>
  );
}

function SinPeriodicidad({ datos }: { datos: RespuestaPreventivo['sinPeriodicidad'] }) {
  if (!datos.length) return null;
  return (
    <section className="preventivo-sin" aria-labelledby="preventivo-sin-titulo">
      <h2 id="preventivo-sin-titulo">Sin periodicidad numérica</h2>
      <p className="preventivo-ayuda">Pilas no inventa fechas: el plan no dice cada cuántos días se repiten.</p>
      <ul className="preventivo-sin-lista">
        {datos.map((actividad) => (
          <li key={`${actividad.empresa}|${actividad.codigoActividad}`}>
            <p className="preventivo-titulo">{actividad.descripcion}</p>
            <p className="preventivo-ayuda">
              <span className="preventivo-codigo">{actividad.codigoActividad}</span> · {actividad.sistema} · {actividad.empresa}
            </p>
            <p>{actividad.periodicidadTexto ? <>Texto del plan: «{actividad.periodicidadTexto}»</> : 'El plan no indica periodicidad.'}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Resultado({ datos, mantenedor, supervisor }: { datos: RespuestaPreventivo; mantenedor: boolean; supervisor: boolean }) {
  const anio = datos.desde.slice(0, 4);
  const filas = datos.semanas.flatMap(({ fechas }) => fechas);
  const vencidas = filas.filter(({ vencida }) => vencida).length;
  if (datos.actividades === 0) {
    return (
      <div className="preventivo-vacio">
        <MascotaAnimada estado="reposo" tamano="lg" />
        <div>
          <p className="preventivo-titulo">{mantenedor ? 'Tu empresa no tiene actividades en el plan.' : 'Todavía no hay un plan preventivo cargado.'}</p>
          <p className="preventivo-ayuda">Las fechas salen de la hoja «actividades» del Excel del plan, con su periodicidad en días.</p>
          {supervisor && <p><Link className="preventivo-enlace" to="/importar">Importar el Excel del plan</Link></p>}
        </div>
      </div>
    );
  }
  return (
    <>
      <dl className="preventivo-resumen" aria-label="Resumen del período">
        <div data-tono={vencidas ? 'conflicto' : undefined}><dt>Vencidas</dt><dd>{formato.format(vencidas)}</dd></div>
        <div><dt><Doble largo="Fechas sugeridas" corto="Sugeridas" /></dt><dd>{formato.format(filas.length)}</dd></div>
        <div><dt><Doble largo="Sin periodicidad" corto="Sin frecuencia" /></dt><dd>{formato.format(datos.sinPeriodicidad.length)}</dd></div>
        <div><dt><Doble largo="Actividades del plan" corto="Actividades" /></dt><dd>{formato.format(datos.actividades)}</dd></div>
      </dl>
      <div className="preventivo-semanas">
        {datos.semanas.map((semana) => <Semana key={semana.inicio} semana={semana} anio={anio} />)}
      </div>
      <SinPeriodicidad datos={datos.sinPeriodicidad} />
    </>
  );
}

export default function Pantalla() {
  const rol = useRolSimulado();
  const [parametros, setParametros] = useSearchParams();
  const pedidas = parametros.get('semanas');
  const semanas: SemanasPreventivo = SEMANAS_PREVENTIVO.find((valor) => valor === pedidas) ?? '8';
  const [intento, setIntento] = useState(0);
  const [estado, setEstado] = useState<{
    rol?: typeof rol;
    datos?: RespuestaPreventivo;
    error?: string;
    cargando: boolean;
  }>({ cargando: true });

  useEffect(() => {
    const control = new AbortController();
    setEstado((previo) => ({ rol, datos: previo.rol === rol ? previo.datos : undefined, cargando: true }));
    consultarPreventivo(rol, semanas, control.signal)
      .then((datos) => {
        if (!control.signal.aborted) setEstado({ rol, datos, cargando: false });
      })
      .catch((error: unknown) => {
        if (control.signal.aborted) return;
        const mensaje = error instanceof TypeError ? 'Se perdió la conexión. Vuelve a consultar.'
          : error instanceof Error ? error.message : 'Vuelve a consultar.';
        setEstado({ rol, error: mensaje, cargando: false });
      });
    return () => control.abort();
  }, [rol, semanas, intento]);

  const { datos, error, cargando } = estado.rol === rol ? estado : { cargando: true };
  const anio = datos?.desde.slice(0, 4) ?? '';
  return (
    <section className="pantalla preventivo">
      <header className="preventivo-cabecera">
        <div className="preventivo-encabezado">
          <h1>Plan preventivo · próximas fechas</h1>
          <p className="preventivo-rotulo"><IconoInfo tamano={18} /><span>{ROTULO}</span></p>
        </div>
        <Segmentado etiqueta="Período" etiquetaVisible className="preventivo-periodo" opciones={opcionesSemanas} valor={semanas}
          alCambiar={(valor) => setParametros((previos) => {
            const siguientes = new URLSearchParams(previos);
            siguientes.set('semanas', valor);
            return siguientes;
          }, { replace: true })} />
      </header>
      <div className="preventivo-estado-fila">
        {/* TMP-169 · Mientras calcula, el tren avanza por la vía; es decorativo y queda fuera de la región de estado. */}
        {cargando && <RielesCompactos pasos={3} actual={1} estadoMascota="marcha" />}
        <div className="preventivo-estado" role="status">
          {cargando ? <p>Calculando las próximas fechas…</p> : datos && (
            <p>
              Del {dia(datos.desde, anio)} al {dia(ultimoDia(datos.hasta), anio)}
              {rol === 'mantenedor' ? ' · Solo las actividades de tu empresa.' : '.'}
            </p>
          )}
          {error && <p className="preventivo-fallo">{error}</p>}
        </div>
      </div>
      {error && <Boton onClick={() => setIntento((n) => n + 1)}>Volver a consultar</Boton>}
      {datos && <Resultado datos={datos} mantenedor={rol === 'mantenedor'} supervisor={rol === 'supervisor'} />}
    </section>
  );
}
