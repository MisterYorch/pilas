import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible';
import { Link } from 'react-router';
import { rotulosCumplimiento, rotuloTrabajoCumplimiento, type FilaCumplimiento, type FilaExclusion, type FilaHallazgo, type TrabajoCumplimiento } from '@compufest/dominio';
import { atributosBoton, IconoChevronAbajo } from '../../ui';

const formatoPorcentaje = new Intl.NumberFormat('es-EC', { style: 'percent', maximumFractionDigits: 2 });
const fechaRegistro = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: 'America/Guayaquil' });
const severidades = ['crítica', 'mayor', 'menor'] as const;

function porcentaje(proporcion: number) {
  return formatoPorcentaje.format(proporcion).replace(/\s*%$/, ' %');
}

const formatoCantidad = new Intl.NumberFormat('es-EC');
export function cifraAprobados({ numerador, denominador, proporcion }: Pick<FilaCumplimiento, 'numerador' | 'denominador' | 'proporcion'>) {
  const aprobados = denominador === 1 ? 'aprobado' : rotulosCumplimiento.aprobados.toLowerCase();
  const cantidad = `${formatoCantidad.format(numerador)} de ${formatoCantidad.format(denominador)} ${aprobados}`;
  return proporcion === null ? cantidad : `${cantidad} · ${porcentaje(proporcion)}`;
}

export function CifraTrabajos({ texto, trabajos, periodoFicha, principal = false }: {
  texto: string;
  trabajos: readonly TrabajoCumplimiento[];
  periodoFicha: string;
  principal?: boolean;
}) {
  return (
    <Collapsible className="cumplimiento-cifra-trabajos">
      <CollapsibleTrigger {...atributosBoton({ variante: principal ? 'suave' : 'secundario' }, principal ? 'cumplimiento-cifra-principal' : undefined)}>
        <span className="ui-boton-texto">{texto}</span>
        <IconoChevronAbajo className="cumplimiento-chevron" tamano={16} />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        {trabajos.length === 0 ? <p>No hay trabajos en esta lista.</p> : (
          <ul className="cumplimiento-detalles">
            {trabajos.map((trabajo) => {
              const { intervencionId, referencia, descripcion, empresa, sistema } = trabajo;
              const rotulo = referencia || intervencionId.slice(0, 8);
              return (
                <li key={intervencionId}>
                  <Link to={`/trabajo/${encodeURIComponent(intervencionId)}?${periodoFicha}`}>
                    <strong>{descripcion || 'Trabajo sin descripción'} · {rotulo}</strong>
                  </Link>
                  <span>{empresa} · {sistema} · {rotuloTrabajoCumplimiento(trabajo)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </CollapsiblePanel>
    </Collapsible>
  );
}

function Hallazgos({ hallazgos }: { hallazgos: readonly FilaHallazgo[] }) {
  if (hallazgos.length === 0) return <p>Sin hallazgos registrados en este grupo.</p>;
  return (
    <>
      <table className="cumplimiento-tabla">
        <caption>Hallazgos por severidad</caption>
        <thead><tr><th scope="col">Severidad</th><th scope="col">Abiertos y cerrados</th></tr></thead>
        <tbody>
          {severidades.map((severidad) => {
            const filas = hallazgos.filter((hallazgo) => hallazgo.severidad === severidad);
            const abiertas = filas.filter(({ estado }) => estado === 'abierto');
            const noConformidades = filas.filter(({ clase }) => clase === 'no_conformidad');
            const noConformidadesAbiertas = noConformidades.filter(({ estado }) => estado === 'abierto').length;
            return (
              <tr key={severidad}>
                <th scope="row">{severidad}</th>
                <td>
                  <strong>Hallazgos</strong> · Abiertos <data value={abiertas.length}>{abiertas.length}</data>, cerrados <data value={filas.length - abiertas.length}>{filas.length - abiertas.length}</data><br />
                  <strong>No conformidades</strong> · Abiertas <data value={noConformidadesAbiertas}>{noConformidadesAbiertas}</data>, cerradas <data value={noConformidades.length - noConformidadesAbiertas}>{noConformidades.length - noConformidadesAbiertas}</data>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ul className="cumplimiento-detalles">
        {hallazgos.map((hallazgo) => (
          <li key={`${hallazgo.intervencionId}/${hallazgo.hallazgoId}`}>
            <strong>{hallazgo.descripcion}</strong>
            <span>{hallazgo.clase === 'no_conformidad' ? 'No conformidad' : 'Observación'} · Severidad {hallazgo.severidad} · {hallazgo.estado === 'abierto' ? 'Abierto' : 'Cerrado'}</span>
            <span>Registrado el <time dateTime={hallazgo.registradoEn}>{fechaRegistro.format(new Date(hallazgo.registradoEn))}</time> · {hallazgo.evidenciaCantidad} {hallazgo.evidenciaCantidad === 1 ? 'evidencia' : 'evidencias'}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Desglose({ fila, exclusiones, hallazgos }: {
  fila: FilaCumplimiento;
  exclusiones: readonly FilaExclusion[];
  hallazgos: readonly FilaHallazgo[];
}) {
  const { empresa, sistema, numerador, denominador, excluidas, proporcion } = fila;
  return (
    <Collapsible className="cumplimiento-grupo">
      <h3>
        <CollapsibleTrigger className="cumplimiento-grupo-abrir">
          <span><strong>{empresa}</strong><span className="cumplimiento-sistema">{sistema}</span></span>
          <span className="cumplimiento-grupo-cifra">
            <strong>{cifraAprobados(fila)}</strong>
          </span>
        </CollapsibleTrigger>
      </h3>
      <CollapsiblePanel className="cumplimiento-panel">
        <div className="cumplimiento-panel-contenido">
          <div className="cumplimiento-conciliar">
            <h4>Cálculo del grupo</h4>
            <p className="cumplimiento-operacion">
              {proporcion === null ? 'Sin trabajos programados elegibles' : `${numerador} ÷ ${denominador} = ${porcentaje(proporcion)}`}
            </p>
            <p>{rotulosCumplimiento.aprobados} <data value={numerador}>{numerador}</data> ·{' '}
              {rotulosCumplimiento.elegibles} <data value={denominador}>{denominador}</data> ·{' '}
              {rotulosCumplimiento.sinAprobar} <data value={denominador - numerador}>{denominador - numerador}</data> ·{' '}
              {rotulosCumplimiento.cancelados} <data value={excluidas}>{excluidas}</data> (fuera del cálculo)</p>
            <p>En Excel, la hoja <strong>Cumplimiento</strong> muestra estas cifras para <strong>{empresa} · {sistema}</strong>. La hoja <strong>Metadatos</strong> indica el período y el corte.</p>
            {exclusiones.length > 0 && (
              <ul className="cumplimiento-detalles" aria-label="Intervenciones canceladas">
                {exclusiones.map((fila) => <li key={fila.intervencionId}><strong>{fila.motivo}</strong><span>Cancelada · Ref. {fila.intervencionId.slice(0, 8)}</span></li>)}
              </ul>
            )}
          </div>
          <Hallazgos hallazgos={hallazgos} />
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
