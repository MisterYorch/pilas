import type { Actividad, ItemChecklist, Zona } from '@compufest/dominio';
import { generarChecklist } from '../../../../packages/dominio/src/inspeccion/index.js';

// Datos inventados para el identificador sintético `demo` (ARQUITECTURA §4). No proceden del Metro.
const actividad: Actividad = {
  codigo: 'ACT-S-BOMBAS',
  empresa: 'Empresa Ficticia Bombeo',
  sistema: 'Bombeo pluvial (sintético)',
  descripcion: 'Inspección de bombas pluviales del pozo sintético',
  requisitosSeguridad: ['Tablero de bombas bloqueado y etiquetado antes de intervenir'],
};

const items: ItemChecklist[] = [
  { codigoActividad: 'ACT-S-BOMBAS', orden: 1, item: 'Presión de descarga de la bomba 1', tipoRespuesta: 'medida', unidad: 'bar', rangoAceptable: '2,5 a 3,5', critico: true },
  { codigoActividad: 'ACT-S-BOMBAS', orden: 2, item: 'Arranque automático por flotador', tipoRespuesta: 'si_no', critico: true },
  { codigoActividad: 'ACT-S-BOMBAS', orden: 3, item: 'Motor sin ruido ni vibración anómala', tipoRespuesta: 'si_no', critico: false },
  { codigoActividad: 'ACT-S-BOMBAS', orden: 4, item: 'Válvula de retención sin fugas', tipoRespuesta: 'si_no', critico: true },
  { codigoActividad: 'ACT-S-BOMBAS', orden: 5, item: 'Corriente de arranque del motor', tipoRespuesta: 'medida', unidad: 'A', rangoAceptable: '0 a 18', critico: false },
];

const zona: Zona = { codigo: 'POZ-S-1', nombre: 'Pozo de bombeo sintético 1', tipo: 'pozo', ordenLineal: 5 };

export function proyeccionDemo() {
  return {
    id: 'demo',
    version: 1,
    ultimoSeq: '0',
    estado: 'planificada',
    planResuelto: {
      entrada: {
        numeroIot: 'IOT-S-003',
        empresa: actividad.empresa,
        sistema: actividad.sistema,
        tipo: 'inspeccion',
        codigoActividad: actividad.codigo,
        descripcion: actividad.descripcion,
        zona: zona.codigo,
        inicio: { fecha: '2026-12-10', hora: '01:30' },
        fin: { fecha: '2026-12-10', hora: '03:00' },
        confianza: 'media',
      },
      zona,
      inicioUtc: '2026-12-10T06:30:00.000Z',
      finUtc: '2026-12-10T08:00:00.000Z',
      supuestos: ['Datos inventados'],
    },
    versionCatalogo: 1,
    checklist: generarChecklist(actividad, items),
    respuestas: [],
    hallazgos: [],
    custodia: [],
    evaluacionUltima: null,
  };
}
