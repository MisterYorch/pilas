import type { Evento, ResultadoCumplimiento } from '../contratos/index.js';
import type { ProyeccionV2 } from '../sincronizacion/contrato.js';

export interface Cumplimiento {
  evaluar(eventos: readonly Evento[]): ResultadoCumplimiento;
}

export const versionCriterio = 'plan-aprobado-v1';
export const zonaHoraria = 'America/Guayaquil';
export const rotulosCumplimiento = {
  aprobados: 'Aprobados', elegibles: 'Programados elegibles', sinAprobar: 'Sin aprobar', cancelados: 'Cancelados',
} as const;
const criterio = `${rotulosCumplimiento.aprobados} / ${rotulosCumplimiento.elegibles.toLowerCase()}. Se cuentan las aprobaciones vigentes. Se excluyen los trabajos cancelados y los que no tienen hora de inicio.`;

type Clase = 'observacion' | 'no_conformidad';
type Severidad = 'menor' | 'mayor' | 'crítica';

export interface HallazgoEnCorte {
  id: string;
  clase: Clase;
  severidad: Severidad;
  descripcion: string;
  registradoEn: string;
  cerradoEn: string | null;
  evidencias: readonly string[];
}

export interface IntervencionEnCorte {
  id: string;
  referencia: string | null;
  descripcion: string;
  empresa: string;
  sistema: string | null;
  inicioUtc: string | null;
  estado: ProyeccionV2['estado'];
  motivoCancelacion: string | null;
  hallazgos: readonly HallazgoEnCorte[];
}

interface Grupo {
  empresa: string;
  sistema: string;
}

export interface FilaCumplimiento extends Grupo {
  programadas: number;
  numerador: number;
  denominador: number;
  excluidas: number;
  proporcion: number | null;
  versionCriterio: typeof versionCriterio;
  corteSeq: string;
}

export interface FilaExclusion extends Grupo {
  intervencionId: string;
  inicioUtc: string | null;
  codigo: 'CANCELADA' | 'INICIO_INDETERMINADO';
  motivo: string;
}

export interface TrabajoCumplimiento extends Grupo {
  intervencionId: string;
  referencia: string | null;
  descripcion: string;
  estado: 'aprobado' | 'pendiente' | 'cancelado' | 'sin_hora';
  estadoCustodia?: IntervencionEnCorte['estado'];
}

export function rotuloTrabajoCumplimiento({ estado, estadoCustodia }: TrabajoCumplimiento): string {
  switch (estado) {
    case 'aprobado': return 'Aprobado';
    case 'cancelado': return 'Cancelado';
    case 'sin_hora': return 'Sin hora de inicio';
    case 'pendiente':
      if (estadoCustodia === 'planificada') return 'Sin entregar';
      if (estadoCustodia === 'entregada') return 'Entregado, pendiente de aprobación';
      if (estadoCustodia === 'recibida') return 'Recibido, pendiente de aprobación';
      if (estadoCustodia === 'verificada') return 'Verificado, pendiente de aprobación';
      return rotulosCumplimiento.sinAprobar;
  }
}

export interface FilaHallazgo extends Grupo {
  hallazgoId: string;
  intervencionId: string;
  clase: Clase;
  severidad: Severidad;
  estado: 'abierto' | 'cerrado';
  descripcion: string;
  registradoEn: string;
  cerradoEn: string | null;
  evidenciaCantidad: number;
}

export interface RangoCumplimiento {
  desde: string;
  hasta: string;
}

export interface InformeCumplimiento {
  metadatos: RangoCumplimiento & {
    zonaHoraria: typeof zonaHoraria;
    corteSeq: string;
    versionCriterio: typeof versionCriterio;
    criterio: string;
    inicioIndeterminado: number;
    exportacionVersion: 2;
  };
  cumplimiento: FilaCumplimiento[];
  trabajos: TrabajoCumplimiento[];
  exclusiones: FilaExclusion[];
  hallazgos: FilaHallazgo[];
  noConformidades: FilaHallazgo[];
}

export function contarCumplimiento(filas: readonly FilaCumplimiento[]) {
  let numerador = 0;
  let denominador = 0;
  let excluidas = 0;
  for (const fila of filas) {
    numerador += fila.numerador;
    denominador += fila.denominador;
    excluidas += fila.excluidas;
  }
  return { numerador, denominador, excluidas, proporcion: denominador === 0 ? null : numerador / denominador };
}

const comparar = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const clave = (valor: string) => valor.toLowerCase().normalize('NFC');

function rotulo(rotulos: Map<string, string>, valor: string): string {
  const normalizado = valor.trim().normalize('NFC');
  const id = clave(normalizado);
  const existente = rotulos.get(id);
  if (existente !== undefined) return existente;
  rotulos.set(id, normalizado);
  return normalizado;
}

export function evaluarCumplimiento(
  { corteSeq, intervenciones }: { corteSeq: string; intervenciones: readonly IntervencionEnCorte[] },
  rango: RangoCumplimiento,
): InformeCumplimiento {
  const empresas = new Map<string, string>();
  const sistemas = new Map<string, string>();
  const grupos = new Map<string, FilaCumplimiento>();
  const trabajos: TrabajoCumplimiento[] = [];
  const exclusiones: FilaExclusion[] = [];
  const hallazgos: FilaHallazgo[] = [];
  let inicioIndeterminado = 0;
  const desde = Date.parse(rango.desde);
  const hasta = Date.parse(rango.hasta);

  // El orden por ID hace reproducible el rótulo cuando el registro conserva variantes de capitalización.
  for (const intervencion of [...intervenciones].sort((a, b) => comparar(a.id, b.id))) {
    const { id, referencia, descripcion, inicioUtc, estado, motivoCancelacion } = intervencion;
    const inicio = inicioUtc === null ? null : Date.parse(inicioUtc);
    if (inicio !== null && (inicio < desde || inicio >= hasta)) continue;
    const empresa = rotulo(empresas, intervencion.empresa);
    const sistema = rotulo(sistemas, intervencion.sistema?.trim() || 'Sin sistema');
    const trabajo: TrabajoCumplimiento = {
      intervencionId: id, referencia, descripcion, empresa, sistema,
      estado: inicio === null ? 'sin_hora' : estado === 'cancelada' ? 'cancelado' : estado === 'aprobada' ? 'aprobado' : 'pendiente',
      estadoCustodia: estado,
    };
    trabajos.push(trabajo);

    if (inicio === null) {
      inicioIndeterminado++;
      exclusiones.push({ intervencionId: id, empresa, sistema, inicioUtc, codigo: 'INICIO_INDETERMINADO', motivo: 'Hora no consta.' });
      continue;
    }

    const idGrupo = JSON.stringify([empresa, sistema]);
    const grupo = grupos.get(idGrupo) ?? {
      empresa, sistema, programadas: 0, numerador: 0, denominador: 0,
      excluidas: 0, proporcion: null, versionCriterio, corteSeq,
    };
    grupos.set(idGrupo, grupo);
    grupo.programadas++;
    if (trabajo.estado === 'cancelado') {
      grupo.excluidas++;
      exclusiones.push({ intervencionId: id, empresa, sistema, inicioUtc, codigo: 'CANCELADA', motivo: motivoCancelacion ?? 'Motivo no consta.' });
    } else {
      grupo.denominador++;
      if (trabajo.estado === 'aprobado') grupo.numerador++;
    }

    for (const hallazgo of [...intervencion.hallazgos].sort((a, b) => comparar(a.id, b.id))) {
      hallazgos.push({
        hallazgoId: hallazgo.id, intervencionId: id, empresa, sistema,
        clase: hallazgo.clase, severidad: hallazgo.severidad,
        estado: hallazgo.cerradoEn === null ? 'abierto' : 'cerrado',
        descripcion: hallazgo.descripcion, registradoEn: hallazgo.registradoEn,
        cerradoEn: hallazgo.cerradoEn, evidenciaCantidad: new Set(hallazgo.evidencias).size,
      });
    }
  }

  const cumplimiento = [...grupos.values()]
    .sort((a, b) => comparar(clave(a.empresa), clave(b.empresa)) || comparar(clave(a.sistema), clave(b.sistema)))
    .map((fila) => ({ ...fila, proporcion: fila.denominador === 0 ? null : fila.numerador / fila.denominador }));

  return {
    metadatos: { ...rango, zonaHoraria, corteSeq, versionCriterio, criterio, inicioIndeterminado, exportacionVersion: 2 },
    cumplimiento,
    trabajos,
    exclusiones: exclusiones.sort((a, b) => comparar(a.codigo, b.codigo) || comparar(a.intervencionId, b.intervencionId)),
    hallazgos,
    noConformidades: hallazgos.filter(({ clase }) => clase === 'no_conformidad'),
  };
}
