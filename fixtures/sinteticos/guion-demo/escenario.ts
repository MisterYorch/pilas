import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { entornoEntrega, fotosEntrega } from '../../../apps/api/test/entrega-fixture.js';
import { mimeExcel } from '../../../apps/api/src/rutas/importar.js';
import { PaginaV2Schema, PlanEntradaV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { bomba, corte, generarLibro, noche, nombreLibro } from './libro.js';

export const descripcionHallazgo = 'Nivel de prueba inferior al rango sintético.';
export const descripcionCorreccion = 'Se ajustó el nivel de prueba de la bomba.';
export const rutaNoche = `/noche?noche=${noche}&cierre=22:00&apertura=05:00&confianza=alta`;

async function jsonConfirmado(respuesta: Response, accion: string) {
  if (!respuesta.ok) throw new Error(`${accion}: HTTP ${respuesta.status} ${await respuesta.text()}`);
  return respuesta.json();
}

export async function prepararEscenario() {
  // La API y el registro son reales. El fixture ya existente solo suple PUT/GET de fotos
  // mientras no estén las tablas y las rutas de evidencia de TMP-52.
  const entorno = entornoEntrega();
  try {
    const libro = await generarLibro();
    const headers = await entorno.cabeceras('supervisor');
    const formulario = new FormData();
    formulario.set('archivo', new Blob([new Uint8Array(libro)], { type: mimeExcel }), nombreLibro);
    formulario.set('id', randomUUID());
    formulario.set('versionPlantilla', '1');
    const informe = await jsonConfirmado(await entorno.request('/v2/importaciones', {
      method: 'POST', headers, body: formulario,
    }), 'Preparar Excel del guion');
    const recibo = await jsonConfirmado(await entorno.request(`/v2/importaciones/${informe.id}/aplicar`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: informe.revision }),
    }), 'Aplicar Excel del guion');
    assert.equal(recibo.filasInvalidas, 0);
    const leerEventos = async () => PaginaV2Schema.parse(await jsonConfirmado(
      await entorno.request('/v2/eventos?despues=0', { headers }), 'Leer registro del guion',
    )).eventos;
    const iniciales = await leerEventos();
    const planificado = (iot: string) => {
      const alta = iniciales.find(({ datos }) => (datos.plan as { numeroIot?: string } | undefined)?.numeroIot === iot);
      assert(alta, `El Excel debe contener ${iot}`);
      return { ...alta, intervencionId: alta.intervencionId as typeof entorno.id };
    };
    const orden = planificado(bomba.iot);
    const otraOrden = planificado(corte.iot);
    const id = orden.intervencionId;
    const hallazgoId = entorno.hallazgoId;
    const eventos = async () => (await leerEventos()).filter(({ intervencionId }) => intervencionId === id);

    async function separarTrabajos() {
      const anterior = PlanEntradaV2Schema.parse(otraOrden.datos.plan);
      await entorno.confirmar('supervisor', entorno.propuesta(otraOrden.version, {
        tipo: 'intervencion-replanificada',
        datos: { plan: { ...anterior, inicio: { fecha: noche, hora: '23:00' }, fin: { fecha: noche, hora: '23:30' } } },
      }, otraOrden.intervencionId));
    }

    async function prepararHallazgo() {
      const foto = await entorno.subir('mantenedor', fotosEntrega.antes, id);
      const hallazgo = await entorno.confirmar('mantenedor', entorno.propuesta(orden.version, {
        tipo: 'hallazgo-registrado',
        datos: { hallazgoId, clase: 'no_conformidad', severidad: 'crítica', ordenChecklist: 1,
          descripcion: descripcionHallazgo, evidencias: [foto] },
      }, id));
      await responder('mantenedor', hallazgo.version, 20);
      return foto;
    }

    async function responder(rol: 'mantenedor' | 'supervisor', version: number, nivel: number) {
      const serie = await eventos();
      let ultimo = serie.at(-1)!;
      for (const [orden, valor] of [[1, nivel], [2, true], [3, true]] as const) {
        const previa = serie.findLast(({ tipo, actor, datos }) =>
          tipo === 'respuesta-checklist' && actor.rol === rol && datos.orden === orden);
        if (previa?.datos.valor === valor) continue;
        ultimo = await entorno.confirmar(rol, entorno.propuesta(version, {
          tipo: 'respuesta-checklist', datos: { orden, valor, reemplazaEventoId: previa?.id },
        }, id));
        version = ultimo.version;
      }
      return ultimo;
    }

    return {
      entorno, libro, id, hallazgoId, eventos, separarTrabajos, prepararHallazgo, responder,
      evidenciasDir: process.env.EVIDENCIAS_DIR!,
    };
  } catch (error) {
    entorno.cerrar();
    throw error;
  }
}
