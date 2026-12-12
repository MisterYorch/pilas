import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useParams } from 'react-router';
import { ListaAvisos, PaginaAvisos, PanelAvisos, ProveedorAvisos } from '../../src/avisos/index';
import { ContextoRolSimulado, type RolSimulado } from '../../src/carcasa/rol-simulado';
import { SelectorRol } from '../../src/carcasa/SelectorRol';
import { ProveedorMovimiento } from '../../src/carcasa/movimiento';
import '../../src/style.css';

function Detalle() {
  const { id } = useParams();
  return <h1>Intervención de prueba {id}</h1>;
}

const params = new URLSearchParams(location.search);
const detalle = params.get('detalle');
if (detalle) window.history.replaceState(null, '', '/entrega/' + encodeURIComponent(detalle));
const rol: RolSimulado = params.get('rol') === 'mantenedor' ? 'mantenedor' : 'supervisor';
if (params.has('tunel')) {
  document.documentElement.dataset.tema = 'oscuro';
  document.documentElement.dataset.modo = 'tunel';
}

const movil = window.matchMedia('(max-width: 720px)').matches;

function FixtureAvisos() {
  const [evento, setEvento] = useState<string>();
  const cabecera = useRef<HTMLElement>(null);
  useEffect(() => {
    function recibir(señal: Event) {
      if (señal instanceof CustomEvent && typeof señal.detail === 'string') setEvento(señal.detail);
    }
    window.addEventListener('prueba-flujo', recibir);
    return () => window.removeEventListener('prueba-flujo', recibir);
  }, []);
  const flujo = params.has('flujo') ? { inicio: 0, ultimoEvento: evento ? { id: evento } : undefined } : undefined;
  const pagina = params.has('pagina');

  return (
    <ProveedorAvisos flujo={flujo} cabecera={cabecera} bandejaVisible={pagina}>
      <div className="carcasa">
        <header className="barra" ref={cabecera}>
          <div className="barra-interior">
            <strong className="marca">Pilas</strong>
            {/* Marcado de la cabecera v4 (TMP-72): controles agrupados y el rol en su chip. */}
            <div className="barra-controles">
              {params.has('tunel') && <SelectorRol rol={rol} alCambiar={() => undefined} />}
              {!pagina && <PanelAvisos />}
            </div>
          </div>
        </header>
        {/* En el móvil la navegación v4 es el dock flotante inferior. */}
        <nav className={movil ? 'navegacion ui-barra-inferior' : 'navegacion'} data-fija={movil ? '' : undefined} aria-label="Principal" />
        <main className="contenido">
          <Routes>
            <Route path="/entrega/:id" element={<Detalle />} />
            <Route path="/trabajos" element={<><h1>Avisos</h1><ListaAvisos /></>} />
            <Route path="*" element={pagina ? <PaginaAvisos /> : (
              <><h1>Datos de prueba</h1><Link to="/trabajos?seccion=avisos">Avisos del tablero</Link></>
            )} />
          </Routes>
        </main>
      </div>
    </ProveedorAvisos>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ContextoRolSimulado value={rol}>
        <ProveedorMovimiento><FixtureAvisos /></ProveedorMovimiento>
      </ContextoRolSimulado>
    </BrowserRouter>
  </StrictMode>,
);
