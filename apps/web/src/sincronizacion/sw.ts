/// <reference lib="webworker" />

import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { hayCapturasEnCola, sincronizarColasDelDispositivo } from './cola-dispositivo.js';
import { COLA_REVISADA, ETIQUETA_COLA } from './sync-nativo.js';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  addEventListener(type: 'sync', listener: (evento: ExtendableEvent & { tag: string }) => void): void;
};

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), {
  denylist: [/^\/api(?:\/|\?|$)/],
}));

self.addEventListener('activate', (evento) => {
  evento.waitUntil(self.clients.claim());
});

self.addEventListener('message', (evento) => {
  if (evento.data === 'ACTIVAR_VERSION') evento.waitUntil(self.skipWaiting());
});

self.addEventListener('sync', (evento) => {
  if (evento.tag === ETIQUETA_COLA) evento.waitUntil(enviarCola());
});

async function enviarCola() {
  const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  // La ventana visible ya envía y muestra el progreso. El navegador conserva el reintento para cuando se cierre.
  if (ventanas.some((ventana) => ventana.visibilityState === 'visible')) {
    if (await hayCapturasEnCola()) throw new Error('Hay una ventana de Pilas enviando la cola.');
    return;
  }
  const pendientes = await sincronizarColasDelDispositivo();
  for (const ventana of ventanas) ventana.postMessage(COLA_REVISADA);
  if (pendientes) throw new Error('Quedan capturas por enviar.');
}
