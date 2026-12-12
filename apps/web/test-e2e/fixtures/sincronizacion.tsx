import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Button } from '@ui-sdk/react/button';
import { App } from '../../src/carcasa/App';
import { guardarCaptura, leerAck, obtenerAlcance, type AlcanceLocal } from '../../src/datos/outbox';
import '../../src/style.css';

const actorId = 'supervisor';

function CapturaSintetica() {
  const [alcance, setAlcance] = useState<AlcanceLocal>();
  const [eventoId, setEventoId] = useState<string>();
  const [recibo, setRecibo] = useState('');

  useEffect(() => {
    void obtenerAlcance(actorId).then(setAlcance);
  }, []);

  useEffect(() => {
    if (!alcance || !eventoId) return;
    const intervalo = window.setInterval(() => {
      void leerAck(alcance, eventoId).then((evento) => {
        if (evento) setRecibo('Captura confirmada por el servidor');
      });
    }, 150);
    return () => window.clearInterval(intervalo);
  }, [alcance, eventoId]);

  async function registrar() {
    if (!alcance) return;
    const id = crypto.randomUUID();
    await guardarCaptura(alcance, {
      id, dispositivoId: alcance.dispositivoId, intervencionId: crypto.randomUUID(),
      versionBase: 0, capturadoEnDispositivo: new Date().toISOString(), tipo: 'intervencion-planificada',
      datos: { plan: {
        numeroOrden: 'PRUEBA-' + id, tipo: 'inspeccion', zona: 'INT-A-B', empresa: 'Empresa Ficticia',
        descripcion: 'Inspección de prueba', inicio: { fecha: '2026-12-10', hora: '22:10' },
      } },
    }, []);
    setEventoId(id);
    setRecibo('Guardado en este dispositivo');
  }

  return (
    <section className="pantalla" aria-label="Captura sintética">
      <Button className="control" type="button" onClick={() => void registrar()}
        disabled={!alcance || !!eventoId}>Guardar captura sintética</Button>
      <p>{recibo}</p>
    </section>
  );
}

function Laboratorio() {
  const [contenido, setContenido] = useState<HTMLElement>();
  useEffect(() => {
    function montarCaptura() {
      const destino = document.querySelector<HTMLElement>('#contenido');
      if (!destino) return;
      observador.disconnect();
      setContenido(destino);
    }
    const observador = new MutationObserver(montarCaptura);
    observador.observe(document.getElementById('root')!, { childList: true, subtree: true });
    montarCaptura();
    return () => observador.disconnect();
  }, []);

  return (
    <>
      <BrowserRouter basename="/test-e2e/fixtures/sincronizacion.html">
        <App />
      </BrowserRouter>
      {contenido && createPortal(<CapturaSintetica />, contenido)}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Laboratorio />);
