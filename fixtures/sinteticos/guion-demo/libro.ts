// Datos inventados. Las dos intervenciones coinciden en vía y horario, en zonas adyacentes.
import { createRequire } from 'node:module';
import type { Workbook } from 'exceljs';
import { columnas, type Hoja } from '../../../packages/dominio/src/importacion/libro.js';

export const LibroExcel = createRequire(import.meta.url)('exceljs/lib/doc/workbook.js') as typeof Workbook;

export const noche = '2026-12-10';
export const diaSiguiente = '2026-12-11';
export const bomba = {
  iot: 'IOT-DEMO-BOMBA', empresa: 'Empresa Ficticia', sistema: 'Bombas pluviales',
  descripcion: 'Prueba de la bomba sintética',
  control: 'Nivel del agua en el pozo (cm)',
  valvula: '¿La válvula de retención impide el retorno al detener la bomba?',
  alarma: '¿Se activa la alarma al simular un nivel alto en el pozo?',
};
export const corte = { iot: 'IOT-DEMO-CORTE', empresa: 'Cuadrilla Ejemplo', descripcion: 'Trabajo con corte de tracción' };
export const fuente = 'Datos inventados · Guion de Pilas';
export const nombreLibro = 'pilas-guion-demo.xlsx';
const actividad = 'BOM-GUION';

export async function generarLibro(opciones: { fecha?: string; empresa?: string } = {}) {
  const { fecha = noche, empresa = bomba.empresa } = opciones;
  const libro = new LibroExcel();
  libro.title = fuente;
  const horario = {
    fecha_inicio: fecha, hora_inicio: '22:30', fecha_fin: fecha, hora_fin: '23:00',
    via: '1', confianza: 'alta', fuente_documento: fuente,
  };
  const tablas: Record<Hoja, Record<string, string | number>[]> = {
    zonas: [
      { codigo: 'DEMO-A', nombre: 'Estación de prueba', tipo: 'estacion', orden_lineal: 1, adyacentes: 'DEMO-B' },
      { codigo: 'DEMO-B', nombre: 'Tramo de prueba', tipo: 'interestacion', orden_lineal: 2, adyacentes: 'DEMO-A' },
    ],
    actividades: [{
      codigo: actividad, empresa, sistema: bomba.sistema, descripcion: bomba.descripcion,
      turno: 'nocturno', criterio_aceptacion: 'Nivel del pozo entre 30 y 50 cm, sin retorno y con alarma de nivel alto operativa',
      fuente_documento: fuente,
    }],
    checklist: [
      {
        codigo_actividad: actividad, orden: 1, item: bomba.control,
        tipo_respuesta: 'medida', unidad: 'cm', rango_aceptable: '30-50', critico: 'si',
      },
      { codigo_actividad: actividad, orden: 2, item: bomba.valvula, tipo_respuesta: 'si_no', critico: 'no' },
      { codigo_actividad: actividad, orden: 3, item: bomba.alarma, tipo_respuesta: 'si_no', critico: 'no' },
    ],
    intervenciones: [
      {
        ...horario, numero_orden: 'ORD-DEMO-BOMBA', numero_iot: bomba.iot, empresa,
        sistema: bomba.sistema, descripcion: bomba.descripcion, tipo: 'prueba', codigo_actividad: actividad,
        zona: 'DEMO-A', categoria_riesgo: 'alta', requiere_corte_traccion: 'no', requiere_energia: 'si',
      },
      {
        ...horario, numero_orden: 'ORD-DEMO-CORTE', numero_iot: corte.iot, empresa: corte.empresa,
        sistema: 'Tracción', descripcion: corte.descripcion, tipo: 'mantenimiento',
        zona: 'DEMO-B', categoria_riesgo: 'baja', requiere_corte_traccion: 'si', requiere_energia: 'no',
      },
    ],
  };
  for (const nombre of Object.keys(tablas) as Hoja[]) {
    const hoja = libro.addWorksheet(nombre);
    hoja.addRow(columnas[nombre]);
    hoja.getCell('A1').note = fuente;
    for (const fila of tablas[nombre]) hoja.addRow(columnas[nombre].map((columna) => fila[columna]));
  }
  return Buffer.from(await libro.xlsx.writeBuffer());
}
