import { useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { LogoPilas } from './LogoPilas';
import { ESTADOS_MASCOTA, ETIQUETA_ESTADO, Mascota, type EstadoMascota, type MovimientoMascota } from './Mascota';
import { MARCA, type TemaMarca } from './paleta';
import { alternarPausaAnimaciones, usarPausaAnimaciones } from './pausa-animaciones';
import { TrenToggle } from './TrenToggle';
import './galeria.css';

type Tema = TemaMarca;

const PASOS = ['Planificada', 'En curso', 'Entregada', 'Recibida', 'Verificada', 'Aprobada'] as const;

/** Filas del tablero de trabajos (ADR 0011) con la mascota a los tamaños de lista. Textos de ejemplo. */
const FILAS: { tamano: number; estado: EstadoMascota; trabajo: string; detalle: string }[] = [
  { tamano: 16, estado: 'alerta', trabajo: 'Cambio de balasto', detalle: 'conflicto de vía (ejemplo)' },
  { tamano: 20, estado: 'trabajando', trabajo: 'Revisión de catenaria', detalle: 'en curso (ejemplo)' },
  { tamano: 24, estado: 'exito', trabajo: 'Limpieza de andén', detalle: 'entregada (ejemplo)' },
];

/**
 * Galería de la marca v3 (ruta /marca): logo, mascota en sus siete estados, usos en aviso, barra de
 * progreso y estado vacío, y el tren-toggle, en claro y en Túnel lado a lado. Todo texto es de ejemplo.
 */
export default function GaleriaMarca() {
  const pausada = usarPausaAnimaciones();
  const movimiento: MovimientoMascota = pausada ? 'quieto' : 'breve';
  return (
    <section className="pantalla galeria-marca" aria-labelledby="galeria-marca-titulo">
      <header className="galeria-marca__cabecera">
        <div>
          <h1 id="galeria-marca-titulo">Marca {MARCA.nombre}</h1>
          <p>Logo, mascota y tren-toggle v3. Textos de ejemplo, sin datos del Metro.</p>
        </div>
        <Button className="galeria-marca__accion" onClick={alternarPausaAnimaciones}>
          {pausada ? 'Reanudar animaciones' : 'Pausar animaciones'}
        </Button>
      </header>
      <div className="galeria-marca__temas">
        <Panel tema="claro" movimiento={movimiento} />
        <Panel tema="tunel" movimiento={movimiento} />
      </div>
    </section>
  );
}

function Panel({ tema, movimiento }: { tema: Tema; movimiento: MovimientoMascota }) {
  const [tunel, setTunel] = useState(tema === 'tunel');
  const titulo = tema === 'claro' ? 'Claro' : 'Túnel';
  const idTitulo = `galeria-marca-${tema}`;
  return (
    <section
      className="galeria-marca__panel"
      data-tema={tema === 'claro' ? 'claro' : 'oscuro'}
      data-modo={tema === 'tunel' ? 'tunel' : undefined}
      aria-labelledby={idTitulo}
    >
      <h2 id={idTitulo}>{titulo}</h2>

      <h3>Cabecera</h3>
      <div className="galeria-marca__cabecera-demo">
        <LogoPilas variante="completo" alto={32} />
        <TrenToggle activo={tunel} onCambio={setTunel} />
      </div>

      <h3>Logo</h3>
      <div className="galeria-marca__fila galeria-marca__fila--base">
        <LogoPilas variante="completo" alto={48} decorativo />
        {[16, 24, 32, 48, 96].map((alto) => (
          <figure key={alto} className="galeria-marca__muestra">
            <LogoPilas variante="simbolo" alto={alto} decorativo />
            <figcaption>{alto} px</figcaption>
          </figure>
        ))}
      </div>

      <h3>Mascota</h3>
      <ul className="galeria-marca__estados">
        {ESTADOS_MASCOTA.map((estado) => (
          <li key={estado}>
            <Mascota estado={estado} tamano={80} movimiento={movimiento} decorativa />
            <code>{estado}</code>
            <span>{ETIQUETA_ESTADO[estado]}</span>
          </li>
        ))}
      </ul>
      <div className="galeria-marca__fila galeria-marca__fila--base" role="group" aria-label="Mascota a tamaños pequeños">
        {[24, 32, 48].map((tamano) => (
          <figure key={tamano} className="galeria-marca__muestra">
            <Mascota estado="reposo" tamano={tamano} movimiento="quieto" decorativa />
            <figcaption>{tamano} px</figcaption>
          </figure>
        ))}
      </div>

      <h3>En uso</h3>
      <div className="galeria-marca__usos">
        <div className="galeria-marca__aviso">
          <Mascota estado="alerta" tamano={40} movimiento={movimiento} decorativa />
          <div>
            <strong>Conflicto en la vía 2</strong>
            <p>Dos trabajos piden el mismo tramo a las 01:30 (ejemplo).</p>
          </div>
        </div>
        <div className="galeria-marca__aviso">
          <Mascota estado="sincronizando" tamano={40} movimiento={movimiento} decorativa />
          <div>
            <strong>Sincronizando</strong>
            <p>3 cambios en cola (ejemplo).</p>
          </div>
        </div>

        <figure className="galeria-marca__progreso">
          <figcaption>Barra de progreso con la mascota encima del paso actual</figcaption>
          <ol>
            {PASOS.map((paso, indice) => (
              <li key={paso} data-estado={indice < 2 ? 'hecho' : indice === 2 ? 'actual' : 'pendiente'} aria-current={indice === 2 ? 'step' : undefined}>
                {indice === 2 && (
                  <span className="galeria-marca__marcador">
                    <Mascota estado="en-camino" tamano={36} movimiento={movimiento} decorativa />
                  </span>
                )}
                <span className="galeria-marca__paso">{paso}</span>
              </li>
            ))}
          </ol>
        </figure>

        <ul className="galeria-marca__lista" aria-label="Filas de lista con la mascota a 16, 20 y 24 px">
          {FILAS.map(({ tamano, estado, trabajo, detalle }) => (
            <li key={tamano}>
              <Mascota estado={estado} tamano={tamano} movimiento="quieto" decorativa />
              <span className="galeria-marca__lista-texto">
                <strong>{trabajo}</strong> <span>{detalle}</span>
              </span>
              <code>{tamano} px</code>
            </li>
          ))}
        </ul>

        <div className="galeria-marca__vacio">
          <Mascota estado="reposo" tamano={96} movimiento={movimiento} decorativa />
          <strong>Sin intervenciones para esta noche</strong>
          <p>Importa el plan de la noche para empezar (ejemplo).</p>
        </div>
      </div>

      <h3>Tren-toggle</h3>
      <div className="galeria-marca__fila">
        <TrenToggle activo={tunel} onCambio={setTunel} conEtiqueta />
      </div>
    </section>
  );
}
