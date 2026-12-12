export const ETIQUETA_COLA = 'pilas:cola';
export const COLA_REVISADA = 'pilas:cola-revisada';

const avisosLocales = new EventTarget();
const avisosEntrePestanas = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel(COLA_REVISADA) : undefined;

export function avisarColaRevisada() {
  avisosLocales.dispatchEvent(new Event(COLA_REVISADA));
  avisosEntrePestanas?.postMessage(COLA_REVISADA);
}

export function alRevisarCola(releer: () => void) {
  const trabajador = navigator.serviceWorker;
  const alRecibir = (evento: MessageEvent) => {
    if (evento.data === COLA_REVISADA) releer();
  };
  avisosLocales.addEventListener(COLA_REVISADA, releer);
  avisosEntrePestanas?.addEventListener('message', alRecibir);
  trabajador?.addEventListener('message', alRecibir);
  return () => {
    avisosLocales.removeEventListener(COLA_REVISADA, releer);
    avisosEntrePestanas?.removeEventListener('message', alRecibir);
    trabajador?.removeEventListener('message', alRecibir);
  };
}

export function programarEnvioEnSegundoPlano() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)
    || !('SyncManager' in window)) return;
  void navigator.serviceWorker.ready.then((registro) => {
    const { sync } = registro as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } };
    return sync?.register(ETIQUETA_COLA);
  }).catch(() => {
    // Si el navegador no concede Background Sync, siguen activos los reintentos de la página.
  });
}
