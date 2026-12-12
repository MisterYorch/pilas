import { useState } from 'react';
import { MascotaAnimada, Rieles, TAMANOS_MASCOTA, type EstadoAnimado, type PasoRiel, type TamanoMascota } from '../marca';
import { alternarPausaAnimaciones, usarPausaAnimaciones } from '../marca/pausa-animaciones';
import { Boton, Tarjeta } from '../ui';
import './mascota.css';

// Sección «Mascota» de /sistema (OF-MASCOTA, TMP-116): los seis estados, los tamaños y los rieles de la cadena.
// Sigue el tema de la página: el tren de la cabecera la pasa a Túnel. Datos inventados para la muestra.
const ESTADOS: { estado: EstadoAnimado; nombre: string; uso: string }[] = [
  { estado: 'reposo', nombre: 'Reposo', uso: 'Estados vacíos' },
  { estado: 'marcha', nombre: 'En marcha', uso: 'Cadena de entrega' },
  { estado: 'alerta', nombre: 'Alerta', uso: 'Avisos' },
  { estado: 'pensando', nombre: 'Pensando', uso: 'Guía' },
  { estado: 'celebra', nombre: 'Celebra', uso: 'Al aprobar' },
  { estado: 'sin-red', nombre: 'Sin red', uso: 'Sin conexión' },
];

const PASOS: readonly PasoRiel[] = [
  { rotulo: 'Planificada', detalle: <span className="dato">22:00</span> },
  { rotulo: 'En curso', detalle: <span className="dato">23:10</span> },
  { rotulo: 'Entregada', detalle: 'hora no consta' },
  { rotulo: 'Recibida' },
  { rotulo: 'Verificada' },
  { rotulo: 'Aprobada' },
];

export function SeccionMascota() {
  const pausadas = usarPausaAnimaciones();
  const [ronda, setRonda] = useState(0);
  const [estacion, setEstacion] = useState(2);
  const ultima = PASOS.length - 1;
  return (
    <Tarjeta className="sistema-bloque sistema-mascota" aria-labelledby="s-mascota">
      <h2 id="s-mascota">Mascota</h2>
      <p className="sistema-nota">
        La pausa se aplica a la mascota y los rieles en toda la aplicación.
      </p>
      <div className="sistema-fila">
        <Boton onClick={alternarPausaAnimaciones}>{pausadas ? 'Reanudar animaciones' : 'Pausar animaciones'}</Boton>
        <Boton aria-disabled={pausadas} onClick={() => setRonda((r) => r + 1)}>Repetir animaciones</Boton>
      </div>
      <ul className="sistema-animadas" key={ronda}>
        {ESTADOS.map(({ estado, nombre, uso }) => (
          <li key={estado}>
            <MascotaAnimada estado={estado} tamano="lg" />
            <span className="sistema-animadas__nombre">{nombre}</span>
            <span className="sistema-nota">{uso}</span>
          </li>
        ))}
      </ul>
      <div className="sistema-fila">
        <span className="sistema-tamanos" key={`t-${ronda}`}>
          {(Object.keys(TAMANOS_MASCOTA) as TamanoMascota[]).map((tamano) => (
            <span key={tamano} className="sistema-tamanos__muestra">
              <MascotaAnimada estado="reposo" tamano={tamano} />
              <span className="sistema-nota"><span className="dato">{tamano}</span> · {TAMANOS_MASCOTA[tamano]} px</span>
            </span>
          ))}
        </span>
      </div>

      <h3 className="sistema-subtitulo" id="s-rieles">Rieles de la cadena de entrega</h3>
      <Rieles
        pasos={PASOS}
        actual={estacion}
        etiqueta="Cadena de entrega de la muestra"
        estadoMascota={estacion === ultima ? 'celebra' : 'marcha'}
      />
      <div className="sistema-fila">
        <Boton aria-disabled={estacion === 0} onClick={() => setEstacion((e) => Math.max(0, e - 1))}>
          Estación anterior
        </Boton>
        <Boton variante="suave" aria-disabled={estacion === ultima} onClick={() => setEstacion((e) => Math.min(ultima, e + 1))}>
          Siguiente estación
        </Boton>
        <span className="sistema-nota" role="status">
          Paso <span className="dato">{estacion + 1}</span> de <span className="dato">{PASOS.length}</span>: {PASOS[estacion].rotulo}
        </span>
      </div>
    </Tarjeta>
  );
}
