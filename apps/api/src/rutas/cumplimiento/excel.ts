import { contarCumplimiento, rotulosCumplimiento, rotuloTrabajoCumplimiento, type InformeCumplimiento } from '@compufest/dominio';
import type { Workbook } from 'exceljs';

export const mimeExcel = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const columnasHallazgo = [
  ['hallazgoId', 'ID de hallazgo'], ['intervencionId', 'ID de trabajo'],
  ['empresa', 'Empresa'], ['sistema', 'Sistema'], ['clase', 'Clase'], ['severidad', 'Severidad'],
  ['estado', 'Estado'], ['descripcion', 'Descripción'], ['registradoEn', 'Registro (UTC)'],
  ['cerradoEn', 'Cierre (UTC)'], ['evidenciaCantidad', 'Cantidad de evidencias'],
] as const;

function agregarHoja<Fila extends object>(
  libro: Workbook,
  nombre: string,
  filas: readonly Fila[],
  columnas: readonly (readonly [keyof Fila, string])[],
) {
  const hoja = libro.addWorksheet(nombre);
  hoja.columns = columnas.map(([, header]) => ({ header, width: Math.max(16, header.length + 4) }));
  for (const fila of filas) hoja.addRow(columnas.map(([campo]) => fila[campo]));
  return hoja;
}

export async function crearExcel(informe: InformeCumplimiento): Promise<ArrayBuffer> {
  const { default: ExcelJS } = await import('exceljs');
  const libro = new ExcelJS.Workbook();
  const { versionCriterio, corteSeq } = informe.metadatos;
  const total = { empresa: 'Total', sistema: '', ...contarCumplimiento(informe.cumplimiento), versionCriterio, corteSeq };
  const filas = [...informe.cumplimiento, total].map((fila) => ({ ...fila, sinAprobar: fila.denominador - fila.numerador }));
  const resumen = agregarHoja(libro, 'Cumplimiento', filas, [
    ['empresa', 'Empresa'], ['sistema', 'Sistema'], ['numerador', rotulosCumplimiento.aprobados],
    ['denominador', rotulosCumplimiento.elegibles], ['sinAprobar', rotulosCumplimiento.sinAprobar],
    ['excluidas', rotulosCumplimiento.cancelados], ['proporcion', 'Cumplimiento (%)'],
    ['versionCriterio', 'Versión del criterio'], ['corteSeq', 'Corte'],
  ]);
  resumen.getColumn(7).numFmt = '0.00%';
  resumen.lastRow!.font = { bold: true };

  agregarHoja(libro, 'Trabajos', informe.trabajos.map((trabajo) => ({ ...trabajo, estado: rotuloTrabajoCumplimiento(trabajo) })), [
    ['intervencionId', 'ID de trabajo'], ['referencia', 'Referencia'], ['descripcion', 'Descripción'],
    ['empresa', 'Empresa'], ['sistema', 'Sistema'], ['estado', 'Estado'],
  ]);
  agregarHoja(libro, 'Exclusiones', informe.exclusiones, [
    ['intervencionId', 'ID de trabajo'], ['empresa', 'Empresa'], ['sistema', 'Sistema'],
    ['inicioUtc', 'Inicio (UTC)'], ['codigo', 'Código'], ['motivo', 'Motivo'],
  ]);
  agregarHoja(libro, 'Hallazgos', informe.hallazgos, columnasHallazgo);
  agregarHoja(libro, 'NoConformidades', informe.noConformidades, columnasHallazgo);
  agregarHoja(libro, 'Metadatos', [informe.metadatos], [
    ['desde', 'Desde (UTC)'], ['hasta', 'Hasta sin incluir (UTC)'], ['zonaHoraria', 'Zona horaria'], ['corteSeq', 'Corte'],
    ['versionCriterio', 'Versión del criterio'], ['criterio', 'Criterio'], ['inicioIndeterminado', 'Sin hora de inicio'],
    ['exportacionVersion', 'Versión de exportación'],
  ]);
  const bytes = await libro.xlsx.writeBuffer();
  return Uint8Array.from(new Uint8Array(bytes)).buffer;
}
