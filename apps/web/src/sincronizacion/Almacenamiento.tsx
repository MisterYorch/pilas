import { useState } from 'react';

const formato = new Intl.NumberFormat('es-EC', { maximumFractionDigits: 1, style: 'unit', unit: 'megabyte' });

export function Almacenamiento() {
  const [mensaje, setMensaje] = useState('Consultando el espacio usado…');

  async function consultar() {
    try {
      const estimacion = await navigator.storage?.estimate?.();
      if (estimacion?.usage === undefined) throw new Error('Estimación no disponible');
      setMensaje(`Espacio usado: ${formato.format(estimacion.usage / 1_000_000)}`);
    } catch {
      setMensaje('Este navegador no informa el espacio usado.');
    }
  }

  return (
    <details className="pwa-almacenamiento" onToggle={(evento) => {
      if (evento.currentTarget.open) void consultar();
    }}>
      <summary className="hoja-enlace">Sincronización</summary>
      <p role="status">{mensaje}</p>
    </details>
  );
}
