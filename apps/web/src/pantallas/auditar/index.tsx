import { useEffect, useRef, useState, type ComponentType, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, useSearchParams } from 'react-router';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import {
  FechaNocheSchema,
  RespuestaRiesgoSchema,
  type EvaluacionRiesgo,
  type EvidenciaRiesgo,
  type RespuestaRiesgo,
} from '../../../../../packages/dominio/src/riesgo/contrato';
import { nocheActual, type ConfigRiesgo, type FactorRiesgo } from '@compufest/dominio';
import { useRolSimulado, useSesionSimulada, type RolSimulado } from '../../carcasa/rol-simulado';
import { Boton, IconoChevronAbajo, atributosBoton } from '../../ui';
import { CampoFecha, enfocarFechaInvalida, errorFechaIncompleta } from '../cumplimiento/CamposFechaHora';
import { Antecedentes } from '../busqueda/FallasParecidas';
import { Ajustes } from './ajustes';
import { marcarEmpates, puntajeEntero, type MarcaEmpate } from './empate';
import { explicarPrioridad } from './motivo';
import { usarReordenacion } from './reordenar';
import './auditar.css';

const numero = new Intl.NumberFormat('es-EC', { maximumFractionDigits: 2 });
const fechaCivil = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeZone: 'UTC' });

const nombresFactor: Record<FactorRiesgo, string> = {
  plan: 'Riesgo del plan',
  fallas: 'Fallas recientes',
  atraso: 'Atraso acumulado',
  vueltas: 'Vueltas canceladas',
  emergencia: 'Sistema de emergencia',
};

function mostrarFecha(fecha: string) {
  return fechaCivil.format(new Date(`${fecha}T00:00:00Z`));
}

function explicarFactor({ factor, valor }: EvidenciaRiesgo): string {
  if (valor === null) return 'Sin dato';
  if (typeof valor === 'string') return `Riesgo ${valor} en el plan`;
  if (typeof valor === 'boolean') return valor
    ? 'Afecta a un sistema de emergencia'
    : 'Sin impacto en sistemas de emergencia';
  const medida = numero.format(valor);
  if (factor === 'fallas') return valor === 1 ? '1 falla reciente' : `${medida} fallas recientes`;
  if (factor === 'atraso') return valor === 1 ? '1 minuto de atraso' : `${medida} minutos de atraso`;
  return valor === 1 ? '1 vuelta cancelada' : `${medida} vueltas canceladas`;
}

function mostrarFuente(fuente: NonNullable<EvidenciaRiesgo['fuente']>) {
  return `${fuente.referencia}${fuente.pagina ? ` · pág. ${fuente.pagina}` : ''}`;
}

function mostrarPeriodo({ desde, hasta }: NonNullable<EvidenciaRiesgo['fuente']>) {
  return desde === hasta ? mostrarFecha(desde) : `${mostrarFecha(desde)} al ${mostrarFecha(hasta)}`;
}

type ComponenteFallasParecidas = ComponentType<{ intervencion: EvaluacionRiesgo }>;

function FilaAuditoria({ evaluacion, marca, posicion, config, hayPuntajes, puedeAuditar, FallasParecidas }: {
  evaluacion: EvaluacionRiesgo;
  marca: MarcaEmpate;
  posicion: number;
  config: ConfigRiesgo;
  hayPuntajes: boolean;
  puedeAuditar: boolean;
  FallasParecidas?: ComponenteFallasParecidas;
}) {
  const [fuentesAbiertas, abrirFuentes] = useState(false);
  const { id, descripcion, iot, orden, empresa, zona, sistema, horaInicio, confianza, actividad, puntaje, cobertura, factores } = evaluacion;
  const { cabecera } = marca;
  const prioridad = explicarPrioridad(evaluacion, config, posicion, marca, hayPuntajes);
  const fuentes = [...new Set(prioridad.factores.map(({ fuente }) =>
    fuente ? `${mostrarFuente(fuente)} (${mostrarPeriodo(fuente)})` : 'fuente sin registrar',
  ))];
  const referencia = iot || orden;
  const nombreInspeccion = [descripcion, referencia].filter(Boolean).join(' · ') || id;

  return (
    <li className="auditar-fila" data-intervencion={id}>
      {cabecera ? <p className="auditar-empate">{cabecera}</p> : null}
      <div className="auditar-tarjeta">
        <div className="auditar-resumen">
          <div className="auditar-puntaje">
            {puntaje === null
              ? <strong>Sin puntaje</strong>
              : <p><strong className="auditar-cifra auditar-valor">{puntajeEntero.format(puntaje)}</strong> <span>de 100</span></p>}
            <p>Cobertura <strong className="auditar-cifra">{numero.format(cobertura)} %</strong></p>
          </div>
          <div className="auditar-trabajo">
            <h3>{descripcion || 'Intervención sin descripción'}</h3>
            <p className="auditar-meta">
              {referencia ? <><span className="auditar-cifra">{referencia}</span>{' · '}</> : null}
              {[zona, sistema, empresa].filter(Boolean).join(' · ')}
            </p>
            <p className="auditar-meta">
              {horaInicio ? <>Inicio <time className="auditar-cifra" dateTime={`${evaluacion.fechaInicio}T${horaInicio}`}>{horaInicio}</time></> : 'Hora no consta'}
            </p>
          </div>
          {puedeAuditar ? (
            <Link
              {...atributosBoton({ variante: 'secundario', tamano: 'sm' }, 'auditar-enlace')}
              to={`/inspeccion/${encodeURIComponent(id)}`}
              aria-label={`Inspeccionar ${nombreInspeccion}`}
            >
              <span className="ui-boton-texto">Inspeccionar</span>
            </Link>
          ) : null}
        </div>
        <div className="auditar-explicacion">
          <div>
            <p className="auditar-motivo">{prioridad.motivo}</p>
            {fuentes.length > 0 && <small className="auditar-meta auditar-fuente-motivo">Fuentes del puntaje · {fuentes.join(' · ')}</small>}
          </div>
          <Collapsible className="auditar-evidencia" open={fuentesAbiertas} onOpenChange={abrirFuentes}>
            <CollapsibleTrigger {...atributosBoton({ variante: 'fantasma' }, 'auditar-desplegar auditar-fuentes')}>
              <span className="ui-boton-texto">{FallasParecidas ? 'Ver fuentes y fallas parecidas' : 'Ver fuentes y período'}</span>
              <IconoChevronAbajo className="auditar-chevron" tamano={16} />
            </CollapsibleTrigger>
            <CollapsiblePanel>
              <dl className="auditar-detalle">
                {confianza && <div><dt>Confianza del plan</dt><dd>{confianza}</dd></div>}
                {actividad?.fuenteDocumento ? (
                  <div>
                    <dt>Fuente de la actividad</dt>
                    <dd>{actividad.fuenteDocumento}{actividad.fuentePagina ? ` · pág. ${actividad.fuentePagina}` : ''}</dd>
                  </div>
                ) : null}
                {actividad?.controles.length ? (
                  <div>
                    <dt>Controles de la actividad</dt>
                    <dd>
                      <ul>
                        {actividad.controles.map(({ orden, item, critico, unidad, rangoAceptable }) => (
                          <li key={orden}>
                            {item}{critico ? ' · Crítico' : ''}
                            {rangoAceptable ? <small>{rangoAceptable}{unidad ? ` ${unidad}` : ''}</small> : null}
                          </li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                ) : null}
                {factores.map((evidencia) => {
                  const { factor, fuente } = evidencia;
                  return (
                    <div key={factor}>
                      <dt>{nombresFactor[factor]}</dt>
                      <dd>
                        <span>{explicarFactor(evidencia)}</span>
                        {fuente ? (
                          <small>
                            {mostrarFuente(fuente)}
                            <br />
                            {mostrarPeriodo(fuente)}
                            {fuente.mapeoZona ? (
                              <><br />Zona de origen: {fuente.mapeoZona.textoOriginal} · {fuente.mapeoZona.regla} · Confianza {fuente.mapeoZona.confianza}</>
                            ) : null}
                          </small>
                        ) : null}
                        {config.pesos[factor] === 0 ? <small>Peso 0 · fuera del cálculo</small> : null}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              {fuentesAbiertas && FallasParecidas ? <FallasParecidas intervencion={evaluacion} /> : null}
            </CollapsiblePanel>
          </Collapsible>
        </div>
      </div>
    </li>
  );
}

type Consulta = { noche: string; config?: ConfigRiesgo; };
type Lectura = { consulta: Consulta; rol: RolSimulado; resultado: RespuestaRiesgo | null; error: boolean; };

function FallasDeAuditoria({ intervencion }: { intervencion: EvaluacionRiesgo }) {
  const actor = useRolSimulado();
  return (
    <section className="auditar-antecedentes" aria-label="Fallas parecidas">
      <Antecedentes intervencionId={intervencion.id} actor={actor} />
    </section>
  );
}

export default function Auditar({ FallasParecidas = FallasDeAuditoria }: { FallasParecidas?: ComponenteFallasParecidas } = {}) {
  const rol = useRolSimulado();
  const puedeAuditar = rol === 'supervisor';
  const [parametros] = useSearchParams();
  // Sin fecha en la URL abre la noche de la sala (PILAS_NOCHE_DEMO) y, si no hay, la noche operativa (ADR 0014).
  const nocheUrl = FechaNocheSchema.safeParse(parametros.get('noche')).data;
  const nocheSala = FechaNocheSchema.safeParse(useSesionSimulada()?.nocheDemo).data;
  const [consulta, setConsulta] = useState<Consulta>(() => ({ noche: nocheUrl ?? nocheSala ?? nocheActual(new Date()) }));
  // La sesión suele llegar después del primer pintado: mientras nadie elija otra noche, la de la sala reemplaza a la del
  // reloj una sola vez y el campo se vuelve a montar con ella.
  const [esperaSala, setEsperaSala] = useState(!nocheUrl && !nocheSala);
  const [montajeCampo, setMontajeCampo] = useState(0);
  if (esperaSala && nocheSala) {
    setEsperaSala(false);
    setMontajeCampo((anterior) => anterior + 1);
    setConsulta((anterior) => ({ ...anterior, noche: nocheSala }));
  }
  const [ultima, setLectura] = useState<Lectura | null>(null);
  const [fechaIncompleta, setFechaIncompleta] = useState(false);
  const campoNoche = useRef<HTMLDivElement>(null);
  const lectura = ultima?.rol === rol ? ultima : null;
  const actualizado = lectura?.consulta === consulta;
  const resultado = lectura?.resultado ?? null;
  const cargando = !actualizado;
  const error = actualizado && lectura?.error === true;
  const { lista, capturar } = usarReordenacion(resultado);

  useEffect(() => {
    const solicitud = new AbortController();
    const query = new URLSearchParams({ noche: consulta.noche });
    if (consulta.config) query.set('config', JSON.stringify(consulta.config));

    void (async () => {
      try {
        const signal = AbortSignal.any([solicitud.signal, AbortSignal.timeout(10_000)]);
        const respuesta = await fetch(`/api/riesgo?${query}`, { signal, headers: { 'X-Actor-Id': rol } });
        if (!respuesta.ok) throw new Error('Consulta de prioridad no disponible.');
        const datos = RespuestaRiesgoSchema.parse(await respuesta.json());
        if (solicitud.signal.aborted) return;
        capturar();
        setLectura({ consulta, rol, resultado: datos, error: false });
      } catch {
        if (solicitud.signal.aborted) return;
        setLectura((anterior) => ({ consulta, rol, resultado: anterior?.rol === rol ? anterior.resultado : null, error: true }));
      }
    })();

    return () => solicitud.abort();
  }, [consulta, capturar, rol]);

  function consultarNoche(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const noche = FechaNocheSchema.safeParse(new FormData(evento.currentTarget).get('noche')).data;
    if (!noche) {
      flushSync(() => setFechaIncompleta(true));
      enfocarFechaInvalida(campoNoche.current);
      return;
    }
    setFechaIncompleta(false);
    setEsperaSala(false);
    setConsulta((anterior) => ({ ...anterior, noche }));
  }

  const intervenciones = resultado?.intervenciones ?? [];
  const conPuntaje = intervenciones.filter(({ puntaje }) => puntaje !== null).length;
  const empates = marcarEmpates(intervenciones);
  const aviso = error
    ? 'No se pudo consultar la noche. Revisa la conexión y vuelve a consultar.'
    : cargando
      ? 'Calculando prioridades…'
      : intervenciones.length > 0
        ? `${conPuntaje} de ${intervenciones.length} ${intervenciones.length === 1 ? 'intervención' : 'intervenciones'} con puntaje.`
        : 'Aún no hay trabajos para esta noche.';

  return (
    <section className="pantalla auditar">
      <header className="auditar-encabezado">
        <h1>Qué revisar primero</h1>
        <p>Tienes pocas horas de campo: empieza por aquí</p>
        <p>El puntaje va de 0 a 100 y se muestra redondeado. La cobertura indica cuánto del cálculo tiene datos.</p>
        {puedeAuditar ? null : <p>El supervisor elige qué trabajos inspeccionar.</p>}
      </header>

      <div className="auditar-consulta">
        <form className="auditar-fecha" noValidate onSubmit={consultarNoche}>
          <Field name="noche">
            <FieldLabel>Inicio de la noche</FieldLabel>
            <CampoFecha key={montajeCampo} ref={campoNoche} defaultValue={consulta.noche} required
              error={fechaIncompleta ? errorFechaIncompleta : ''}
              onValueChange={(valor) => { if (valor) setFechaIncompleta(false); }} />
          </Field>
          <Boton type="submit">Consultar noche</Boton>
        </form>
        <Ajustes aplicar={(config) => setConsulta((anterior) => ({ ...anterior, config }))} />
      </div>

      <p className={error ? 'auditar-estado auditar-error' : 'auditar-estado'} role="status">{aviso}</p>

      {resultado ? (
        <section aria-labelledby="auditar-orden" aria-busy={cargando}>
          <div className="auditar-cabecera-lista">
            <h2 id="auditar-orden">Orden de revisión</h2>
            <p>{error || cargando ? 'Última consulta · ' : 'Noche del '}<time dateTime={resultado.noche}>{mostrarFecha(resultado.noche)}</time></p>
          </div>
          {intervenciones.length === 0 ? (
            puedeAuditar ? <p className="auditar-vacio"><Link {...atributosBoton({ variante: 'principal', tamano: 'sm' })} to="/importar"><span className="ui-boton-texto">Cargar plan</span></Link></p> : null
          ) : conPuntaje === 0 ? (
            <p className="auditar-vacio">Sin datos para ordenar por puntaje. Los trabajos se muestran por hora de inicio.</p>
          ) : null}
          <ul className="auditar-lista" ref={lista} role="list" aria-label="Intervenciones">
            {intervenciones.map((evaluacion, indice) => (
              <FilaAuditoria
                key={evaluacion.id}
                evaluacion={evaluacion}
                marca={empates[indice] ?? { empatada: false }}
                posicion={indice + 1}
                config={resultado.config}
                hayPuntajes={conPuntaje > 0}
                puedeAuditar={puedeAuditar}
                FallasParecidas={FallasParecidas}
              />
            ))}
          </ul>
          {intervenciones.length > 0 ? (
            <p className="auditar-metodo">
              El puntaje combina los factores con datos según su peso.
              {' '}El supervisor decide qué inspeccionar. El puntaje no autoriza trabajos ni predice accidentes.
              {' '}Versión del cálculo: {resultado.versionConfig.split(':')[0].replace('riesgo-v', '')}.
            </p>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}
