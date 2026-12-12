import { useEffect, useRef, useState } from 'react';
import {
  AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle,
} from '@ui-sdk/react/alert-dialog';
import { atributosBoton, Boton } from '../ui/Boton';
import { hayCapturasEnCola, sincronizarColasDelDispositivo } from './cola-dispositivo';
import { programarEnvioEnSegundoPlano } from './sync-nativo';
import './pwa.css';

function pedirPersistencia() {
  void navigator.storage?.persist?.().catch(() => undefined);
}

export function Pwa() {
  const [version, setVersion] = useState<ServiceWorker>();
  const [confirmar, setConfirmar] = useState(false);
  const [actualizando, setActualizando] = useState(false);
  const botonActualizar = useRef<HTMLButtonElement>(null);
  const versionConfirmada = useRef<ServiceWorker>(undefined);

  useEffect(() => {
    function enviarSiVisible() {
      if (document.hidden || !navigator.onLine) return;
      void sincronizarColasDelDispositivo().catch(() => {
        // El indicador muestra el estado de la cola del rol activo.
      });
    }

    enviarSiVisible();
    window.addEventListener('online', enviarSiVisible);
    document.addEventListener('visibilitychange', enviarSiVisible);
    window.addEventListener('appinstalled', pedirPersistencia);
    // El rol simulado se abre al iniciar la app. El navegador decide si concede persistencia.
    pedirPersistencia();
    return () => {
      window.removeEventListener('online', enviarSiVisible);
      document.removeEventListener('visibilitychange', enviarSiVisible);
      window.removeEventListener('appinstalled', pedirPersistencia);
    };
  }, []);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    const trabajadores = navigator.serviceWorker;
    let vigente = true;
    let registro: ServiceWorkerRegistration | undefined;
    let instalando: ServiceWorker | null;
    let control = trabajadores.controller;

    function revisarVersion() {
      if (registro?.active && registro.waiting) setVersion(registro.waiting);
    }

    function seguirInstalacion() {
      instalando?.removeEventListener('statechange', revisarVersion);
      instalando = registro?.installing ?? null;
      instalando?.addEventListener('statechange', revisarVersion);
    }

    function cambioControl() {
      const antes = control;
      control = trabajadores.controller;
      if (!control) return;
      if (control === versionConfirmada.current) window.location.reload();
      else if (antes) setVersion(control);
    }

    trabajadores.addEventListener('controllerchange', cambioControl);
    void trabajadores.register(import.meta.env.BASE_URL + 'sw.js', { updateViaCache: 'none' }).then((resultado) => {
      if (!vigente) return;
      registro = resultado;
      registro.addEventListener('updatefound', seguirInstalacion);
      seguirInstalacion();
      revisarVersion();
      // Da salida en segundo plano también a lo guardado por una versión anterior de la app.
      void hayCapturasEnCola().then((pendientes) => {
        if (pendientes) programarEnvioEnSegundoPlano();
      }).catch(() => undefined);
    }).catch((error: unknown) => console.error('No se pudo preparar Pilas para usar sin conexión.', error));

    return () => {
      vigente = false;
      trabajadores.removeEventListener('controllerchange', cambioControl);
      registro?.removeEventListener('updatefound', seguirInstalacion);
      instalando?.removeEventListener('statechange', revisarVersion);
    };
  }, []);

  function actualizar() {
    if (!version) return;
    if (navigator.serviceWorker.controller === version) {
      window.location.reload();
      return;
    }
    versionConfirmada.current = version;
    setActualizando(true);
    version.postMessage('ACTIVAR_VERSION');
  }

  if (!version) return null;

  return (
    <>
      <aside className="pwa-aviso" aria-label="Actualización de Pilas">
        <span role="status">{actualizando ? 'Cargando la versión nueva…' : 'Hay una versión nueva'}</span>
        <Boton ref={botonActualizar} onClick={() => setConfirmar(true)} disabled={actualizando}>Actualizar</Boton>
      </aside>
      <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
        <AlertDialogBackdrop className="pwa-fondo-dialogo" />
        <AlertDialogContent className="pwa-dialogo" finalFocus={() => botonActualizar.current}>
          <AlertDialogTitle>¿Actualizar Pilas?</AlertDialogTitle>
          <AlertDialogDescription>
            Pilas se recargará. La cola de este dispositivo se conserva. Guarda lo que estés editando antes de actualizar.
          </AlertDialogDescription>
          <div className="pwa-dialogo-acciones">
            <AlertDialogClose {...atributosBoton({})}>Seguir trabajando</AlertDialogClose>
            <AlertDialogClose {...atributosBoton({ variante: 'principal' })} value="confirm" action={actualizar}>
              Actualizar y recargar
            </AlertDialogClose>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
