import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  Aviso, BarraEnCurso, BarraInferior, BarraProgreso, Boton, BotonIcono, ElementoBarraInferior, IconoAlerta, IconoCampana,
  IconoCirculoVisto, IconoInfo, IconoMas, IconoOctagono, IconoReloj, IconoVisto, Pastilla, Popover, Segmentado, Tarjeta,
  TarjetaEnlace, Volver,
} from '../ui';
import { LogoPilas, Mascota, TrenToggle, type EstadoMascota } from '../carcasa/marca';
import { MuestraIndicador } from '../sincronizacion/IndicadorSincronizacion';
import type { EstadoVisual } from '../sincronizacion/estado-visual';
import { SeccionMascota } from './SeccionMascota';
import './sistema.css';

// Galería del sistema v4 «Pilas suave» (TMP-72). Todo es sintético: ningún dato del Metro.
// El tren de la cabecera cambia esta misma página entre claro y Túnel.
const pasosEntrega = ['Planificada', 'En curso', 'Entregada', 'Recibida', 'Verificada', 'Aprobada'] as const;
const estadosMascota: EstadoMascota[] = ['reposo', 'trabajando', 'alerta', 'exito', 'sin-senal', 'en-camino', 'sincronizando'];
const estadosIndicador: EstadoVisual[] = ['al-dia', 'sincronizando', 'pendientes', 'sin-senal', 'error', 'consultando'];

export default function Sistema() {
  const [vista, setVista] = useState<'trabajos' | 'historial'>('trabajos');
  const [filtro, setFiltro] = useState<'todas' | 'bloqueadas' | 'en-curso'>('todas');
  const [paso, setPaso] = useState(2);
  const [avisoVisible, setAvisoVisible] = useState(true);
  const [destino, setDestino] = useState('noche');
  const [cargando, setCargando] = useState(false);
  const [liberada, setLiberada] = useState(false);

  return (
    <section className="pantalla sistema" aria-labelledby="sistema-titulo">
      <header className="sistema-cabecera">
        <p className="rotulo-seccion">Sistema v4 · Pilas suave</p>
        <h1 id="sistema-titulo">Primitivas y estados</h1>
        <p className="sistema-entrada">
          Fondo crema, tarjetas blancas muy redondeadas, activo en verde pastel y acción principal en grafito.
          Pulsa el tren de la cabecera para ver todo en Modo Túnel. Datos inventados para la muestra.
        </p>
      </header>

      <Tarjeta className="sistema-bloque" aria-labelledby="s-botones">
        <h2 id="s-botones">Botones</h2>
        <p className="sistema-nota">Escala única: 32 (sm), 36 (md, escritorio; 40 táctil) y 48 (principal en móvil).</p>
        <div className="sistema-fila">
          <Boton variante="principal" tamano="sm">Principal sm</Boton>
          <Boton variante="principal">Liberar vía</Boton>
          <Boton variante="principal" tamano="lg" icono={<IconoMas tamano={18} />}>Nueva inspección</Boton>
        </div>
        <div className="sistema-fila">
          <Boton>Secundario</Boton>
          <Boton variante="fantasma">Fantasma</Boton>
          <Boton variante="suave" icono={<IconoVisto tamano={16} />}>Suave</Boton>
          <Boton variante="peligro" icono={<IconoAlerta tamano={16} />}>Revisar bloqueo</Boton>
        </div>
        <div className="sistema-fila">
          <Boton disabled>Deshabilitado</Boton>
          <Boton variante="principal" cargando={cargando} onClick={() => {
            setCargando(true);
            window.setTimeout(() => setCargando(false), 1800);
          }}>Probar carga</Boton>
          {/* Si el bloqueo fallara, el clic, Enter o Espacio mostrarían «Vía liberada» (E2E de sistema.spec.ts). */}
          <Boton aria-disabled="true" aria-describedby="sistema-bloqueado" onClick={() => setLiberada(true)}>Liberar vía</Boton>
          <span id="sistema-bloqueado" className="sistema-nota">Bloqueado: falta cerrar H-07 (sigue enfocable).</span>
          {liberada ? <span className="sistema-nota" role="status">Vía liberada</span> : null}
          <Volver to="/noche">Volver a la noche</Volver>
        </div>
        <div className="sistema-fila">
          <BotonIcono etiqueta="Avisos" insignia={2}><IconoCampana /></BotonIcono>
          <BotonIcono etiqueta="Hora de la noche"><IconoReloj /></BotonIcono>
          <BotonIcono etiqueta="Información" variante="fantasma"><IconoInfo /></BotonIcono>
          <BotonIcono etiqueta="Sin acción ahora" disabled><IconoMas /></BotonIcono>
        </div>
      </Tarjeta>

      <Tarjeta className="sistema-bloque" aria-labelledby="s-chips">
        <h2 id="s-chips">Chips de estado y pestañas</h2>
        <div className="sistema-fila">
          <Pastilla tono="activo" icono={<IconoVisto tamano={14} />}>Vía libre</Pastilla>
          <Pastilla tono="aprobado" icono={<IconoCirculoVisto tamano={14} />}>Aprobada</Pastilla>
          <Pastilla tono="conflicto" icono={<IconoAlerta tamano={14} />}>Conflicto C-2</Pastilla>
          <Pastilla tono="bloqueado" icono={<IconoOctagono tamano={14} />}>Bloqueada</Pastilla>
          <Pastilla tono="pendiente" icono={<IconoReloj tamano={14} />}>Pendiente</Pastilla>
          <Pastilla>Neutro</Pastilla>
          <Pastilla tamano="sm"><span className="dato">INT-07</span></Pastilla>
        </div>
        <div className="sistema-fila">
          <Segmentado
            etiqueta="Vista"
            opciones={[
              { valor: 'trabajos', texto: 'Trabajos', detalle: 6 },
              { valor: 'historial', texto: 'Historial', detalle: 12 },
            ]}
            valor={vista}
            alCambiar={setVista}
            grupo="sistema-vista"
          />
          <Segmentado
            etiqueta="Filtrar intervenciones"
            tono="activo"
            tamano="sm"
            opciones={[
              { valor: 'todas', texto: 'Todas' },
              { valor: 'bloqueadas', texto: 'Bloqueadas' },
              { valor: 'en-curso', texto: 'En curso' },
            ]}
            valor={filtro}
            alCambiar={setFiltro}
            grupo="sistema-filtro"
          />
        </div>
      </Tarjeta>

      <div className="sistema-rejilla">
        <Tarjeta className="sistema-bloque" aria-labelledby="s-tarjetas">
          <h2 id="s-tarjetas">Tarjetas de lista</h2>
          <ul className="sistema-lista">
            <li>
              <TarjetaEnlace
                to="/inspeccion/demo"
                titulo="Bombas de achique · Pozo P-3"
                detalle={<><span className="dato">23:40–02:10</span> · Empresa Ficticia A</>}
                fin={<Pastilla tono="bloqueado" tamano="sm" icono={<IconoOctagono tamano={14} />}>Bloqueada</Pastilla>}
              />
            </li>
            <li>
              <TarjetaEnlace
                to="/entrega"
                titulo="Catenaria · Interestación 4"
                detalle={<><span className="dato">00:15–03:30</span> · Empresa Ficticia B</>}
                fin={<Pastilla tono="activo" tamano="sm" icono={<IconoReloj tamano={14} />}>En curso</Pastilla>}
              />
            </li>
          </ul>
          <Tarjeta variante="hundida" relleno="sm">
            <p className="sistema-ruta"><span>Estación Norte</span> <span aria-hidden="true">→</span> <span>Estación Sur</span></p>
          </Tarjeta>
        </Tarjeta>

        <Tarjeta className="sistema-bloque" aria-labelledby="s-progreso">
          <h2 id="s-progreso">Progreso de la entrega</h2>
          <BarraProgreso
            etiqueta="Estado de la entrega de vía"
            pasos={pasosEntrega}
            actual={paso}
            marcador={<Mascota estado={paso === pasosEntrega.length - 1 ? 'exito' : 'en-camino'} tamano={40} />}
          />
          <div className="sistema-fila">
            <Boton tamano="sm" disabled={paso === 0} onClick={() => setPaso((p) => Math.max(0, p - 1))}>Paso anterior</Boton>
            <Boton tamano="sm" variante="suave" disabled={paso === pasosEntrega.length - 1} onClick={() => setPaso((p) => Math.min(pasosEntrega.length - 1, p + 1))}>Avanzar</Boton>
          </div>
        </Tarjeta>
      </div>

      <Tarjeta className="sistema-bloque" aria-labelledby="s-avisos">
        <h2 id="s-avisos">Avisos con mascota y popover</h2>
        <div className="sistema-avisos">
          <AnimatePresence initial={false}>
            {avisoVisible ? (
              <Aviso
                key="aviso"
                tono="conflicto"
                titulo="Conflicto nuevo en INT-07"
                ilustracion={<Mascota estado="alerta" tamano={40} />}
                accion={<Boton tamano="sm" variante="principal">Ver conflicto</Boton>}
                alCerrar={() => setAvisoVisible(false)}
                flotante
              >
                <p>Dos trabajos piden la misma vía entre <span className="dato">01:00</span> y <span className="dato">01:40</span>.</p>
              </Aviso>
            ) : null}
          </AnimatePresence>
          {!avisoVisible ? <Boton tamano="sm" onClick={() => setAvisoVisible(true)}>Mostrar aviso otra vez</Boton> : null}
          <Aviso tono="aprobado" titulo="Entrega aprobada" ilustracion={<Mascota estado="exito" tamano={40} />}>
            <p>La vía se libera a las <span className="dato">04:55</span>.</p>
          </Aviso>
          <Popover
            titulo="Detalle del turno"
            descripcion="Un popover lleva una tarea corta junto a su disparador."
            alinear="start"
            disparador={<Boton tamano="sm" iconoFinal={<IconoInfo tamano={16} />}>Abrir popover</Boton>}
          >
            <p className="sistema-nota">Escape o un clic fuera lo cierran y el foco vuelve al botón.</p>
          </Popover>
        </div>
      </Tarjeta>

      <Tarjeta className="sistema-bloque" aria-labelledby="s-indicador">
        <h2 id="s-indicador">Indicador de sincronización</h2>
        <p className="sistema-nota">Los seis estados, quietos para compararlos. El de la cabecera es el real y abre el desglose de la cola.</p>
        <ul className="sistema-indicadores">
          {estadosIndicador.map((estado) => (
            <li key={estado}><MuestraIndicador estado={estado} pendientes={estado === 'al-dia' || estado === 'consultando' ? 0 : 2} /></li>
          ))}
        </ul>
      </Tarjeta>

      <Tarjeta className="sistema-bloque" aria-labelledby="s-marca">
        <h2 id="s-marca">Marca y mascota</h2>
        <p className="sistema-nota">El rojo Metro identifica la marca y señala el instante presente con el trazo «Ahora» de la Línea.</p>
        <div className="sistema-fila">
          <LogoPilas variante="completo" />
          <LogoPilas variante="simbolo" />
          {/* Muestra quieta de los dos estados del tren: inerte para no duplicar el control «Modo Túnel» real. */}
          <span className="sistema-muestra-tren" inert aria-hidden="true">
            <TrenToggle activo={false} onCambio={() => undefined} />
            <TrenToggle activo onCambio={() => undefined} />
          </span>
          <span className="sistema-nota">Tren apagado y encendido; el de la cabecera cambia el tema.</span>
        </div>
        <ul className="sistema-mascotas">
          {estadosMascota.map((estado) => (
            <li key={estado}><Mascota estado={estado} tamano={48} /><span className="dato">{estado}</span></li>
          ))}
        </ul>
      </Tarjeta>

      <SeccionMascota />

      <Tarjeta className="sistema-bloque" aria-labelledby="s-barras">
        <h2 id="s-barras">Barra «En curso» y barra inferior</h2>
        <p className="sistema-nota">En el móvil flotan abajo; aquí se muestran en su sitio para compararlas.</p>
        <div className="sistema-barras">
          <BarraEnCurso
            fija={false}
            meta={<span className="dato">02:10</span>}
            titulo="Inspección de bombas · Pozo P-3"
            icono={<Mascota estado="trabajando" tamano={28} />}
            accion={{ texto: 'Ver', to: '/inspeccion/demo' }}
          />
          <BarraInferior etiqueta="Muestra de barra inferior" fija={false}>
            {['noche', 'inspeccion', 'entrega'].map((id) => (
              <ElementoBarraInferior
                key={id}
                texto={id === 'noche' ? 'Noche' : id === 'inspeccion' ? 'Inspección' : 'Entrega'}
                activo={destino === id}
                insignia={id === 'entrega' ? 1 : undefined}
                grupo="sistema-barra"
                onClick={() => setDestino(id)}
              />
            ))}
          </BarraInferior>
        </div>
      </Tarjeta>
    </section>
  );
}
