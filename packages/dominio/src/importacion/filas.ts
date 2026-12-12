import { ActividadSchema, IntervencionSchema, ZonaSchema } from '../contratos/index.js';
import { claveCatalogo, ItemChecklistCatalogoSchema } from './catalogo-actividades.js';
import type { Hoja, ValorCelda } from './libro.js';
import type { FilaInforme, UbicacionOriginal } from './protocolo.js';


export const obligatorias = {
  zonas: ['codigo', 'nombre', 'tipo', 'orden_lineal'],
  actividades: ['codigo', 'empresa', 'sistema', 'descripcion'],
  checklist: ['codigo_actividad', 'orden', 'item'],
  intervenciones: ['empresa', 'tipo', 'fecha_inicio', 'descripcion'],
} satisfies Record<Hoja, string[]>;

export interface Fila extends Omit<FilaInforme, 'posicion'> {
  hoja: Hoja;
  normalizada?: unknown;
}

export type Datos = Partial<Record<string, ValorCelda>>;
const fechaIso = /^\d{4}-\d{2}-\d{2}$/;
export const horaCivil = /^([01]\d|2[0-3]):[0-5]\d$/;
export const clave = claveCatalogo;

export function error(fila: Fila, codigo: string, columna: string | null, mensaje: string, sugerencia: string) {
  fila.avisos.push({ gravedad: 'error', codigo, columna, mensaje, sugerencia });
  if (fila.decision !== 'cabecera') fila.decision = 'invalida';
}

export function aviso(fila: Fila, codigo: string, columna: string | null, mensaje: string, sugerencia: string) {
  fila.avisos.push({ gravedad: 'advertencia', codigo, columna, mensaje, sugerencia });
}

function vocabulario(fila: Fila, columna: string, opciones: readonly string[]): void {
  aviso(fila, 'FUERA_DE_VOCABULARIO', columna, 'El valor no está entre las opciones de la plantilla.', `Usa ${opciones.join(', ')}.`);
}

function lector(fila: Fila, datos: Datos, requeridas: readonly string[] = []) {
  function texto(columna: string, maximo = 2_000) {
    const valor = datos[columna];
    if (valor === undefined) return;
    if (typeof valor === 'string' && valor.length <= maximo) return valor;
    if (typeof valor === 'number') {
      error(fila, 'VALOR_INVALIDO', columna, 'Pilas leyó un número en una columna de texto.',
        'Cambia la celda al formato Texto en Excel y vuelve a escribir el valor original.');
      return;
    }
    const caracteres = maximo.toLocaleString('es-EC');
    error(fila, 'VALOR_INVALIDO', columna, typeof valor === 'string' ? `El texto supera ${caracteres} caracteres.` : 'Se esperaba texto.',
      `Escribe texto de hasta ${caracteres} caracteres en esta celda.`);
  }
  function numero(columna: string, condicion: 'entero' | 'positivo' | 'libre' = 'libre') {
    const valor = datos[columna];
    if (valor === undefined) return;
    const convertido = typeof valor === 'number' || typeof valor === 'string' ? Number(valor) : NaN;
    if (Number.isFinite(convertido) && (condicion === 'libre' || convertido > 0)
      && (condicion !== 'entero' || Number.isSafeInteger(convertido))) return convertido;
    error(fila, 'VALOR_INVALIDO', columna, 'El número no tiene el formato esperado.',
      condicion === 'entero' ? 'Escribe un número entero mayor que cero.' : 'Escribe un número válido.');
  }
  function lista(columna: string) {
    return texto(columna)?.split(';').map((valor) => valor.trim()).filter(Boolean);
  }
  function opcion<T extends string>(columna: string, opciones: readonly T[], estricta = false): T | undefined {
    const valor = datos[columna];
    if (valor === undefined) return;
    const valorTexto = typeof valor === 'string' || typeof valor === 'number' ? clave(String(valor)) : undefined;
    const elegida = opciones.find((opcion) => opcion === valorTexto);
    if (elegida) return elegida;
    if (estricta) error(fila, 'VALOR_NO_ADMITIDO', columna, 'La fila requiere un valor de la plantilla.', `Usa ${opciones.join(', ')}.`);
    else vocabulario(fila, columna, opciones);
  }
  function fecha(columna: string) {
    const valor = datos[columna];
    if (valor === undefined) return;
    const civil = typeof valor === 'object' && 'fechaExcel' in valor ? valor.fechaExcel.slice(0, 10) : valor;
    if (typeof civil === 'string' && fechaIso.test(civil)) {
      const date = new Date(`${civil}T00:00:00Z`);
      if (Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === civil) return civil;
    }
    error(fila, 'FECHA_INVALIDA', columna, 'La fecha no existe o tiene otro formato.', 'Usa una fecha válida con el formato AAAA-MM-DD.');
  }
  function hora(columna: string) {
    const valor = datos[columna];
    if (valor === undefined) return;
    let civil: unknown = valor;
    if (typeof valor === 'object' && 'fechaExcel' in valor) civil = valor.fechaExcel.slice(11, 16);
    if (typeof valor === 'number' && valor >= 0 && valor < 1) {
      const minutos = Math.round(valor * 1_440);
      civil = `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
    }
    if (typeof civil === 'string' && horaCivil.test(civil)) return civil;
    error(fila, 'HORA_INVALIDA', columna, 'La hora no tiene un formato válido.', 'Escribe una hora entre 00:00 y 23:59 con el formato HH:MM.');
  }
  function booleano(columna: string) {
    const valor = opcion(columna, ['si', 'no']);
    return valor === undefined ? null : valor === 'si';
  }
  for (const columna of [...obligatorias[fila.hoja], ...requeridas]) {
    if (datos[columna] === undefined) {
      error(fila, 'OBLIGATORIA_VACIA', columna, 'Falta un dato obligatorio.', 'Completa el dato en el reporte.');
    }
  }
  for (const [columna, valor] of Object.entries(datos)) {
    if (typeof valor === 'object' && 'noAdmitida' in valor) {
      error(fila, 'CELDA_NO_ADMITIDA', columna, 'La celda contiene una fórmula, enlace, combinación o error.', 'Sustituye la celda por su valor escrito.');
      delete datos[columna];
    }
  }
  return { texto, numero, lista, opcion, fecha, hora, booleano };
}

export function leerZona(fila: Fila, datos: Datos) {
  const l = lector(fila, datos);
  return ZonaSchema.safeParse({
    codigo: l.texto('codigo', 128), nombre: l.texto('nombre'),
    tipo: l.opcion('tipo', ['estacion', 'interestacion', 'pozo', 'patio'], true),
    ordenLineal: l.numero('orden_lineal'), estacionPadre: l.texto('estacion_padre', 128), adyacentes: l.lista('adyacentes'),
  }).data;
}

const empresas = ['CAF', 'Alstom', 'Siemens', 'CFMQ', 'EOMMT'] as const;
function empresa(fila: Fila, l: ReturnType<typeof lector>) {
  const nombre = l.texto('empresa', 128);
  if (nombre && !empresas.some((empresa) => clave(empresa) === clave(nombre))) vocabulario(fila, 'empresa', empresas);
  return nombre;
}

export function leerActividad(fila: Fila, datos: Datos) {
  const l = lector(fila, datos);
  return ActividadSchema.safeParse({
    codigo: l.texto('codigo', 128), empresa: empresa(fila, l), sistema: l.texto('sistema'), descripcion: l.texto('descripcion'),
    periodicidadTexto: l.texto('periodicidad_texto'), periodicidadDias: l.numero('periodicidad_dias', 'entero'),
    perfiles: l.lista('perfiles'), duracionMin: l.numero('duracion_min', 'positivo'), turno: l.opcion('turno', ['diurno', 'nocturno']),
    riesgo: l.texto('riesgo'), requisitosSeguridad: l.lista('requisitos_seguridad'), criterioAceptacion: l.texto('criterio_aceptacion'),
    fuenteDocumento: l.texto('fuente_documento'), fuentePagina: l.numero('fuente_pagina', 'entero'),
  }).data;
}

export function leerItem(fila: Fila, datos: Datos) {
  const l = lector(fila, datos);
  const critico = l.opcion('critico', ['si', 'no'], true);
  const tipoRespuesta = l.opcion('tipo_respuesta', ['si_no', 'medida', 'texto'], true);
  return ItemChecklistCatalogoSchema.safeParse({
    codigoActividad: l.texto('codigo_actividad', 128), orden: l.numero('orden', 'entero'), item: l.texto('item'),
    tipoRespuesta: datos.tipo_respuesta === undefined ? 'texto' : tipoRespuesta,
    unidad: l.texto('unidad'), rangoAceptable: l.texto('rango_aceptable'), critico: critico === 'si', empresa: l.texto('empresa', 128),
  }).data;
}

export function leerPlan(fila: Fila, datos: Datos, columnaOrden: string, requeridas?: readonly string[]) {
  const l = lector(fila, datos, requeridas);
  const numeroOrden = l.texto('numero_orden', 128);
  const numeroAviso = l.texto('numero_aviso', 128);
  const numeroIot = l.texto('numero_iot', 128);
  const identificadores = ['numero_orden', 'numero_aviso', 'numero_iot'];
  if (!identificadores.some((columna) => datos[columna] !== undefined)
    && !fila.avisos.some(({ columna }) => columna && identificadores.includes(columna))) {
    error(fila, 'OBLIGATORIA_VACIA', columnaOrden, 'Falta un identificador.', 'Escribe un número de orden, de aviso o de IOT.');
  }
  const pkInicio = l.texto('pk_inicio', 128);
  const pkFin = l.texto('pk_fin', 128);
  const circuito = l.texto('circuito_via', 128);
  if (pkFin && !pkInicio) error(fila, 'PK_INICIO_AUSENTE', 'pk_inicio', 'El tramo solo indica el PK final.', 'Completa el PK de inicio.');
  if (pkInicio && circuito) {
    error(fila, 'UBICACION_AMBIGUA', 'circuito_via', 'La fila contiene un PK y un circuito.', 'Deja solo el PK o solo el circuito, según el reporte.');
  }
  const ubicacionOriginal: UbicacionOriginal | undefined = pkInicio ? { tipo: 'pk', valor: pkInicio, fin: pkFin }
    : circuito ? { tipo: 'circuito_via', valor: circuito } : undefined;
  fila.ubicacionOriginal = ubicacionOriginal;
  const fechaInicio = l.fecha('fecha_inicio');
  const fechaFin = l.fecha('fecha_fin');
  const horaInicio = l.hora('hora_inicio');
  const horaFin = l.hora('hora_fin');
  if (fechaInicio && (fechaFin ?? fechaInicio) < fechaInicio) {
    error(fila, 'FIN_ANTES_DE_INICIO', 'fecha_fin', 'La fecha de fin es anterior al inicio.', 'Usa la fecha de inicio o una posterior.');
  } else if (fechaInicio && horaInicio && horaFin && (fechaFin ?? fechaInicio) === fechaInicio && horaFin < horaInicio) {
    error(fila, 'FIN_ANTES_DE_INICIO', 'hora_fin', 'La hora de fin es anterior al inicio.', 'Si termina al día siguiente, cambia también la fecha de fin.');
  }
  const documento = l.texto('fuente_documento');
  const pagina = l.numero('fuente_pagina', 'entero');
  return {
    numeroOrden, numeroAviso, numeroIot, empresa: empresa(fila, l), sistema: l.texto('sistema'),
    responsable: l.texto('responsable'), cuadrilla: l.lista('cuadrilla') ?? [],
    tipo: l.opcion('tipo', IntervencionSchema.shape.tipo.options, true),
    codigoActividad: l.texto('codigo_actividad', 128),
    inicio: { fecha: fechaInicio, hora: horaInicio },
    fin: fechaFin !== undefined || horaFin !== undefined ? { fecha: fechaFin, hora: horaFin } : undefined,
    zona: l.texto('zona', 128), via: l.opcion('via', ['1', '2', 'ambas']),
    zonasEstacion: l.texto('zonas_estacion'), categoriaRiesgo: l.opcion('categoria_riesgo', ['alta', 'media', 'baja']),
    requiereCorteTraccion: l.booleano('requiere_corte_traccion'), requiereEnergia: l.booleano('requiere_energia'),
    descripcion: l.texto('descripcion'), fuente: documento || pagina ? { documento, pagina } : undefined,
    confianza: l.opcion('confianza', ['alta', 'media', 'baja']),
    ubicacionOriginal, codigoCierre: l.texto('codigo_cierre', 128), referenciaChecklist: l.texto('referencia_checklist'),
  };
}
