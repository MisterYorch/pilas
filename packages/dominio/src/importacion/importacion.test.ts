import ExcelJS from 'exceljs';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { leerLibro, validarLibro } from './index.js';

describe('plantilla Excel v1', () => {
  it('valida el ejemplo de las cuatro hojas del estándar Pilas v1', async () => {
    const bytes = await readFile(new URL('../../../../fixtures/sinteticos/plantilla-v1/plantilla-estandar-pilas-v1.xlsx', import.meta.url));
    const contexto = { catalogo: { zonas: [], actividades: [], checklist: [] }, aliases: new Map(), planes: new Map() };
    const hojas = await leerLibro(bytes);
    const valido = validarLibro(hojas, contexto);
    expect(valido.resumen).toEqual({ validas: 4, invalidas: 0, advertencias: 4, sinCambio: 0 });
    expect(valido.filas.every(({ avisos }) => avisos.some(({ codigo }) => codigo === 'FILA_DE_EJEMPLO'))).toBe(true);
    const trabajos = hojas.find(({ nombre }) => nombre === 'intervenciones')!;
    trabajos.filas[1]!.celdas = trabajos.filas[1]!.celdas.filter(([columna]) => columna !== 3);
    const informe = validarLibro(hojas, contexto);
    expect(informe.filas.find(({ hoja }) => hoja === 'intervenciones')).toMatchObject({
      decision: 'invalida', avisos: expect.arrayContaining([expect.objectContaining({ codigo: 'OBLIGATORIA_VACIA', columna: 'empresa' })]),
    });
  });

  it('valida los ejemplos de PK y circuito en la plantilla Pilas v1.1', async () => {
    const bytes = await readFile(new URL('../../../../fixtures/sinteticos/plantilla-v1/plantilla-estandar-pilas-v1.1.xlsx', import.meta.url));
    const contexto = { catalogo: { zonas: [], actividades: [], checklist: [] }, aliases: new Map(), planes: new Map() };
    const informe = validarLibro(await leerLibro(bytes), contexto);
    expect(informe.resumen).toMatchObject({ validas: 5, invalidas: 0, advertencias: 5 });
    expect(informe.filas.filter(({ hoja }) => hoja === 'intervenciones').map(({ ubicacionOriginal }) => ubicacionOriginal)).toEqual([
      { tipo: 'pk', valor: '12+350', fin: '12+360' },
      { tipo: 'circuito_via', valor: 'CV-EJ-07' },
    ]);
  });

  it.each([
    ['celdas', 3, 2, /celdas/],
    ['filasPorHoja', 3, 2, /filas por hoja/],
    ['bytesCadenasCompartidas', 2_048, 64, /cadenas compartidas/],
    ['bytesTextoCeldas', 18, 17, /texto de las celdas/],
  ] as const)('aplica el límite de %s a un libro normal', async (limite, permitido, excedido, mensaje) => {
    const libro = new ExcelJS.Workbook();
    libro.addWorksheet('zonas').addRows([['nombre'], ['Línea'], ['Línea']]);
    const bytes = Buffer.from(await libro.xlsx.writeBuffer());
    await expect(leerLibro(bytes, { [limite]: permitido })).resolves.toHaveLength(1);
    await expect(leerLibro(bytes, { [limite]: excedido })).rejects.toMatchObject({
      codigo: 'LIMITE_EXCEDIDO', message: expect.stringMatching(mensaje),
    });
  });

  it('cuenta las celdas materializadas por una combinación', async () => {
    const libro = new ExcelJS.Workbook();
    const hoja = libro.addWorksheet('zonas');
    hoja.getCell('A1').value = 'nombre';
    hoja.mergeCells('A2:B3');
    const bytes = Buffer.from(await libro.xlsx.writeBuffer());
    await expect(leerLibro(bytes, { celdas: 4 })).rejects.toMatchObject({
      codigo: 'LIMITE_EXCEDIDO', message: expect.stringMatching(/celdas/),
    });
  });

  it('distingue enumeraciones estructurales inválidas de un aviso de vocabulario', async () => {
    const libro = new ExcelJS.Workbook();
    libro.addWorksheet('zonas').addRows([
      ['codigo', 'nombre', 'tipo', 'orden_lineal'],
      ['Z1', 'Zona de ensayo', 'estacion', 1],
      ['Z2', 'Zona de ensayo 2', 'otro', 2],
    ]);
    libro.addWorksheet('actividades').addRows([
      ['codigo', 'empresa', 'sistema', 'descripcion'], ['ACT', 'CAF', 'Prueba', 'Medir'],
    ]);
    libro.addWorksheet('checklist').addRows([
      ['codigo_actividad', 'orden', 'item', 'tipo_respuesta', 'critico'],
      ['ACT', 1, 'Punto uno', 'otro', 'no'],
      ['ACT', 2, 'Punto dos', 'texto', 'otro'],
    ]);
    libro.addWorksheet('intervenciones').addRows([
      ['numero_iot', 'empresa', 'tipo', 'fecha_inicio', 'hora_inicio', 'hora_fin', 'zona', 'descripcion'],
      ['IOT-1', 'CAF', 'otro', '2026-12-09', '22:00', '23:00', 'Z1', 'Prueba'],
      ['IOT-2', 'Empresa de ensayo', 'prueba', '2026-12-09', '22:00', '23:00', 'Z1', 'Prueba'],
    ]);
    const hojas = await leerLibro(Buffer.from(await libro.xlsx.writeBuffer()));
    const informe = validarLibro(hojas, { catalogo: { zonas: [], actividades: [], checklist: [] }, aliases: new Map(), planes: new Map() });
    expect(informe.filas.flatMap(({ hoja, fila, decision, avisos }) =>
      avisos.map(({ columna, codigo, gravedad }) => [hoja, fila, columna, codigo, gravedad, decision]),
    )).toEqual([
      ['zonas', 3, 'tipo', 'VALOR_NO_ADMITIDO', 'error', 'invalida'],
      ['checklist', 2, 'tipo_respuesta', 'VALOR_NO_ADMITIDO', 'error', 'invalida'],
      ['checklist', 3, 'critico', 'VALOR_NO_ADMITIDO', 'error', 'invalida'],
      ['intervenciones', 2, 'tipo', 'VALOR_NO_ADMITIDO', 'error', 'invalida'],
      ['intervenciones', 3, 'empresa', 'FUERA_DE_VOCABULARIO', 'advertencia', 'valida'],
    ]);
  });

  it('resuelve hojas desordenadas, conserva filas físicas y distingue rechazo de advertencia', async () => {
    const libro = new ExcelJS.Workbook();
    const planes = libro.addWorksheet('intervenciones');
    planes.addRows([
      ['numero_iot', 'empresa', 'tipo', 'fecha_inicio', 'hora_inicio', 'hora_fin', 'zona', 'descripcion', 'confianza', 'extra'],
      ['0001', 'CAF', 'prueba', new Date('2026-12-09T00:00:00Z'), '23:00', '23:15', 'Z1', 'Prueba A', 'baja'],
      [],
      ['0002', 'Empresa inventada', 'prueba', '2026-02-30', '23:00', '22:30', 'Z2', 'Prueba B'],
      ['0003', 'CAF', 'prueba', '2026-12-09', '', '02:30', 'Z1', 'Prueba C'],
    ]);
    libro.addWorksheet('zonas').addRows([
      ['codigo', 'nombre', 'tipo', 'orden_lineal'],
      ['Z1', 'Tramo de prueba', 'interestacion', 1],
    ]);
    const datos = await leerLibro(Buffer.from(await libro.xlsx.writeBuffer()));
    const informe = validarLibro(datos, { catalogo: { zonas: [], actividades: [], checklist: [] }, aliases: new Map(), planes: new Map() }, {
      ventana: { inicio: '22:00', fin: '05:00' },
      zonasElectrificadas: ['Z1'],
    });
    const filas = informe.filas.filter((fila) => fila.hoja === 'intervenciones');
    expect(filas.map((fila) => [fila.fila, fila.decision])).toEqual([
      [1, 'cabecera'], [2, 'valida'], [4, 'invalida'], [5, 'valida'],
    ]);
    expect(filas[0]?.avisos[0]).toMatchObject({ codigo: 'COLUMNA_DESCONOCIDA', columna: 'extra' });
    expect(filas[1]?.avisos.map(({ codigo }) => codigo)).toEqual(expect.arrayContaining(['CONFIANZA_BAJA', 'CORTE_NO_CONSTA']));
    expect(filas[2]?.avisos.map(({ codigo }) => codigo)).toEqual(expect.arrayContaining(['FECHA_INVALIDA', 'ZONA_INEXISTENTE', 'FUERA_DE_VOCABULARIO']));
    expect(filas[3]?.avisos.map(({ codigo }) => codigo)).toContain('HORA_NO_CONSTA');
    expect(filas[1]?.normalizada).toMatchObject({ entrada: { numeroIot: '0001', inicio: { fecha: '2026-12-09' } } });
  });

  it('lee los cuatro catálogos del libro sintético con notas generado por OpenPyXL', async () => {
    const archivo = new URL('../../../../fixtures/sinteticos/plantilla-v1/ventana-segura-sintetico-errores.xlsx', import.meta.url);
    const hojas = await leerLibro(await readFile(archivo));
    expect(hojas.map(({ nombre, filas }) => [nombre, filas.length])).toEqual([
      ['zonas', 31], ['actividades', 9], ['checklist', 16], ['intervenciones', 61],
    ]);
  });

  it('rechaza ambas filas que comparten alias y conserva la actividad y el checklist de otras filas', async () => {
    const libro = new ExcelJS.Workbook();
    libro.addWorksheet('zonas').addRows([['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z1', 'Estación de prueba', 'estacion', 1]]);
    libro.addWorksheet('actividades').addRows([['codigo', 'empresa', 'sistema', 'descripcion'], ['ACT', 'CAF', 'Prueba', 'Medir']]);
    libro.addWorksheet('checklist').addRows([['codigo_actividad', 'orden', 'item', 'tipo_respuesta'], ['ACT', 1, 'Medir', 'medida']]);
    libro.addWorksheet('intervenciones').addRows([
      ['numero_orden', 'empresa', 'tipo', 'fecha_inicio', 'zona', 'descripcion', 'codigo_actividad'],
      ['a-1', 'CAF', 'prueba', '2026-12-09', 'Z1', 'Prueba A', 'ACT'],
      ['A-1', 'caf', 'prueba', '2026-12-09', 'Z1', 'Prueba B', 'ACT'],
    ]);
    const datos = await leerLibro(Buffer.from(await libro.xlsx.writeBuffer()));
    const informe = validarLibro(datos, { catalogo: { zonas: [], actividades: [], checklist: [] }, aliases: new Map(), planes: new Map() });
    expect(informe.resumen).toMatchObject({ validas: 3, invalidas: 2 });
    expect(informe.filas.filter((fila) => fila.hoja === 'intervenciones').every((fila) => fila.avisos.some(({ codigo }) => codigo === 'ID_DUPLICADO'))).toBe(true);
  });

  it('enlaza las actividades solo con planes de su empresa y conserva las filas aptas', async () => {
    const libro = new ExcelJS.Workbook();
    libro.addWorksheet('zonas').addRows([['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z1', 'Zona de ensayo', 'estacion', 1]]);
    libro.addWorksheet('actividades').addRows([
      ['codigo', 'empresa', 'sistema', 'descripcion', 'requisitos_seguridad'],
      ['ACT', 'Taller Fictício', 'Prueba', 'Medir', 'Delimitar zona'],
    ]);
    libro.addWorksheet('intervenciones').addRows([
      ['numero_orden', 'empresa', 'tipo', 'fecha_inicio', 'zona', 'descripcion', 'codigo_actividad'],
      ['I-1', 'Segundo taller', 'prueba', '2026-12-09', 'Z1', 'Prueba A', 'ACT'],
      ['I-2', ' TALLER FICTI\u0301CIO ', 'prueba', '2026-12-09', 'Z1', 'Prueba B', 'act'],
      ['I-3', 'Segundo taller', 'prueba', '2026-12-09', 'Z1', 'Prueba C'],
    ]);
    const hojas = await leerLibro(Buffer.from(await libro.xlsx.writeBuffer()));
    const informe = validarLibro(hojas, { catalogo: { zonas: [], actividades: [], checklist: [] }, aliases: new Map(), planes: new Map() });
    const [ajena, propia, sinActividad] = informe.filas.filter(({ hoja, fila }) => hoja === 'intervenciones' && fila > 1);
    expect(ajena).toMatchObject({ decision: 'invalida', avisos: expect.arrayContaining([
      expect.objectContaining({ codigo: 'ACTIVIDAD_DE_OTRA_EMPRESA', columna: 'codigo_actividad', gravedad: 'error' }),
    ]) });
    expect(propia).toMatchObject({ decision: 'valida', normalizada: { checklist: [{ critico: true }] } });
    expect(sinActividad).toMatchObject({ decision: 'valida', normalizada: { checklist: [] } });
  });

  it('conserva ambas actividades y sus puntos propios al reutilizar un código en otra empresa', async () => {
    const actividad = { codigo: 'ACT', empresa: 'Taller Uno', sistema: 'Prueba', descripcion: 'Medir' };
    const libro = new ExcelJS.Workbook();
    libro.addWorksheet('zonas').addRows([['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z1', 'Zona de ensayo', 'estacion', 1]]);
    libro.addWorksheet('actividades').addRows([
      ['codigo', 'empresa', 'sistema', 'descripcion'], ['act', 'Taller Dos', 'Prueba', 'Verificar'],
    ]);
    libro.addWorksheet('checklist').addRows([
      ['codigo_actividad', 'orden', 'item', 'empresa'],
      ['act', 1, 'Punto del Taller Dos', ' TALLER DOS '],
      ['act', 2, 'Punto sin dueño'],
    ]);
    libro.addWorksheet('intervenciones').addRows([
      ['numero_orden', 'empresa', 'tipo', 'fecha_inicio', 'zona', 'descripcion', 'codigo_actividad'],
      ['I-1', 'Taller Uno', 'prueba', '2026-12-09', 'Z1', 'Plan A', 'ACT'],
      ['I-2', 'Taller Dos', 'prueba', '2026-12-09', 'Z1', 'Plan B', 'ACT'],
    ]);
    const hojas = await leerLibro(Buffer.from(await libro.xlsx.writeBuffer()));
    const informe = validarLibro(hojas, {
      catalogo: { zonas: [], actividades: [actividad], checklist: [
        { codigoActividad: 'ACT', orden: 1, item: 'Punto del Taller Uno', tipoRespuesta: 'texto', critico: false },
      ] }, aliases: new Map(), planes: new Map(),
    });
    expect(informe.catalogo.actividades).toMatchObject([actividad, { codigo: 'act', empresa: 'Taller Dos' }]);
    expect(informe.catalogo.checklist).toMatchObject([
      { empresa: 'Taller Uno', item: 'Punto del Taller Uno' },
      { empresa: 'Taller Dos', item: 'Punto del Taller Dos' },
    ]);
    expect(informe.filas.find(({ hoja, fila }) => hoja === 'checklist' && fila === 3)).toMatchObject({
      decision: 'invalida', avisos: expect.arrayContaining([expect.objectContaining({ codigo: 'ACTIVIDAD_AMBIGUA', columna: 'empresa' })]),
    });
    expect(informe.filas.filter(({ hoja, fila }) => hoja === 'intervenciones' && fila > 1)).toMatchObject([
      { decision: 'valida', normalizada: { checklist: [{ item: 'Punto del Taller Uno' }] } },
      { decision: 'valida', normalizada: { checklist: [{ item: 'Punto del Taller Dos' }] } },
    ]);
  });
});
