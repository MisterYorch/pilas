// Datos inventados (TMP-153). Un sistema de bombeo con actividades mensuales, bimestrales, trimestrales,
// semestrales y anuales, más una sin periodicidad numérica, para que «Plan preventivo · próximas fechas» tenga
// contenido en la demo. El historial deja validadas algunas ejecuciones pasadas, relativas a la noche de la demo.
export const empresaPreventiva = 'Empresa Ficticia';
export const sistemaPreventivo = 'Bombeo de drenaje';
export const zonaPreventiva = 'PZ-02';
export const fuentePreventiva = 'Datos inventados · Plan preventivo de Pilas';

/** Filas de la hoja `actividades` (columnas de la plantilla v1). */
export const actividadesPreventivas = [
  {
    codigo: 'BOM-PRE-M', descripcion: 'Medir el consumo de las bombas de drenaje',
    periodicidad_texto: 'Mensual', periodicidad_dias: 30, turno: 'nocturno', duracion_min: 90, perfiles: 'Electromecánico',
  },
  {
    codigo: 'BOM-PRE-B', descripcion: 'Probar la alarma de nivel alto del cárcamo',
    periodicidad_texto: 'Bimestral', periodicidad_dias: 60, turno: 'nocturno', duracion_min: 60, perfiles: 'Electromecánico',
  },
  {
    codigo: 'BOM-PRE-T', descripcion: 'Limpiar las rejillas del pozo de bombeo',
    periodicidad_texto: 'Trimestral', periodicidad_dias: 90, turno: 'nocturno', duracion_min: 180, perfiles: 'Mecánico;Ayudante',
  },
  {
    codigo: 'BOM-PRE-S', descripcion: 'Revisar el tablero de control de bombeo',
    periodicidad_texto: 'Semestral', periodicidad_dias: 180, turno: 'diurno', duracion_min: 120, perfiles: 'Electricista',
  },
  {
    codigo: 'BOM-PRE-A', descripcion: 'Cambiar los sellos mecánicos de las bombas',
    periodicidad_texto: 'Anual', periodicidad_dias: 365, turno: 'nocturno', duracion_min: 420, perfiles: 'Mecánico;Electromecánico',
  },
  {
    codigo: 'BOM-PRE-X', descripcion: 'Desazolvar el cárcamo tras lluvias fuertes',
    periodicidad_texto: 'Según lluvias', turno: 'nocturno', duracion_min: 240, perfiles: 'Ayudante',
  },
].map((actividad) => ({
  ...actividad, empresa: empresaPreventiva, sistema: sistemaPreventivo, riesgo: 'media', fuente_documento: fuentePreventiva,
}));

/**
 * Ejecuciones validadas: días antes de la noche de la demo. La bimestral queda sin historial (ancla en el inicio
 * del plan) y la anual, vencida.
 */
export const historialPreventivo = [
  ['BOM-PRE-M', 24],
  ['BOM-PRE-T', 80],
  ['BOM-PRE-S', 165],
  ['BOM-PRE-A', 395],
];
