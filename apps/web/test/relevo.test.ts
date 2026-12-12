import { describe, expect, test } from 'vitest';
import { generarFirmaRelevo } from '../../../packages/dominio/src/relevo/crypto.js';
import { sellarSobre, verificarSobre } from '../../../packages/dominio/src/relevo/sobre.js';
import type { AlcanceLocal, CapturaPendiente, EventoPropuestoV2 } from '../src/datos/contrato-v2.js';
import { armarCabecera, elegirParaRelevo } from '../src/pantallas/relevo/seleccion.js';
import { detalleDe } from '../src/pantallas/relevo/resumen.js';

// Datos inventados para el relevo QR (TMP-128).
const alcance: AlcanceLocal = {
  servidorId: '0f8fad5b-d9cb-469f-a165-70867728950e', actorId: 'mantenedor',
  revisionPermisos: 'rev-sintetica', dispositivoId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
};
const destino = { actorId: 'supervisor', dispositivoId: 'c9e66797-7425-40de-944b-e07fc1f90ae7' };
const trabajoA = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
const trabajoB = '6fa459ea-ee8a-4ca4-894e-db77e160355e';
let contador = 0;

function captura(intervencionId: string, tipo: string, datos: EventoPropuestoV2['datos'], extra: Partial<CapturaPendiente> = {}): CapturaPendiente {
  contador += 1;
  const id = `00000000-0000-4000-8000-${String(contador).padStart(12, '0')}`;
  return {
    alcance: JSON.stringify(alcance), contexto: alcance, predecesores: [], fotos: [], sincronizadoEnServidor: null,
    ordenLocal: contador, proximoIntento: 0,
    propuesta: {
      id, dispositivoId: alcance.dispositivoId, intervencionId, versionBase: contador, tipo, datos,
      capturadoEnDispositivo: '2026-12-11T04:10:00.000Z',
    },
    ...extra,
  };
}

describe('qué viaja por el relevo QR', () => {
  test('deja fuera las capturas con foto y las posteriores del mismo trabajo, no las de otro trabajo', () => {
    const respuesta = captura(trabajoA, 'respuesta-checklist', { orden: 1, valor: true });
    const entrega = captura(trabajoA, 'entrega-registrada', { evidencias: ['a'.repeat(64)] }, { fotos: ['a'.repeat(64)] });
    const despues = captura(trabajoA, 'comentario-agregado', { texto: 'Después de la entrega' });
    const otro = captura(trabajoB, 'intervencion-iniciada', {});
    const { incluidas, esperanWifi } = elegirParaRelevo(alcance, destino, [otro, despues, entrega, respuesta], new Set());
    expect(incluidas).toEqual([respuesta, otro]);
    expect(esperanWifi).toEqual([entrega, despues]);
  });

  test('una captura con predecesor sin acuse ni sitio en el sobre espera; con acuse o en el sobre, viaja', () => {
    const base = captura(trabajoA, 'intervencion-iniciada', {});
    const ligada = captura(trabajoB, 'hallazgo-registrado', {
      hallazgoId: '9b2e0c1a-3f4d-4e5a-8b6c-7d8e9f0a1b2c', clase: 'observacion', severidad: 'menor', descripcion: 'Holgura',
    }, { predecesores: [base.propuesta.id] });
    expect(elegirParaRelevo(alcance, destino, [base, ligada], new Set()).incluidas).toEqual([base, ligada]);
    expect(elegirParaRelevo(alcance, destino, [ligada], new Set()).esperanWifi).toEqual([ligada]);
    expect(elegirParaRelevo(alcance, destino, [ligada], new Set([base.propuesta.id])).incluidas).toEqual([ligada]);
  });

  test('las capturas que deciden etapas esperan al Wi-Fi con las posteriores de su trabajo', () => {
    const verificacion = captura(trabajoA, 'verificacion-registrada', {});
    const despues = captura(trabajoA, 'comentario-agregado', { texto: 'Tras verificar' });
    const otro = captura(trabajoB, 'respuesta-checklist', { orden: 1, valor: 3 });
    expect(elegirParaRelevo(alcance, destino, [verificacion, despues, otro], new Set())).toEqual({ incluidas: [otro], esperanWifi: [verificacion, despues], siguiente: [] });
  });

  test('respeta el máximo de eventos por sobre sin romper el orden de un trabajo', () => {
    const lista = Array.from({ length: 42 }, () => captura(trabajoA, 'comentario-agregado', { texto: 'Nota' }));
    const { incluidas, siguiente, esperanWifi } = elegirParaRelevo(alcance, destino, lista, new Set());
    expect(incluidas).toEqual(lista.slice(0, 40));
    expect(siguiente).toEqual(lista.slice(40));
    expect(esperanWifi).toEqual([]);
  });

  test('parte comentarios largos por bytes y permite continuar en el orden original', () => {
    const cola = Array.from({ length: 25 }, () => captura(trabajoA, 'comentario-agregado', { texto: '𐍈'.repeat(1000) }));
    const primerLote = elegirParaRelevo(alcance, destino, cola, new Set());
    expect(primerLote.incluidas.length).toBeGreaterThan(0);
    expect(primerLote.siguiente.length).toBeGreaterThan(0);
    const siguiente = elegirParaRelevo(alcance, destino, cola, new Set(), new Set(primerLote.incluidas.map(({ propuesta }) => propuesta.id)));
    expect([...primerLote.incluidas, ...siguiente.incluidas, ...siguiente.siguiente]).toEqual(cola);
  });

  test('arma un sobre que el verificador acepta, con el comentario en la forma del registro común', async () => {
    const lista = [captura(trabajoA, 'intervencion-iniciada', {}), captura(trabajoA, 'comentario-agregado', { texto: 'Sin novedad' })];
    const cabecera = armarCabecera(alcance, destino, lista, new Date('2026-12-11T04:12:00Z'));
    expect(cabecera.eventos[1]).toEqual({
      id: lista[1]!.propuesta.id, dispositivoId: alcance.dispositivoId, versionBase: lista[1]!.propuesta.versionBase,
      capturadoEnDispositivo: '2026-12-11T04:10:00.000Z', tipo: 'comentario-agregado',
      payload: { intervencionId: trabajoA, texto: 'Sin novedad' },
    });
    const verificado = await verificarSobre(await sellarSobre(cabecera, (await generarFirmaRelevo()).privateKey), { servidorId: alcance.servidorId });
    expect(verificado.ok && verificado.propuestas).toEqual(lista.map(({ propuesta }) => propuesta));
  });

  test('describe cada registro en lenguaje de campo para la vista previa', () => {
    expect(detalleDe(captura(trabajoA, 'respuesta-checklist', { orden: 2, valor: false }).propuesta))
      .toEqual({ accion: 'Respuesta de la lista de chequeo', detalle: 'Punto 2: No' });
    expect(detalleDe(captura(trabajoA, 'hallazgo-registrado', {
      hallazgoId: 'x', clase: 'no_conformidad', severidad: 'mayor', descripcion: 'Fuga leve',
    }).propuesta)).toEqual({ accion: 'Hallazgo', detalle: 'No conformidad mayor: Fuga leve' });
    expect(detalleDe(captura(trabajoA, 'comentario-agregado', { texto: 'Sigo' }).propuesta))
      .toEqual({ accion: 'Comentario', detalle: '«Sigo»' });
    expect(detalleDe(captura(trabajoA, 'intervencion-iniciada', {}).propuesta)).toEqual({ accion: 'Inicio del trabajo', detalle: null });
  });
});
