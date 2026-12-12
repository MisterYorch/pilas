export const marca = 'Datos inventados';
const empresaFicticia = 'Empresa Ficticia';
const empresaTraccion = 'Cuadrilla Ejemplo';
const empresaSenales = 'Señales de Muestra';
const empresaVia = 'Rieles de Prueba';

const grupos = [
  {
    empresa: empresaFicticia, sistema: 'Bombas pluviales', tipo: 'inspeccion',
    trabajos: [
      ['PZ-01', 'Revisar la válvula de retención', 'en_curso', { critico: true }],
      ['PZ-02', 'Comprobar la alarma de nivel', 'planificada', { requiereEnergia: null }],
      ['PZ-03', 'Limpiar el flotador de arranque', 'entregada'],
      ['PZ-04', 'Inspeccionar la rejilla del sumidero', 'recibida'],
      ['PZ-05', 'Probar el alternador de bombas', 'verificada'],
      ['PZ-06', 'Purgar el colector de descarga', 'aprobada'],
    ],
  },
  {
    empresa: empresaTraccion, sistema: 'Catenaria', tipo: 'mantenimiento',
    trabajos: [
      ['INT-R-A', 'Inspeccionar el aislador de sección', 'planificada'],
      ['INT-A-L', 'Revisar el seccionador de tracción', 'planificada', { requiereCorteTraccion: true }],
      ['INT-N-R', 'Revisar el tensor de catenaria', 'planificada'],
      ['INT-L-F', 'Comprobar el anclaje del hilo de contacto', 'cancelada'],
      ['INT-PR-B', 'Medir el desgaste del hilo de contacto', 'planificada', { via: '2' }],
      ['INT-B-RO', 'Inspeccionar el soporte de suspensión', 'planificada'],
    ],
  },
  {
    empresa: empresaSenales, sistema: 'Señalización', tipo: 'prueba',
    trabajos: [
      ['EST-F', 'Comprobar la indicación de parada', 'planificada'],
      ['EST-NU', 'Leer los registros del enclavamiento', 'planificada'],
      ['INT-B-RO', 'Probar la detección de vía libre', 'planificada'],
      ['EST-A', 'Verificar el retorno de indicación', 'planificada'],
      ['INT-A-L', 'Inspeccionar la caja de conexiones', 'planificada'],
      ['EST-PR', 'Realizar la prueba local de señales', 'cancelada'],
    ],
  },
  {
    empresa: empresaVia, sistema: 'Vía', tipo: 'mantenimiento',
    trabajos: [
      ['INT-R-A', 'Medir el ancho de vía', 'planificada'],
      ['INT-PR-B', 'Revisar las fijaciones de carril', 'planificada'],
      ['INT-C-NU', 'Inspeccionar una junta de carril', 'planificada'],
      ['INT-NU-LM', 'Comprobar la nivelación de vía', 'planificada'],
      ['INT-N-R', 'Inspeccionar el drenaje lateral', 'cancelada'],
      ['INT-L-F', 'Revisar las placas de apoyo', 'planificada'],
    ],
  },
  {
    empresa: empresaFicticia, sistema: 'Portones', tipo: 'prueba',
    trabajos: [
      ['PAT-01', 'Probar el desbloqueo manual', 'recibida'],
      ['EST-B', 'Ajustar el sensor de cierre', 'en_curso'],
      ['EST-L', 'Comprobar el final de carrera', 'entregada'],
      ['EST-S', 'Verificar el cierre desde el puesto local', 'verificada'],
      ['EST-A', 'Revisar las bisagras del portón de servicio', 'cancelada'],
      ['PAT-01', 'Probar la parada del portón de talleres', 'aprobada'],
    ],
  },
];

const franjas = [
  ['23:00', '23:28'], ['23:45', '00:15'], ['00:30', '01:05'],
  ['01:15', '01:55'], ['02:15', '02:45'], ['03:20', '04:05'],
];

export const trabajos = grupos.flatMap(({ empresa, sistema, tipo, trabajos: grupo }) =>
  grupo.map(([zona, descripcion, estado, opciones = {}], indice) => ({
    empresa, sistema, tipo, zona, descripcion, estado, franja: franjas[indice], ...opciones,
  })));
