import { createContext, useContext, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { matchPath, useLocation } from 'react-router';
import type { Aviso } from '../../../../packages/dominio/src/avisos/contrato.js';
import { AvisoEmergente } from './AvisoEmergente';
import { MascotaAnimada, TAMANOS_MASCOTA, type EstadoAnimado } from '../marca/MascotaAnimada';
import type { DatosAvisos } from './ContenidoAvisos';
import { usarPilaSinTapar } from './pila';
import { rotuloSeveridad } from './presentacion';
import { useAvisos, type SenalFlujoAvisos } from './useAvisos';
import './avisos.css';

const estadosMarca: Record<Aviso['estadoMascota'], EstadoAnimado> = {
  trabajando: 'pensando',
  alerta: 'alerta',
  exito: 'celebra',
  'sin-senal': 'sin-red',
  'en-camino': 'marcha',
};

type PropsMascota = { estado: Aviso['estadoMascota']; tamano: number };
export type OpcionesAvisos = {
  ilustrar?: (props: PropsMascota) => ReactNode;
  flujo?: SenalFlujoAvisos;
  cabecera?: RefObject<HTMLElement | null>;
};

const ContextoAvisos = createContext<(DatosAvisos & { setBandejaAbierta: (abierta: boolean) => void }) | null>(null);

export function ProveedorAvisos({
  children, flujo, cabecera, bandejaVisible = false, ilustrar,
}:
  OpcionesAvisos & { children: ReactNode; bandejaVisible?: boolean }) {
  const [bandejaAbierta, setBandejaAbierta] = useState(false);
  const { pathname, search } = useLocation();
  const detalle = matchPath('/entrega/:id', pathname) ?? matchPath('/trabajo/:id', pathname)
    ?? matchPath('/inspeccion/:id', pathname);
  // La ficha conserva el anuncio crítico sin un emergente sobre sus propios controles.
  const { avisos, estado, leidos, siguienteEmergente, anuncios, marcarLeidos, cerrarEmergente } =
    useAvisos(flujo, detalle?.params.id);
  const avisosDelTablero = matchPath('/trabajos', pathname) !== null
    && new URLSearchParams(search).get('seccion') === 'avisos';
  const enBandeja = bandejaVisible || bandejaAbierta || matchPath('/avisos', pathname) !== null || avisosDelTablero;
  const aviso = siguienteEmergente;
  const focoAnterior = useRef<HTMLElement>(null);
  const pila = useRef<HTMLElement>(null);

  const protegida = usarPilaSinTapar(pila, cabecera, enBandeja ? undefined : aviso?.id, Boolean(detalle));

  return (
    <ContextoAvisos value={{ avisos, estado, leidos, marcarLeidos, setBandejaAbierta }}>
      {children}
      {typeof document !== 'undefined' && createPortal(
        <>
          {(['assertive', 'polite'] as const).map((prioridad) => (
            <div key={prioridad} className="visualmente-oculto" aria-live={prioridad} aria-relevant="additions">
              {anuncios.filter(({ severidad }) => (prioridad === 'assertive') === (severidad === 'critica'))
                .map(({ id, intervencion, severidad, texto }) => (
                  <p key={id}>{rotuloSeveridad[severidad]}. {intervencion.referencia}. {texto}</p>
                ))}
            </div>
          ))}
          <section className="avisos-pila" aria-label="Avisos emergentes" hidden={enBandeja || !aviso}
            data-protegida={protegida || undefined} ref={pila}
            onFocusCapture={({ currentTarget, relatedTarget }) => {
              if (relatedTarget instanceof HTMLElement && !currentTarget.contains(relatedTarget)) {
                focoAnterior.current = relatedTarget;
              }
            }}>
            {aviso && (
              <AvisoEmergente key={aviso.id} aviso={aviso} pausado={enBandeja || protegida}
                ilustracion={ilustrar ? ilustrar({ estado: aviso.estadoMascota, tamano: TAMANOS_MASCOTA.md })
                  : <MascotaAnimada estado={estadosMarca[aviso.estadoMascota]} tamano="md" />}
                onAbrir={() => marcarLeidos([aviso.id])}
                onCerrar={() => {
                  const tarjeta = document.activeElement?.closest<HTMLElement>('.aviso-emergente');
                  if (tarjeta?.dataset.avisoId === aviso.id) {
                    const destino = focoAnterior.current?.isConnected ? focoAnterior.current
                      : document.querySelector<HTMLElement>('main[tabindex]');
                    destino?.focus({ preventScroll: true });
                  }
                  cerrarEmergente(aviso.id);
                }}
              />
            )}
          </section>
        </>,
        document.body,
      )}
    </ContextoAvisos>
  );
}

export function usarBandejaAvisos() {
  const bandeja = useContext(ContextoAvisos);
  if (!bandeja) throw new Error('La bandeja necesita ProveedorAvisos.');
  return bandeja;
}
