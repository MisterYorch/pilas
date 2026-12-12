import { useMemo, useRef, useState } from 'react';
import type { FilaInforme, Informe, PaginaPdfOmitida } from '@compufest/dominio/importacion/protocolo';
import { Boton } from '../../ui';

const porPagina = 5;

function estadoDe({ decision, avisos }: FilaInforme) {
  if (decision === 'invalida') return 'Rechazada';
  if (decision === 'sin_cambio') return 'Ya guardada, sin cambios';
  return avisos.some(({ gravedad }) => gravedad === 'advertencia') ? 'Apta con avisos' : 'Apta';
}

export function DiagnosticosPdf({ clase, detalles, total = detalles.length }: {
  clase: 'paginas omitidas' | 'lineas ignoradas';
  detalles: PaginaPdfOmitida[];
  total?: number;
}) {
  const [pagina, setPagina] = useState(0);
  const titulo = useRef<HTMLHeadingElement>(null);
  const desde = pagina * porPagina;
  const hasta = Math.min(desde + porPagina, detalles.length);
  const omitidas = clase === 'paginas omitidas';
  const encabezado = omitidas ? 'Páginas omitidas del PDF' : 'Líneas ignoradas del PDF';
  const id = omitidas ? 'importar-paginas-omitidas' : 'importar-lineas-ignoradas';

  function mover(proxima: number) {
    setPagina(proxima);
    titulo.current?.focus();
  }

  return (
    <section className="importar-avisos importar-pdf" aria-labelledby={id}>
      <h3 id={id} ref={titulo} tabIndex={-1}>{encabezado}</h3>
      {omitidas && <p>Pasa las filas de estas páginas al Excel del estándar y vuelve a cargarlas.</p>}
      {total > detalles.length && <p>Se muestran los primeros {detalles.length} de {total} avisos.</p>}
      {detalles.length > porPagina && <p role="status">{desde + 1}–{hasta} de {detalles.length} avisos disponibles</p>}
      <ul className="importar-paginas-omitidas">
        {detalles.slice(desde, hasta).map(({ pagina, motivo }, indice) => (
          <li key={`${pagina}-${desde + indice}`}><strong>Página {pagina}</strong> {motivo}</li>
        ))}
      </ul>
      {detalles.length > porPagina && (
        <div className="importar-paginacion">
          <Boton disabled={pagina === 0} onClick={() => mover(pagina - 1)}>{omitidas ? 'Páginas omitidas anteriores' : 'Líneas ignoradas anteriores'}</Boton>
          <Boton disabled={hasta === detalles.length} onClick={() => mover(pagina + 1)}>{omitidas ? 'Páginas omitidas siguientes' : 'Líneas ignoradas siguientes'}</Boton>
        </div>
      )}
    </section>
  );
}

export function RevisionPdf({ informe }: { informe: Informe }) {
  const [pagina, setPagina] = useState(0);
  const titulo = useRef<HTMLHeadingElement>(null);
  const filas = useMemo(() => informe.filas.filter((fila) => fila.pdf && fila.decision !== 'cabecera'), [informe.filas]);
  const desde = pagina * porPagina;
  const hasta = Math.min(desde + porPagina, filas.length);

  function mover(proxima: number) {
    setPagina(proxima);
    titulo.current?.focus();
  }

  return (
    <section className="importar-avisos importar-pdf" aria-labelledby="importar-columnas-pdf">
      <h3 id="importar-columnas-pdf">Columnas detectadas en el PDF</h3>
      <p>Compara las columnas y las filas con el reporte original. Si una columna no corresponde, pasa el reporte al Excel del estándar y vuelve a cargarlo.</p>
      {informe.tablasPdf?.map(({ hoja, columnas }) => (
        <div key={hoja}>
          <h4>{hoja}</h4>
          <table className="importar-columnas-pdf">
            <thead><tr><th scope="col">En tu PDF</th><th scope="col">En la plantilla</th></tr></thead>
            <tbody>
              {columnas.map(({ encabezado, columna }, indice) => (
                <tr key={indice}><td>{encabezado}</td><td>{columna ? <code>{columna}</code> : 'Se omite'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <h3 id="importar-filas-pdf" ref={titulo} tabIndex={-1}>Filas leídas del PDF</h3>
      {filas.length > 0 && <p role="status">{desde + 1}–{hasta} de {filas.length} {filas.length === 1 ? 'fila' : 'filas'}</p>}
      {filas.slice(desde, hasta).map((fila) => (
        <details key={fila.posicion} className="importar-fila-pdf" open={fila.posicion === filas[desde]?.posicion}>
          <summary>
            {fila.hoja} · Página {fila.pdf?.pagina} · Fila {fila.pdf?.fila ?? fila.fila} · {estadoDe(fila)}
          </summary>
          <dl className="importar-pares">
            {fila.pdf?.celdas.map(([columna, texto]) => <div key={columna}><dt><code>{columna}</code></dt><dd>{texto}</dd></div>)}
          </dl>
        </details>
      ))}
      {filas.length > porPagina && (
        <div className="importar-paginacion">
          <Boton disabled={pagina === 0} onClick={() => mover(pagina - 1)}>Filas anteriores</Boton>
          <Boton disabled={hasta === filas.length} onClick={() => mover(pagina + 1)}>Filas siguientes</Boton>
        </div>
      )}
    </section>
  );
}
