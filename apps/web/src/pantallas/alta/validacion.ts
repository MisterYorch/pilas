import { leerPlan, type Fila } from '../../../../../packages/dominio/src/importacion/filas.js';
import { avisarDuracionCero } from '../../../../../packages/dominio/src/importacion/tiempo.js';
import { PlanEntradaV2Schema } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';

// El estándar de importación dejó la zona opcional en Excel; el alta la sigue exigiendo porque el contrato la pide.
const requeridas = ['zona', 'sistema', 'via', 'fecha_fin', 'categoria_riesgo', 'responsable'];
const sugerencias: Record<string, string> = {
  OBLIGATORIA_VACIA: 'Completa este campo.',
  VALOR_INVALIDO: 'Revisa el texto y su longitud.',
  VALOR_NO_ADMITIDO: 'Elige una de las opciones del campo.',
};

export function validarAlta(formulario: HTMLFormElement, referencia: string, fechas: Record<'fecha_inicio' | 'fecha_fin', string>) {
  const campos = new FormData(formulario);
  for (const [nombre, valor] of Object.entries(fechas)) campos.set(nombre, valor);
  const datos = Object.fromEntries([...campos].flatMap(([nombre, valor]) => {
    const texto = typeof valor === 'string' ? valor.normalize('NFC').trim() : '';
    return texto ? [[nombre, texto]] : [];
  }));
  const fila: Fila = { hoja: 'intervenciones', fila: 2, decision: 'valida', avisos: [] };
  for (const nombre of ['hora_inicio', 'hora_fin']) {
    const entradaHora = formulario.elements.namedItem(nombre);
    if (entradaHora instanceof HTMLInputElement && !entradaHora.value
      && entradaHora.parentElement?.matches('[data-slot="time-input"]:not([data-empty])')) {
      fila.avisos.push({
        codigo: 'HORA_INVALIDA', gravedad: 'error', columna: nombre, mensaje: 'Hora incompleta.',
        sugerencia: 'Completa hora y minutos (24 h) o bórrala si no consta.',
      });
    }
  }
  const leida = leerPlan(fila, {
    ...datos, numero_orden: referencia, tipo: 'mantenimiento', fuente_documento: 'Alta manual en Pilas',
  }, 'numero_orden', requeridas);
  // `leerPlan` también devuelve los campos del reporte importado (aviso, PK, cierre, checklist), que el alta no tiene.
  // Vacíos no viajan; con valor, el contrato estricto los sigue rechazando.
  const entrada = Object.fromEntries(Object.entries(leida).filter(([, valor]) => valor !== undefined));
  const plan = PlanEntradaV2Schema.safeParse(entrada);
  if (plan.success) {
    const { inicio, fin } = plan.data;
    avisarDuracionCero(fila, inicio.hora ? `${inicio.fecha}T${inicio.hora}` : null,
      fin?.hora ? `${fin.fecha}T${fin.hora}` : null);
  }
  for (const aviso of fila.avisos) {
    aviso.sugerencia = sugerencias[aviso.codigo] ?? aviso.sugerencia;
    if (aviso.codigo === 'FUERA_DE_VOCABULARIO') {
      aviso.mensaje = aviso.columna === 'empresa' ? 'La empresa no está en la lista.' : 'Valor no reconocido.';
      if (aviso.columna === 'empresa') aviso.sugerencia = 'Revisa el nombre o elige una de las empresas sugeridas.';
    }
    if (aviso.codigo === 'VALOR_NO_ADMITIDO') aviso.mensaje = 'Valor no reconocido.';
    // El registro exige un intervalo positivo y estos dos campos son obligatorios en el alta.
    if (aviso.codigo === 'DURACION_CERO' || aviso.columna === 'via' || aviso.columna === 'categoria_riesgo') {
      aviso.gravedad = 'error';
    }
  }
  return {
    plan: plan.success && !fila.avisos.some(({ gravedad }) => gravedad === 'error') ? plan.data : undefined,
    avisos: fila.avisos,
  };
}
