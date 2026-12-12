import { createContext, useContext } from 'react';
import type { SesionV2 } from '../../../../packages/dominio/src/sincronizacion/contrato.js';

export const roles = [
  { id: 'supervisor', nombre: 'Supervisor' },
  { id: 'mantenedor', nombre: 'Mantenedor' },
  { id: 'operador', nombre: 'Operador' },
] as const;

export type RolSimulado = typeof roles[number]['id'];
export const ContextoRolSimulado = createContext<RolSimulado>('supervisor');
export const ContextoSesionSimulada = createContext<SesionV2 | undefined>(undefined);

export function useRolSimulado(): RolSimulado {
  return useContext(ContextoRolSimulado);
}

export function useSesionSimulada() {
  return useContext(ContextoSesionSimulada);
}

// Cada pestaña conserva su selección. Una apertura en frío recupera la última selección del perfil y origen.
// Solo se guardan dos preferencias de la demo; el alcance de las copias se comprueba por separado.
const CLAVE_ROL = 'ventana-segura:rol-simulado';
const CLAVE_TUNEL = 'ventana-segura:modo-tunel';

function leerEn(almacen: 'sessionStorage' | 'localStorage', clave: string): string | null {
  try {
    return window[almacen].getItem(clave);
  } catch {
    return null;
  }
}

function leer(clave: string): string | null {
  return leerEn('sessionStorage', clave) ?? leerEn('localStorage', clave);
}

function escribir(clave: string, valor: string): void {
  for (const almacen of ['sessionStorage', 'localStorage'] as const) {
    try {
      window[almacen].setItem(clave, valor);
    } catch {
      // Si el navegador bloquea un almacén, aún queda la otra opción.
    }
  }
}

export function rolGuardado(): RolSimulado {
  const valor = leer(CLAVE_ROL);
  return roles.find(({ id }) => id === valor)?.id ?? 'supervisor';
}

export function guardarRol(rol: RolSimulado): void {
  escribir(CLAVE_ROL, rol);
}

export function tunelGuardado(): boolean {
  return leer(CLAVE_TUNEL) === 'si';
}

export function guardarTunel(tunel: boolean): void {
  escribir(CLAVE_TUNEL, tunel ? 'si' : 'no');
}
