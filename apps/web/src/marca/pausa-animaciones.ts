import { useSyncExternalStore } from 'react';

const clave = 'pilas:pausa-animaciones';
const atributo = 'data-animaciones-pausadas';
const leerPausaServidor = () => false;
const leerPausa = () => document.documentElement.hasAttribute(atributo);

function aplicarPausa(pausadas: boolean) {
  document.documentElement.toggleAttribute(atributo, pausadas);
  window.dispatchEvent(new Event(clave));
}

// Al cargar la marca se restaura la pausa, aunque la ruta no muestre el control.
if (typeof window !== 'undefined') {
  try {
    if (localStorage.getItem(clave) === 'true') aplicarPausa(true);
  } catch {
    // La pausa sigue funcionando durante la sesión si el almacenamiento está bloqueado.
  }
  window.addEventListener('storage', (evento) => {
    if (evento.key === clave || evento.key === null) aplicarPausa(evento.newValue === 'true');
  });
}

function suscribirPausa(notificar: () => void) {
  window.addEventListener(clave, notificar);
  return () => window.removeEventListener(clave, notificar);
}

export function alternarPausaAnimaciones() {
  const pausadas = !leerPausa();
  aplicarPausa(pausadas);
  try {
    if (pausadas) localStorage.setItem(clave, 'true');
    else localStorage.removeItem(clave);
  } catch {
    // La preferencia ya se aplicó en el documento.
  }
}

export function usarPausaAnimaciones() {
  return useSyncExternalStore(suscribirPausa, leerPausa, leerPausaServidor);
}
