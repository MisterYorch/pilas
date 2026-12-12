import { useRef } from 'react';
import { Boton } from '../../ui/Boton';
import { textoInstrucciones, type DatosInstrucciones } from './instrucciones-texto.js';

export function Instrucciones(datos: DatosInstrucciones & { informar: (mensaje: string, enfocar?: boolean) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const texto = textoInstrucciones(datos);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      datos.informar('Instrucciones copiadas. Pégalas en tu agente.');
    } catch {
      const campo = area.current;
      if (!campo) return;
      campo.focus();
      campo.select();
      datos.informar('Texto seleccionado. Pulsa Ctrl+C o Cmd+C para copiarlo.', false);
    }
  }

  return (
    <div className="ia-instrucciones">
      <h3>Cómo conectar tu agente</h3>
      <ol className="ia-pasos">
        <li>Pulsa <strong>Copiar instrucciones</strong>.</li>
        <li>Pégalas en tu agente (Deska, Claude, Codex u otro que pueda conectarse por MCP).</li>
        <li>El agente consulta Pilas con esta clave; sus llamadas aparecen abajo, en <strong>Últimas llamadas</strong>.</li>
      </ol>
      <label className="ia-campo" htmlFor="ia-instrucciones-texto">Instrucciones para el agente</label>
      <textarea id="ia-instrucciones-texto" ref={area} readOnly value={texto} rows={9}
        className="ia-input ia-codigo ia-instrucciones-texto" spellCheck={false}
        aria-describedby="ia-instrucciones-nota" />
      <p id="ia-instrucciones-nota" className="ia-meta">Incluyen la clave: compártelas solo con tu agente.</p>
      <Boton variante="principal" onClick={() => void copiar()}>Copiar instrucciones</Boton>
    </div>
  );
}
