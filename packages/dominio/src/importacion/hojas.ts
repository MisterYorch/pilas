import { columnas, type HojaExcel } from './libro.js';
import { aviso, clave, error, obligatorias, type Datos, type Fila } from './filas.js';

export function filasDe(hoja: HojaExcel): Array<{ fila: Fila; datos: Datos; columnaOrden: string }> {
  const mapa = new Map<number, string>();
  const vistos = new Set<string>();
  const cabecera: Fila = { hoja: hoja.nombre, fila: 1, decision: 'cabecera', avisos: [] };
  for (const [posicion, valor] of hoja.filas.find(({ fila }) => fila === 1)?.celdas ?? []) {
    const nombre = typeof valor === 'string' ? clave(valor) : '';
    if (typeof valor === 'string' && !nombre) continue;
    if (!nombre) {
      error(cabecera, 'CABECERA_INVALIDA', null, 'El encabezado contiene una celda que no es texto.', 'Escribe los nombres de las columnas en la fila 1.');
      continue;
    }
    if (vistos.has(nombre)) {
      error(cabecera, 'CABECERA_AMBIGUA', nombre, 'El nombre de la columna se repite.', 'Conserva una sola columna con este nombre.');
      continue;
    }
    vistos.add(nombre);
    if (columnas[hoja.nombre].includes(nombre)) mapa.set(posicion, nombre);
    else aviso(cabecera, 'COLUMNA_DESCONOCIDA', nombre, 'La columna no pertenece a la plantilla y se omitirá.', 'Compara el encabezado con la plantilla estándar.');
  }
  const faltantes = obligatorias[hoja.nombre].filter((columna) => !vistos.has(columna));
  const columnaOrden = ['numero_orden', 'numero_aviso', 'numero_iot'].find((columna) => vistos.has(columna));
  if (hoja.nombre === 'intervenciones') {
    if (!columnaOrden) faltantes.push('numero_orden, numero_aviso o numero_iot');
    if (!['zona', 'pk_inicio', 'circuito_via'].some((columna) => vistos.has(columna))) {
      faltantes.push('zona, pk_inicio o circuito_via');
    }
  }
  for (const columna of faltantes) {
    error(cabecera, 'COLUMNA_OBLIGATORIA', columna, `Falta la columna ${columna}.`, 'Añádela al encabezado de la tabla y vuelve a cargar el archivo.');
  }
  const invalida = cabecera.avisos.some(({ gravedad }) => gravedad === 'error');
  const filas = hoja.filas.filter(({ fila }) => fila !== 1).map(({ fila, celdas }) => ({
    fila: { hoja: hoja.nombre, fila, decision: invalida ? 'invalida' as const : 'valida' as const, avisos: [] },
    datos: Object.fromEntries(celdas.flatMap(([posicion, valor]) => {
      const nombre = mapa.get(posicion);
      const limpio = typeof valor === 'string' ? valor.normalize('NFC').trim() : valor;
      return nombre && limpio !== '' ? [[nombre, limpio]] : [];
    })) as Datos,
    columnaOrden: columnaOrden ?? 'numero_orden',
  }));
  for (const { fila, datos } of filas) {
    const ejemplo = ['codigo', 'codigo_actividad', 'numero_orden', 'numero_iot', 'numero_aviso']
      .some((columna) => typeof datos[columna] === 'string' && /^EJ-/i.test(datos[columna]))
      || (typeof datos.descripcion === 'string' && /^Ejemplo inventado\b/i.test(datos.descripcion));
    if (ejemplo) aviso(fila, 'FILA_DE_EJEMPLO', null, 'Fila de ejemplo de la plantilla.',
      'Sustituye esta fila por los datos de tu reporte antes de aplicar.');
  }
  return cabecera.avisos.length ? [{ fila: cabecera, datos: {}, columnaOrden: columnaOrden ?? 'numero_orden' }, ...filas] : filas;
}
