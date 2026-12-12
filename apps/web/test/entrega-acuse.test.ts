import { afterEach, expect, test } from 'vitest';
import { entornoEntrega, fotosEntrega } from '../../api/test/entrega-fixture.js';
import { VistaEntregaSchema } from '../../../packages/dominio/src/entrega/contrato.js';
import { conCorreccionConfirmada } from '../src/pantallas/entrega/evidencia.js';

// ENTREGA-CARRERA (TMP-161): tras «Guardar corrección», el hallazgo sale del acuse del registro, sin esperar a otra
// lectura. El estado que se pinta con el acuse debe ser el mismo que devuelve después la Entrega del servidor.

const entornos: Array<ReturnType<typeof entornoEntrega>> = [];
afterEach(() => { for (const entorno of entornos.splice(0)) entorno.cerrar(); });

async function vistaDe(entorno: ReturnType<typeof entornoEntrega>) {
  const respuesta = await entorno.request(`/entrega/${entorno.id}?rol=mantenedor`, { headers: await entorno.cabeceras('mantenedor') });
  expect(respuesta.status).toBe(200);
  return VistaEntregaSchema.parse(await respuesta.json());
}

test('el acuse de la corrección deja el hallazgo como lo devuelve después el servidor', async () => {
  const entorno = entornoEntrega();
  entornos.push(entorno);
  await entorno.iniciar();
  const antes = await vistaDe(entorno);
  expect(antes.proyeccion.hallazgos[0]!.correccion).toBeNull();

  const foto = await entorno.subir('mantenedor', fotosEntrega.despues);
  const ack = await entorno.confirmar('mantenedor', entorno.propuesta(antes.proyeccion.version, {
    tipo: 'hallazgo-corregido', datos: { hallazgoId: entorno.hallazgoId, descripcion: 'Perno repuesto.', evidencias: [foto] },
  }));
  const conAcuse = conCorreccionConfirmada(antes, ack);
  const despues = await vistaDe(entorno);

  // La proyección entera (hallazgo, versión, estado y ejecutores) es la que devuelve después el servidor.
  expect(conAcuse.proyeccion).toEqual(despues.proyeccion);
  expect(conAcuse.proyeccion.hallazgos[0]!.correccion?.datos.descripcion).toBe('Perno repuesto.');
  expect(conAcuse.evidenciasDisponibles).toContain(foto);
  // Sobre un trabajo verificado la corrección lo devuelve a recibido y cambia los bloqueos: manda la lectura.
  const verificada = { ...antes, proyeccion: { ...antes.proyeccion, estado: 'verificada' as const } };
  expect(conCorreccionConfirmada(verificada, ack)).toBe(verificada);
  // La lectura posterior ya la trae: el acuse no la pisa.
  expect(conCorreccionConfirmada(despues, ack)).toBe(despues);
  // Un acuse de otro trabajo o de otro tipo no cambia la vista.
  expect(conCorreccionConfirmada(antes, { ...ack, intervencionId: crypto.randomUUID() })).toBe(antes);
  expect(conCorreccionConfirmada(antes, { ...ack, tipo: 'hallazgo-cerrado' })).toBe(antes);
});
