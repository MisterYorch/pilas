import type { Intervencion, Zona } from '../contratos/index.js';
import { aviso, clave, error, type Fila } from './filas.js';

export interface Ventana {
  inicio: string;
  fin: string;
}

export interface ConfigImportacion {
  ventana?: Ventana;
  ventanasPorZona?: Record<string, Ventana>;
  zonasElectrificadas?: string[];
}

type EntradaPlan = Omit<Intervencion, 'zona'> & { zona: string };
export interface PlanResuelto {
  entrada: EntradaPlan;
  zona: Zona;
  inicioUtc: string | null;
  finUtc: string | null;
  supuestos: string[];
}

function desplazarFecha(fecha: string, dias: number) {
  const instante = new Date(`${fecha}T00:00:00Z`);
  instante.setUTCDate(instante.getUTCDate() + dias);
  return instante.toISOString().slice(0, 10);
}

function instante(fecha: string, hora: string) {
  return new Date(`${fecha}T${hora}:00-05:00`).toISOString();
}

export function avisarDuracionCero(fila: Fila, inicio: string | null, fin: string | null) {
  if (inicio && inicio === fin) {
    aviso(fila, 'DURACION_CERO', 'hora_fin', 'El intervalo tiene duración cero.', 'Comprueba las horas de inicio y fin.');
  }
}

export function resolverTiempo(entrada: EntradaPlan, zona: Zona, fila: Fila, config: ConfigImportacion): PlanResuelto {
  const ventana = config.ventanasPorZona?.[clave(zona.codigo)] ?? config.ventana;
  const electrificada = config.zonasElectrificadas?.some((codigo) => clave(codigo) === clave(zona.codigo));
  const supuestos: string[] = [];
  const fecha = entrada.inicio.fecha;
  const horaInicio = entrada.inicio.hora;
  const horaFin = entrada.fin?.hora;
  const cruza = ventana && ventana.inicio > ventana.fin;
  const terminaDeMadrugada = !horaInicio && horaFin && horaFin <= (ventana?.fin ?? '') && (entrada.fin?.fecha ?? fecha) === fecha;
  const perteneceALaNocheAnterior = cruza && ((horaInicio && horaInicio < ventana.fin) || terminaDeMadrugada);
  const inicioVentana = perteneceALaNocheAnterior ? desplazarFecha(fecha, -1) : fecha;
  const finVentana = cruza ? desplazarFecha(inicioVentana, 1) : inicioVentana;
  const fechaFin = entrada.fin?.fecha ?? fecha;
  let inicioUtc = horaInicio ? instante(fecha, horaInicio) : null;
  let finUtc = horaFin ? instante(fechaFin, horaFin) : null;
  if (!horaInicio || !horaFin) {
    aviso(fila, 'HORA_NO_CONSTA', !horaInicio ? 'hora_inicio' : 'hora_fin', 'Hora no consta.',
      ventana ? 'Se usa el límite de la ventana configurada. Escribe la hora si la conoces.' : 'Escribe la hora o configura la ventana de trabajo.');
    if (!horaInicio && ventana) inicioUtc = instante(inicioVentana, ventana.inicio);
    if (!horaFin && ventana) {
      // La fecha civil se conserva en entrada. La apertura imputada nunca antecede
      // a la apertura de la ventana a la que pertenece el inicio.
      finUtc = instante(fechaFin > finVentana ? fechaFin : finVentana, ventana.fin);
    }
    supuestos.push(ventana ? 'HORAS_IMPUTADAS_VENTANA' : 'HORA_INDETERMINADA');
  }
  if (!entrada.fin?.fecha && horaFin) supuestos.push('FECHA_FIN_IGUAL_INICIO');

  if (inicioUtc && finUtc && finUtc < inicioUtc && fila.decision !== 'invalida') {
    error(fila, 'FIN_ANTES_DE_INICIO', 'hora_fin', 'El fin queda antes del inicio en la ventana configurada.', 'Comprueba la fecha y las dos horas.');
  }
  avisarDuracionCero(fila, inicioUtc, finUtc);

  if (ventana) {
    for (const [columna, hora] of [['hora_inicio', horaInicio], ['hora_fin', horaFin]] as const) {
      const dentro = hora && (cruza ? hora >= ventana.inicio || hora < ventana.fin : hora >= ventana.inicio && hora < ventana.fin);
      if (hora && !dentro && !(columna === 'hora_fin' && hora === ventana.fin)) {
        aviso(fila, 'HORARIO_DE_SERVICIO', columna, 'La hora cae en horario de servicio según la ventana configurada.', 'Comprueba el horario o programa el trabajo dentro de la ventana.');
      }
    }
  }
  if (electrificada && entrada.requiereCorteTraccion == null) {
    aviso(fila, 'CORTE_NO_CONSTA', 'requiere_corte_traccion', 'No consta si se requiere corte de tracción en esta zona electrificada.', 'Confirma el dato y escribe si o no.');
  }
  if (entrada.confianza === 'baja') {
    aviso(fila, 'CONFIANZA_BAJA', 'confianza', 'La fuente del dato tiene confianza baja.', 'Comprueba la fuente antes de usar la planificación.');
  }
  return { entrada, zona, inicioUtc, finUtc, supuestos };
}
