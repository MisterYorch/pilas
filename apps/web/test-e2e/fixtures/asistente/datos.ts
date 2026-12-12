import type { EntregaAsistente, NocheAsistente } from '../../../../../packages/dominio/src/asistente/index.js';

import type { SesionV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';

// Datos inventados para probar los contratos de los cortes.
export const fechaPrueba = '2026-12-09';
export const nochePrueba: NocheAsistente = {
  fecha: fechaPrueba, apertura: '2026-12-10T05:30', corteSeq: '9',
  zonas: [{ codigo: 'Z-1', nombre: 'Zona Ámbar' }, { codigo: 'Z-2', nombre: 'Zona Niebla' }],
  trabajos: [
    { id: 'ABC-1', orden: 'OT-1', descripcion: 'Revisar bomba de drenaje', zona: 'Z-1', inicioConsta: true },
    { id: 'ABC-2', orden: 'OT-2', descripcion: 'Verificar tablero de energía', zona: 'Z-2', inicioConsta: false },
    { id: 'ABC-3', orden: 'OT-3', descripcion: 'Comprobar ventilación', zona: 'Z-1', inicioConsta: true },
  ],
  conflictos: [
    { codigo: 'C-1', confianza: 'alta', frase: 'La revisión de la bomba coincide con la prueba de ventilación.', zonas: ['Z-1'] },
    { codigo: 'C-2', confianza: 'baja', frase: 'Hora no consta. Confirma el inicio de la verificación del tablero.', zonas: ['Z-2'] },
  ],
};
export const indicadoresPrueba = {
  metadatos: { corteSeq: '7' },
  hallazgos: [{ hallazgoId: 'H-1', intervencionId: 'ABC-1', severidad: 'crítica', estado: 'abierto' }],
};
export const entregaPrueba: EntregaAsistente = {
  id: 'ABC-1', proyeccion: { estado: 'verificada' }, liberada: false,
  bloqueosAprobacion: [{ codigo: 'R05', mensaje: 'Cierra el hallazgo crítico de la inspección.' }],
  bloqueosProximaEtapa: [],
};
const actoresPrueba: SesionV2['actores'] = [
  { id: 'supervisor', rol: 'supervisor' },
  { id: 'mantenedor', rol: 'mantenedor', empresa: 'empresa ficticia' },
  { id: 'operador', rol: 'operador' },
];
export const sesionPrueba: SesionV2 = {
  servidorId: 'c314d940-e8c1-4a16-b2c5-6b1127067334',
  revisionPermisos: '1',
  modo: 'simulado',
  actor: actoresPrueba[0]!,
  actores: actoresPrueba,
};
