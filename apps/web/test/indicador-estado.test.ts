import { describe, expect, it } from 'vitest';
import {
  describirEstado, estadoVisual, siguienteVisual, VISUAL_INICIAL, type EntradaVisual,
} from '../src/sincronizacion/estado-visual.js';
import { nombreTipo } from '../src/sincronizacion/desglose.js';

const base: EntradaVisual = {
  enLinea: true,
  cola: { pendientes: 0, enRevision: 0, deContextoAnterior: 0, estadoServidor: 'disponible' },
  sincronizando: false,
};

describe('estado visual del indicador de sincronización v4', () => {
  it('sin lectura de la cola todavía, consulta', () => {
    expect(estadoVisual({ ...base, cola: undefined })).toBe('consultando');
  });

  it('con red y la cola vacía, está al día después de confirmar el estado del servidor', () => {
    expect(estadoVisual(base)).toBe('al-dia');
    expect(estadoVisual({ ...base, cola: { ...base.cola!, estadoServidor: 'pendiente' } })).toBe('consultando');
  });

  it('con pendientes y red, quedan pendientes; mientras envía, sincroniza', () => {
    const cola = { ...base.cola!, pendientes: 2 };
    expect(estadoVisual({ ...base, cola })).toBe('pendientes');
    expect(estadoVisual({ ...base, cola, sincronizando: true })).toBe('sincronizando');
  });

  it('el envío se sigue viendo aunque la cola ya haya quedado vacía (el mínimo de 1,2 s lo pone el componente)', () => {
    expect(estadoVisual({ ...base, sincronizando: true })).toBe('sincronizando');
    expect(estadoVisual({ ...base, sincronizando: true, cola: { ...base.cola!, estadoServidor: 'sin-contacto' } })).toBe('error');
  });

  it('sin red gana a todo lo demás menos al error de lectura', () => {
    const cola = { ...base.cola!, pendientes: 1 };
    expect(estadoVisual({ ...base, enLinea: false, cola })).toBe('sin-senal');
    expect(estadoVisual({ ...base, enLinea: false, cola, sincronizando: true })).toBe('sin-senal');
    expect(estadoVisual({ ...base, enLinea: false, cola: undefined })).toBe('sin-senal');
    expect(estadoVisual({ ...base, enLinea: false, cola, error: 'No se pudo leer la cola local.' })).toBe('error');
  });

  it('servidor sin respuesta, cambio de sesión o capturas en revisión son error', () => {
    expect(estadoVisual({ ...base, cola: { ...base.cola!, pendientes: 1, estadoServidor: 'sin-contacto' } })).toBe('error');
    expect(estadoVisual({ ...base, cola: { ...base.cola!, estadoServidor: 'contexto-cambio' } })).toBe('error');
    expect(estadoVisual({ ...base, cola: { ...base.cola!, pendientes: 1, enRevision: 1 } })).toBe('error');
    expect(estadoVisual({ ...base, error: 'No se pudo abrir la sesión.' })).toBe('error');
  });

  it('una respuesta inválida se anuncia como un aviso y conserva el recuento de la cola', () => {
    const cola = { ...base.cola!, estadoServidor: 'respuesta-no-valida' as const };
    expect(estadoVisual({ ...base, cola })).toBe('con-avisos');
    expect(describirEstado('con-avisos', { ...base, cola })).toMatchObject({
      corto: 'Con avisos', completo: 'Sincronización con avisos', detalle: expect.stringContaining('El servidor respondió'),
    });
    expect(describirEstado('con-avisos', { ...base, cola: { ...cola, pendientes: 2 } })).toMatchObject({
      completo: 'Sincronización con avisos', insignia: 2,
    });
  });

  it('mantiene el aviso y el mismo estado visual durante el siguiente intento', () => {
    const entrada: EntradaVisual = {
      ...base, cola: { ...base.cola!, pendientes: 1, estadoServidor: 'respuesta-no-valida' },
    };
    const aviso = siguienteVisual(VISUAL_INICIAL, entrada);
    expect(aviso.estado).toBe('con-avisos');
    expect(siguienteVisual(aviso, { ...entrada, sincronizando: true })).toBe(aviso);
  });

  it('el visto se dibuja solo al pasar a «al día» desde otro estado, no al montar ni al repetirse', () => {
    const montado = siguienteVisual(VISUAL_INICIAL, base);
    expect(montado).toEqual({ estado: 'al-dia', dibujos: 0 });

    const enviando = siguienteVisual(montado, { ...base, cola: { ...base.cola!, pendientes: 1 }, sincronizando: true });
    expect(enviando).toEqual({ estado: 'sincronizando', dibujos: 0 });

    const listo = siguienteVisual(enviando, base);
    expect(listo).toEqual({ estado: 'al-dia', dibujos: 1 });
    expect(siguienteVisual(listo, base)).toBe(listo);

    const sinRed = siguienteVisual(listo, { ...base, enLinea: false });
    const vuelve = siguienteVisual(sinRed, base);
    expect(vuelve).toEqual({ estado: 'al-dia', dibujos: 2 });
  });

  it('de «consultando» a «al día» no dibuja: no hubo nada que sincronizar', () => {
    const consultando = siguienteVisual(VISUAL_INICIAL, { ...base, cola: undefined });
    expect(siguienteVisual(consultando, base)).toEqual({ estado: 'al-dia', dibujos: 0 });
  });

  it('describe cada estado con palabra, no solo con color', () => {
    const cola = { ...base.cola!, pendientes: 3 };
    expect(describirEstado('al-dia', base)).toEqual({ corto: 'Sincronizado' });
    expect(describirEstado('sincronizando', { ...base, cola })).toMatchObject({ corto: 'Sincronizando', insignia: 3 });
    expect(describirEstado('sin-senal', { ...base, enLinea: false, cola })).toMatchObject({
      corto: 'Sin red · 3', completo: 'Sin red · 3 en cola', insignia: 3,
    });
    expect(describirEstado('pendientes', { ...base, cola })).toMatchObject({ corto: '3 pendientes', insignia: 3 });
    expect(describirEstado('pendientes', { ...base, cola: { ...cola, pendientes: 1 } })).toMatchObject({ corto: '1 pendiente' });
    expect(describirEstado('error', { ...base, cola: { ...cola, estadoServidor: 'sin-contacto' } })).toMatchObject({
      corto: 'Sin respuesta', completo: 'Sin respuesta del servidor',
    });
    expect(describirEstado('error', { ...base, error: 'No se pudo abrir la sesión.' }).corto).toBe('No se pudo abrir la sesión');
    expect(describirEstado('error', { ...base, error: 'No se pudo leer la cola local.' }).corto).toBe('No se pudo leer la cola local');
    expect(describirEstado('consultando', { ...base, cola: undefined })).toMatchObject({ corto: 'Consultando', completo: 'Consultando la cola' });
  });
});

it('el desglose muestra los nombres de los eventos del registro y una etiqueta genérica para otros tipos', () => {
  expect(nombreTipo('respuesta-checklist')).toBe('Respuesta de la lista de chequeo');
  expect(nombreTipo('verificacion-registrada')).toBe('Verificación');
  expect(nombreTipo('comentario-agregado')).toBe('Comentario');
  expect(nombreTipo('checklist-respondido')).toBe('Cambio guardado');
  expect(nombreTipo('constructor')).toBe('Cambio guardado');
});
