import { useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible';
import { modosBusqueda, nombresTipo, usarResultadosBusqueda } from './cliente';
import './busqueda.css';

const numero = new Intl.NumberFormat('es-EC', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

export function Antecedentes({ intervencionId, actor }: { intervencionId: string; actor: string }) {
  const { resultado, reintentar } = usarResultadosBusqueda(
    `/api/busqueda/parecidos/${encodeURIComponent(intervencionId)}`, actor,
  );
  const focoEstado = useRef<HTMLParagraphElement>(null);
  const datos = resultado.estado === 'lista' ? resultado.datos : undefined;
  const resultados = datos?.resultados ?? [];
  const porSignificado = datos?.modo === 'semantico';
  const estado = resultado.estado === 'cargando' ? 'Buscando antecedentes locales…'
    : resultado.estado === 'error' ? 'No se pudieron consultar los antecedentes.'
    : resultado.estado === 'ausente' ? 'La intervención aún no figura en el índice local.'
    : resultados.length ? 'Revisa cada antecedente antes de relacionarlo con esta intervención.'
    : 'No hay antecedentes parecidos en el índice.';
  return <>
    <div className="busqueda-estado busqueda-estado-antecedentes" role="status">
      {datos && <p>{porSignificado ? modosBusqueda.semantico : 'Búsqueda por palabras'}</p>}
      <p ref={focoEstado} tabIndex={-1}>{estado}</p>
      {datos?.parcial && <p>Se consultaron los últimos antecedentes añadidos.</p>}
    </div>
    {resultado.estado === 'error' && <Button className="busqueda-boton" onClick={() => {
      focoEstado.current?.focus();
      reintentar();
    }}>Reintentar</Button>}
    {porSignificado && resultados.length > 0 && <p className="busqueda-resultado-meta busqueda-ayuda-puntaje">
      El modelo compara el significado de las descripciones con una medida llamada similitud del coseno.
      Cuanto más cerca de 1, más se parecen.
    </p>}
    {resultados.length > 0 && <ol className="busqueda-antecedentes" role="list">
      {resultados.map((doc) => (
        <li key={doc.id}>
          <p className="busqueda-resultado-meta">
            {nombresTipo[doc.tipo]} · <span>Fuente: {doc.referencia?.trim() || 'sin registrar'}</span>
          </p>
          <p><strong>{doc.titulo}</strong></p>
          {doc.descripcion && <p>{doc.descripcion}</p>}
          <p className="busqueda-resultado-meta">Parecido, revisar{porSignificado && ` · Similitud ${numero.format(doc.puntaje)}`}</p>
        </li>
      ))}
    </ol>}
  </>;
}

export function FallasParecidas({ intervencionId, actor }: { intervencionId: string; actor: string }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <Collapsible className="busqueda-parecidos" open={abierta} onOpenChange={setAbierta}>
      <CollapsibleTrigger className="busqueda-boton">Fallas parecidas</CollapsibleTrigger>
      <CollapsiblePanel>
        {abierta && <Antecedentes intervencionId={intervencionId} actor={actor} />}
      </CollapsiblePanel>
    </Collapsible>
  );
}
