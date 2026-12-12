import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/database.js';
import { RespuestaConflictosSchema, RespuestaNocheSchema } from '../src/rutas/noche.js';
import { encabezadosPdf, filaPdf, pdfSintetico, reportePdf, tablaPdf } from './reporte-pdf-sintetico.js';
import { avisosSinteticos, libroSoloAvisos, registroParaPruebas } from './importacion-registro-fixture.js';
import { InformeSchema, ReciboSchema } from '../../../packages/dominio/src/importacion/protocolo.js';
import { PaginaV2Schema } from '../../../packages/dominio/src/sincronizacion/contrato.js';
import { reducirEventoV2 } from '../../../packages/dominio/src/sincronizacion/proyeccion.js';
import { ColaTrabajosSchema } from '../../../packages/dominio/src/sincronizacion/trabajos.js';

let db: ReturnType<typeof openDatabase>;
let app: ReturnType<typeof createApp>;
let actor: HeadersInit;
const ruta = '/v2/importaciones';

beforeEach(() => {
  db = openDatabase(':memory:');
  app = createApp(db);
  actor = registroParaPruebas(db);
  db.pragma('foreign_keys=ON');
});
afterEach(() => {
  vi.unstubAllEnvs();
  db.close();
});

async function libro(zona: boolean, filas: Array<[string, string]>) {
  const workbook = new ExcelJS.Workbook();
  if (zona) workbook.addWorksheet('zonas').addRows([
    ['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z-PRUEBA', 'Estación de prueba', 'estacion', 1],
  ]);
  workbook.addWorksheet('intervenciones').addRows([
    ['numero_orden', 'empresa', 'tipo', 'fecha_inicio', 'hora_inicio', 'hora_fin', 'zona', 'descripcion'],
    ...filas.map(([orden, fin]) => [orden, 'CAF', 'prueba', '2026-12-09', '21:00', fin, 'Z-PRUEBA', 'Ensayo sintético']),
  ]);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

function preparar(bytes: Uint8Array<ArrayBuffer>, id: string = randomUUID(), headers: HeadersInit = actor,
  nombre = 'prueba.xlsx', mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', version = '1') {
  const body = new FormData();
  body.set('archivo', new Blob([bytes], { type: mime }), nombre);
  body.set('versionPlantilla', version);
  body.set('id', id);
  return app.request(ruta, { method: 'POST', body, headers });
}

function prepararPdf(bytes: Uint8Array, id = randomUUID()) {
  return preparar(new Uint8Array(bytes), id, actor, 'reporte.pdf', 'application/pdf');
}

function aplicar(id: string, revision: string) {
  return app.request(`${ruta}/${id}/aplicar`, {
    method: 'POST', headers: { ...actor, 'Content-Type': 'application/json' }, body: JSON.stringify({ revision }),
  });
}

describe('importación v2', { timeout: 15_000 }, () => {
  it('acepta la plantilla descargable y excluye una fila con fecha imposible', async () => {
    const bytes = await readFile(new URL('../../../fixtures/sinteticos/plantilla-v1/plantilla-estandar-pilas-v1.xlsx', import.meta.url));
    const valida = await preparar(new Uint8Array(bytes));
    expect(valida.status).toBe(201);
    expect(InformeSchema.parse(await valida.json()).resumen).toMatchObject({ validas: 4, invalidas: 0 });

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const trabajos = workbook.getWorksheet('intervenciones')!;
    const columnas = trabajos.getRow(1).values as Array<string | undefined>;
    trabajos.getRow(2).getCell(columnas.indexOf('fecha_inicio')).value = '2026-02-30';
    const invalida = await preparar(new Uint8Array(await workbook.xlsx.writeBuffer()));
    expect(invalida.status).toBe(201);
    expect(InformeSchema.parse(await invalida.json()).filas.at(-1)).toMatchObject({
      decision: 'invalida', avisos: expect.arrayContaining([expect.objectContaining({ codigo: 'FECHA_INVALIDA' })]),
    });
  });

  it('propone encabezados, conserva el hueco de la hora y aplica solo las filas aptas del PDF', async () => {
    const id = randomUUID();
    const pdf = reportePdf();
    const respuesta = await prepararPdf(pdf, id);
    expect(respuesta.status).toBe(201);
    const informe = InformeSchema.parse(await respuesta.json());
    expect(informe.resumen).toMatchObject({ validas: 2, invalidas: 1 });
    expect(informe.tablasPdf).toEqual(expect.arrayContaining([
      expect.objectContaining({ hoja: 'intervenciones', columnas: expect.arrayContaining([{ encabezado: 'Nº orden', columna: 'numero_orden' }]) }),
    ]));
    const [valida, invalida] = informe.filas.filter(({ hoja }) => hoja === 'intervenciones');
    expect(valida).toMatchObject({
      decision: 'valida', pdf: { pagina: 1, celdas: expect.arrayContaining([
        ['numero_orden', 'ORD-PDF-01'], ['hora_fin', '23:20'], ['descripcion', 'Prueba sintética'],
      ]) },
      avisos: expect.arrayContaining([expect.objectContaining({ codigo: 'HORA_NO_CONSTA' })]),
    });
    expect(valida?.pdf?.celdas).not.toContainEqual(['hora_inicio', expect.anything()]);
    expect(invalida).toMatchObject({ decision: 'invalida', avisos: expect.arrayContaining([expect.objectContaining({ codigo: 'FECHA_INVALIDA' })]) });
    expect(db.prepare('SELECT COUNT(*) AS total FROM proyecciones_v2').get()).toEqual({ total: 0 });
    expect(await (await prepararPdf(pdf, id)).json()).toEqual(informe);
    const otroTipo = await preparar(new Uint8Array(pdf), id);
    expect(otroTipo.status).toBe(422);
    expect(await otroTipo.json()).toMatchObject({ error: { codigo: 'LIBRO_INVALIDO' } });
    const pagina = await app.request(`${ruta}/${id}?despues=1&limite=1`, { headers: actor });
    expect(InformeSchema.parse(await pagina.json()).filas).toEqual([valida]);
    // Los informes preparados con r1 solo guardaban el detalle dentro del contexto.
    db.prepare('UPDATE importaciones_v2 SET pdf_json = NULL WHERE id = ?').run(id);
    db.prepare('UPDATE filas_importacion_v2 SET detalle_json = NULL WHERE importacion_id = ?').run(id);
    const historico = await app.request(`${ruta}/${id}`, { headers: actor });
    expect(await historico.json()).toEqual(informe);
    const guardada = await aplicar(id, informe.revision);
    expect(guardada.status).toBe(200);
    expect(ReciboSchema.parse(await guardada.json())).toMatchObject({ filasAplicadas: 2, filasInvalidas: 1 });
    expect(db.prepare("SELECT valor FROM alias_v2 WHERE tipo = 'orden'").all()).toEqual([{ valor: 'ord-pdf-01' }]);
  });

  it('une las tablas de continuación y muestra las columnas que se omiten', async () => {
    const cabecera = [...encabezadosPdf, 'Nota interna'];
    const zona = tablaPdf([['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z-PDF', 'Estación de prueba', 'estacion', '1']]);
    const primera = tablaPdf([cabecera, [...filaPdf, 'Omitir']], 630);
    const segunda = tablaPdf([cabecera, ['ORD-OTRA-PAGINA', ...filaPdf.slice(1), 'Omitir']]);
    const respuesta = await prepararPdf(pdfSintetico([`${zona}\n${primera}`, segunda]));
    expect(respuesta.status).toBe(201);
    const informe = InformeSchema.parse(await respuesta.json());
    expect(informe.tablasPdf?.[1]?.columnas.at(-1)).toEqual({ encabezado: 'Nota interna', columna: null });
    expect(informe.filas.at(-1)).toMatchObject({ hoja: 'intervenciones', fila: 3, decision: 'valida', pdf: { pagina: 2, fila: 2 } });
    expect(informe.filas.at(-1)?.pdf?.celdas.flat()).not.toContain('Omitir');
  });

  it.each([
    ['texto corrido', pdfSintetico([tablaPdf([['Reporte semanal de mantenimiento']])])],
    ['solo imagen', pdfSintetico(['q 900 0 0 700 0 0 cm /Im0 Do Q'], true)],
    ['dos títulos para una misma columna', pdfSintetico([tablaPdf([[...encabezadosPdf, 'numero_orden'], [...filaPdf, 'OT-2']])])],
  ])('pide el Excel cuando el PDF contiene %s', async (_nombre, bytes) => {
    const respuesta = await prepararPdf(bytes);
    expect(respuesta.status).toBe(422);
    expect(await respuesta.json()).toMatchObject({
      error: { codigo: 'PDF_SIN_TABLAS', mensaje: expect.stringContaining('Página 1') },
    });
    expect(db.prepare('SELECT 1 FROM importaciones_v2').get()).toBeUndefined();
  });

  it('ignora pies y títulos y omite páginas con filas ambiguas o sin tablas', async () => {
    const zonas = tablaPdf([['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z-PDF', 'Estación de prueba', 'estacion', '1']]);
    const trabajos = tablaPdf([encabezadosPdf, filaPdf], 620);
    const pie = tablaPdf([['Pagina 2 de 6']], 40);
    const titulo = tablaPdf([['Intervenciones']], 650);
    const encabezadoHuerfano = tablaPdf([['codigo', 'empresa', 'sistema', 'descripcion']], 550);
    const continuacion = tablaPdf([['Continuación de la descripción']], 590);
    const bytes = pdfSintetico([
      zonas, `${trabajos}\n${pie}`, `${zonas}\n${titulo}\n${trabajos}`,
      'q 900 0 0 700 0 0 cm /Im0 Do Q', `${trabajos}\n${encabezadoHuerfano}`, `${trabajos}\n${continuacion}`,
    ], true);
    const respuesta = await prepararPdf(bytes);
    expect(respuesta.status).toBe(201);
    const informe = InformeSchema.parse(await respuesta.json());
    expect(informe.paginasPdfOmitidas).toEqual([
      { pagina: 4, motivo: expect.stringContaining('texto') },
      { pagina: 5, motivo: expect.stringContaining('encabezado') },
      { pagina: 6, motivo: expect.stringContaining('Continuación de la descripción') },
    ]);
    expect(informe.lineasPdfIgnoradas).toEqual([
      { pagina: 2, motivo: expect.stringContaining('Pagina 2 de 6') },
      { pagina: 3, motivo: expect.stringContaining('Intervenciones') },
    ]);
    expect(informe.filas.map(({ pdf }) => pdf?.pagina)).toEqual([1, 3, 2, 3]);
    const consulta = await app.request(`${ruta}/${informe.id}?despues=1&limite=1`, { headers: actor });
    expect(InformeSchema.parse(await consulta.json())).toMatchObject({
      paginasPdfOmitidas: informe.paginasPdfOmitidas, lineasPdfIgnoradas: informe.lineasPdfIgnoradas,
    });
  });

  it('lee todas las páginas con pie y un título entre tablas, incluso en un PDF de una sola página', async () => {
    const zonas = tablaPdf([['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z-PDF', 'Estación de prueba', 'estacion', '1']]);
    const titulo = tablaPdf([['Intervenciones']], 650);
    const primera = tablaPdf([encabezadosPdf, filaPdf], 620);
    const segunda = tablaPdf([encabezadosPdf, ['ORD-PDF-03', ...filaPdf.slice(1)]], 620);
    const pagina = `${zonas}\n${titulo}\n${primera}\n${tablaPdf([['Página 1']], 40)}`;
    const otra = `${segunda}\n${tablaPdf([['2']], 40)}`;
    for (const paginas of [[pagina], [pagina, otra]]) {
      const respuesta = await prepararPdf(pdfSintetico(paginas));
      expect(respuesta.status).toBe(201);
      const informe = InformeSchema.parse(await respuesta.json());
      expect(informe.paginasPdfOmitidas).toBeUndefined();
      expect(informe.lineasPdfIgnoradas).toHaveLength(paginas.length + 1);
      expect(informe.resumen.validas).toBe(paginas.length + 1);
    }
  });

  it('continúa la numeración al repetir el encabezado en la misma página', async () => {
    const primera = tablaPdf([encabezadosPdf, filaPdf], 700);
    const segunda = tablaPdf([encabezadosPdf, ['ORD-PDF-03', ...filaPdf.slice(1)]], 550);
    const respuesta = await prepararPdf(pdfSintetico([`${primera}\n${segunda}`]));
    expect(respuesta.status).toBe(201);
    const informe = InformeSchema.parse(await respuesta.json());
    expect(informe.filas.map(({ pdf }) => pdf && [pdf.pagina, pdf.fila])).toEqual([[1, 2], [1, 3]]);
  });

  it('acota los diagnósticos del PDF y comunica el total en la vista previa y el rechazo', async () => {
    const vacias = Array<string>(51).fill('');
    const validas = Array.from({ length: 51 }, (_, i) => [
      tablaPdf([encabezadosPdf, [`ORD-PDF-${i}`, ...filaPdf.slice(1)]]),
      tablaPdf([[`Página ${i + 1}`]], 40),
    ].join('\n'));
    const rechazo = await prepararPdf(pdfSintetico(vacias));
    expect(rechazo.status).toBe(422);
    const { error } = await rechazo.json();
    expect(error.detalles.totalPaginasPdfOmitidas).toBe(51);
    expect(error.detalles.paginasPdfOmitidas).toHaveLength(50);

    const respuesta = await prepararPdf(pdfSintetico([...vacias, ...validas]));
    expect(respuesta.status).toBe(201);
    const informe = InformeSchema.parse(await respuesta.json());
    expect(informe.totalPaginasPdfOmitidas).toBe(51);
    expect(informe.paginasPdfOmitidas).toHaveLength(50);
    expect(informe.totalLineasPdfIgnoradas).toBe(51);
    expect(informe.lineasPdfIgnoradas).toHaveLength(50);
  });

  it('omite una página con un sello girado sin perder la tabla posterior ni devolver un 500', async () => {
    const sello = 'BT /F1 10 Tf 0.8 0.6 -0.6 0.8 700 500 Tm (Copia controlada) Tj ET';
    const zonas = tablaPdf([['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z-PDF', 'Estación de prueba', 'estacion', '1']]);
    const trabajos = tablaPdf([encabezadosPdf, filaPdf], 620);
    const sola = await prepararPdf(pdfSintetico([`${trabajos}\n${sello}`]));
    expect(sola.status).toBe(422);
    const respuesta = await prepararPdf(pdfSintetico([`${trabajos}\n${sello}`, `${zonas}\n${trabajos}`]));
    expect(respuesta.status).toBe(201);
    const informe = InformeSchema.parse(await respuesta.json());
    expect(informe.paginasPdfOmitidas).toEqual([{ pagina: 1, motivo: expect.stringContaining('texto girado') }]);
    expect(informe.filas.every(({ pdf }) => pdf?.pagina === 2)).toBe(true);
    expect(informe.resumen.validas).toBe(2);
  });

  it('publica tres trabajos con solo aviso en la cola, la noche y los conflictos', async () => {
    const legado = randomUUID();
    db.prepare('INSERT INTO eventos (id, tipo, payload, creado_en) VALUES (?, ?, ?, ?)').run(
      legado, 'intervencion-programada', JSON.stringify({
        empresa: 'Aviso', numeroIot: 'caf', numeroOrden: 'av-01', tipo: 'prueba',
        descripcion: 'Plan legado sintético', confianza: 'alta', via: '1',
        inicio: { fecha: '2026-12-08', hora: '23:10' }, fin: { fecha: '2026-12-08', hora: '23:50' },
        zona: { codigo: 'Z-AVISO', nombre: 'Tramo de prueba', tipo: 'interestacion', ordenLineal: 1 },
      }), '2026-12-08T18:00:00.000Z',
    );
    const preparada = await preparar(await libroSoloAvisos(), undefined, actor, undefined, undefined, '1.1');
    expect(preparada.status).toBe(201);
    const informe = InformeSchema.parse(await preparada.json());
    expect((await aplicar(informe.id, informe.revision)).status).toBe(200);

    const cola = await app.request('/v2/trabajos?noche=2026-12-09&rol=supervisor', { headers: actor });
    expect(cola.status).toBe(200);
    const trabajos = ColaTrabajosSchema.parse(await cola.json()).grupos.flatMap((grupo) => grupo.trabajos);
    expect(trabajos.map(({ referencia }) => referencia).sort()).toEqual(avisosSinteticos);

    const noche = RespuestaNocheSchema.parse(await (await app.request('/noche?fecha=2026-12-09')).json());
    expect(noche.trabajos.map(({ orden }) => orden).sort()).toEqual(avisosSinteticos.map((aviso) => `Aviso ${aviso}`));
    const anterior = RespuestaNocheSchema.parse(await (await app.request('/noche?fecha=2026-12-08')).json());
    expect(anterior.trabajos.map(({ id }) => id)).toEqual([legado]);
    const conflictos = await app.request('/v2/conflictos?desde=2026-12-09&hasta=2026-12-10', { headers: actor });
    expect(conflictos.status).toBe(200);
    const { decisiones } = RespuestaConflictosSchema.parse(await conflictos.json());
    const implicados = new Set(decisiones.filter(({ decision }) => decision === 'conflicto').flatMap(({ intervencionIds }) => intervencionIds));
    expect(implicados).toEqual(new Set(trabajos.map(({ id }) => id)));
  });

  it('conserva PK, circuito y evidencias y cruza aviso y orden en cargas sucesivas', async () => {
    async function cargar(filas: Array<Array<string | number | null>>, conZona = false) {
      const workbook = new ExcelJS.Workbook();
      if (conZona) workbook.addWorksheet('zonas').addRows([
        ['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z-R2', 'Estación r2', 'estacion', 1],
      ]);
      workbook.addWorksheet('intervenciones').addRows([
        ['empresa', 'tipo', 'fecha_inicio', 'descripcion', 'numero_orden', 'numero_aviso', 'zona',
          'pk_inicio', 'pk_fin', 'circuito_via', 'codigo_cierre', 'referencia_checklist'],
        ...filas.map((fila) => ['CAF', 'prueba', '2026-12-09', ...fila]),
      ]);
      const respuesta = await preparar(new Uint8Array(await workbook.xlsx.writeBuffer()), undefined, actor, undefined, undefined, '1.1');
      expect(respuesta.status).toBe(201);
      const informe = InformeSchema.parse(await respuesta.json());
      expect(informe.versionPlantilla).toBe(1.1);
      return informe;
    }
    const primera = await cargar([
      ['Reporte inicial', null, 'AV-004', 'Z-R2', '012+350', '012+360', null, 'C-01', 'CH-004.pdf'],
      ['Circuito sin zona', 'OT-SIN-ZONA', null, null, null, null, 'cv-Prueba-01'],
    ], true);
    expect(primera.filas.at(-1)).toMatchObject({
      ubicacionOriginal: { tipo: 'circuito_via', valor: 'cv-Prueba-01' },
      decision: 'invalida', avisos: [expect.objectContaining({ codigo: 'UBICACION_SIN_ZONA' })],
    });
    expect((await aplicar(primera.id, primera.revision)).status).toBe(200);
    const estado = () => db.prepare("SELECT json_extract(estado_json, '$.planResuelto.entrada') AS entrada FROM proyecciones_v2")
      .all().map((fila) => JSON.parse((fila as { entrada: string }).entrada));
    expect(estado()).toEqual([expect.objectContaining({
      numeroAviso: 'AV-004', ubicacionOriginal: { tipo: 'pk', valor: '012+350', fin: '012+360' },
      codigoCierre: 'C-01', referenciaChecklist: 'CH-004.pdf',
    })]);
    const segunda = await cargar([['Cruce de ambos reportes', 'OT-004', 'AV-004', null, null, null, 'CV-04']]);
    expect(segunda.filas[0]?.decision).toBe('valida');
    expect((await aplicar(segunda.id, segunda.revision)).status).toBe(200);
    const tercera = await cargar([['Orden actualizada', 'ot-004']]);
    expect((await aplicar(tercera.id, tercera.revision)).status).toBe(200);
    expect(estado()).toEqual([expect.objectContaining({
      descripcion: 'Orden actualizada', numeroAviso: 'AV-004', codigoCierre: 'C-01',
      referenciaChecklist: 'CH-004.pdf', ubicacionOriginal: { tipo: 'circuito_via', valor: 'CV-04' },
    })]);
    const discrepancia = await cargar([['Orden distinta', 'OT-OTRA', 'AV-004']]);
    expect(discrepancia.filas[0]).toMatchObject({ decision: 'invalida',
      avisos: expect.arrayContaining([expect.objectContaining({ codigo: 'ORDEN_NO_COINCIDE' })]) });
    expect(db.prepare('SELECT COUNT(*) AS total FROM identidades_v2').get()).toEqual({ total: 1 });
    const feed = await app.request('/v2/eventos?despues=0', { headers: actor });
    const { eventos } = PaginaV2Schema.parse(await feed.json());
    expect(eventos).toHaveLength(3);
    const proyeccion = eventos.reduce<ReturnType<typeof reducirEventoV2> | undefined>(reducirEventoV2, undefined);
    expect(proyeccion?.planResuelto.entrada).toEqual(estado()[0]);

    const cambioDeAviso = await cargar([['Misma orden, otro aviso', 'OT-004', 'AV-005']]);
    expect(cambioDeAviso.filas[0]).toMatchObject({ decision: 'valida', avisos: expect.arrayContaining([
      expect.objectContaining({ codigo: 'AVISO_DISTINTO', mensaje: expect.stringContaining('AV-004') }),
    ]) });
    expect((await aplicar(cambioDeAviso.id, cambioDeAviso.revision)).status).toBe(200);
    expect(estado()).toEqual([expect.objectContaining({ numeroOrden: 'OT-004', numeroAviso: 'AV-005' })]);

    const celdasNumericas = await cargar([['Referencias como números', 123, 456, 'Z-R2', 12350, null, 107, 4711]]);
    expect(celdasNumericas.filas[0]).toMatchObject({
      decision: 'invalida',
      avisos: expect.arrayContaining(['numero_orden', 'numero_aviso', 'pk_inicio', 'circuito_via', 'codigo_cierre'].map((columna) =>
        expect.objectContaining({ columna, sugerencia: expect.stringContaining('formato Texto en Excel') }))),
    });
  });

  it.each([Buffer.from('archivo de texto'), Buffer.from('%PDF-1.4\nInválido\n%%EOF')])(
    'rechaza un archivo que se presenta como PDF sin serlo', async (bytes) => {
      const respuesta = await prepararPdf(bytes);
      expect(respuesta.status).toBe(422);
      expect(await respuesta.json()).toMatchObject({ error: { codigo: 'PDF_INVALIDO' } });
    },
  );

  it('acota el peso y la expansión del PDF sin bloquear la siguiente revisión', async () => {
    const grande = await prepararPdf(new Uint8Array(5 * 1024 * 1024 + 1));
    expect(grande.status).toBe(413);
    const comprimido = await prepararPdf(pdfSintetico([' '.repeat(32 * 1024 * 1024 + 1)]));
    expect(comprimido.status).toBe(413);
    expect(await comprimido.json()).toMatchObject({ error: { codigo: 'LIMITE_EXCEDIDO' } });
    expect((await prepararPdf(reportePdf())).status).toBe(201);
  });

  it.each([['ACTOR', 'actor'], ['INSTALACION', 'instalación']])('limita en conjunto preparar y aplicar (%s)', async (limite, ambito) => {
    vi.stubEnv(`API_TASA_IMPORTACIONES_${limite}`, '2');
    app = createApp(db);
    const bytes = await libro(true, [['ORD-TASA', '21:30']]);
    const creada = await preparar(bytes);
    expect(creada.status).toBe(201);
    const informe = InformeSchema.parse(await creada.json());
    expect((await aplicar(informe.id, informe.revision)).status).toBe(200);
    for (const respuesta of [await preparar(bytes), await aplicar(informe.id, informe.revision)]) {
      expect(respuesta.status).toBe(429);
      expect(Number(respuesta.headers.get('Retry-After'))).toBeGreaterThan(0);
      expect(await respuesta.json()).toMatchObject({ error: { codigo: 'TASA_EXCEDIDA', mensaje: expect.stringContaining(ambito) } });
    }
    expect(db.prepare("SELECT COUNT(*) AS total FROM auditoria_v2 WHERE accion LIKE 'importacion-%'").get()).toEqual({ total: 2 });
  });

  it('acota las auditorías de importaciones sin sesión reconocida', async () => {
    vi.stubEnv('API_TASA_IMPORTACIONES_INSTALACION', '1');
    app = createApp(db);
    const bytes = await libro(true, [['ORD-AUDITORIA', '21:30']]);
    for (const actorId of ['inventado-1', 'inventado-2']) {
      const respuesta = await preparar(bytes, randomUUID(), { 'X-Actor-Id': actorId });
      expect(respuesta.status).toBe(401);
    }
    expect(db.prepare("SELECT COUNT(*) AS total FROM auditoria_v2 WHERE accion LIKE 'importacion-%'").get()).toEqual({ total: 1 });
    expect((await preparar(bytes)).status).toBe(201);
  });

  it('atribuye la apertura al día siguiente al importar fechas iguales sin horas', async () => {
    vi.stubEnv('IMPORTACION_CONFIG_JSON', '');
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('zonas').addRows([
      ['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z-PRUEBA', 'Estación de prueba', 'estacion', 1],
    ]);
    workbook.addWorksheet('intervenciones').addRows([
      ['numero_orden', 'empresa', 'tipo', 'fecha_inicio', 'hora_inicio', 'fecha_fin', 'hora_fin', 'zona', 'descripcion'],
      ['ORD-SIN-HORAS', 'Empresa de prueba', 'prueba', '2026-11-18', null, '2026-11-18', null, 'Z-PRUEBA', 'Ensayo sintético'],
      ['ORD-INVERTIDA', 'Empresa de prueba', 'prueba', '2026-11-18', '23:00', '2026-11-18', '05:30', 'Z-PRUEBA', 'Ensayo sintético'],
    ]);
    const respuesta = await preparar(new Uint8Array(await workbook.xlsx.writeBuffer()));
    expect(respuesta.status).toBe(201);
    const informe = InformeSchema.parse(await respuesta.json());
    const [sinHoras, invertida] = informe.filas.filter(({ hoja }) => hoja === 'intervenciones');
    expect(sinHoras).toMatchObject({
      decision: 'valida',
      avisos: expect.arrayContaining([expect.objectContaining({ codigo: 'HORA_NO_CONSTA' })]),
    });
    expect(invertida).toMatchObject({
      decision: 'invalida',
      avisos: expect.arrayContaining([expect.objectContaining({ codigo: 'FIN_ANTES_DE_INICIO' })]),
    });
    expect((await aplicar(informe.id, informe.revision)).status).toBe(200);
    const plan = db.prepare('SELECT inicio_utc, fin_utc, estado_json FROM proyecciones_v2').get() as {
      inicio_utc: string; fin_utc: string; estado_json: string;
    };
    expect(plan).toMatchObject({ inicio_utc: '2026-11-19T04:00:00.000Z', fin_utc: '2026-11-19T10:30:00.000Z' });
    const { planResuelto } = JSON.parse(plan.estado_json);
    expect(planResuelto.entrada.inicio).toEqual({ fecha: '2026-11-18' });
    expect(planResuelto.entrada.fin).toEqual({ fecha: '2026-11-18' });
    expect(planResuelto.supuestos).toEqual(['HORAS_IMPUTADAS_VENTANA']);
  });

  it('responde con 413 al superar las filas por hoja y permite la siguiente carga', async () => {
    const workbook = new ExcelJS.Workbook();
    const hoja = workbook.addWorksheet('zonas');
    hoja.addRow(['codigo', 'nombre', 'tipo', 'orden_lineal']);
    hoja.getRow(5_001).values = ['Z-PRUEBA', 'Zona de ensayo', 'estacion', 1];
    const id = randomUUID();
    const rechazada = preparar(new Uint8Array(await workbook.xlsx.writeBuffer()), id);
    expect((await app.request('/salud')).status).toBe(200);
    const respuesta = await rechazada;
    expect(respuesta.status).toBe(413);
    expect(await respuesta.json()).toMatchObject({
      error: { codigo: 'LIMITE_EXCEDIDO', mensaje: expect.stringMatching(/filas por hoja/) },
    });
    expect(db.prepare('SELECT 1 FROM importaciones_v2 WHERE id = ?').get(id)).toBeUndefined();
    expect((await preparar(await libro(true, [['ORD-A', '21:30']]), id)).status).toBe(201);
  });

  it('usa la ventana por zona y advierte sobre el corte de tracción cuando la zona está configurada', async () => {
    vi.stubEnv('IMPORTACION_CONFIG_JSON', JSON.stringify({
      ventana: { inicio: '20:00', fin: '05:00' },
      ventanasPorZona: { ' z-prueba ': { inicio: '22:00', fin: '05:00' } },
      zonasElectrificadas: ['z-prueba'],
    }));
    const respuesta = await preparar(await libro(true, [['ORD-A', '21:30']]));
    expect(respuesta.status).toBe(201);
    const informe = InformeSchema.parse(await respuesta.json());
    expect(informe.filas.find(({ hoja }) => hoja === 'intervenciones')?.avisos).toEqual(expect.arrayContaining([
      expect.objectContaining({ codigo: 'HORARIO_DE_SERVICIO', columna: 'hora_inicio', gravedad: 'advertencia' }),
      expect.objectContaining({ codigo: 'CORTE_NO_CONSTA', columna: 'requiere_corte_traccion', gravedad: 'advertencia' }),
    ]));
  });

  it('prepara sin escribir planes, aplica el subconjunto apto y recupera una fila corregida', async () => {
    const bytes = await libro(true, [['ORD-A', '21:30'], ['ORD-B', '20:15']]);
    const creada = await preparar(bytes);
    expect(creada.status).toBe(201);
    const primera = InformeSchema.parse(await creada.json());
    expect(primera.resumen).toMatchObject({ validas: 2, invalidas: 1 });
    expect(db.prepare('SELECT 1 FROM proyecciones_v2').get()).toBeUndefined();

    const pagina = await app.request(`${ruta}/${primera.id}?limite=1`, { headers: actor });
    expect(InformeSchema.parse(await pagina.json())).toMatchObject({ siguiente: 1, hayMas: true });
    const aplicada = await aplicar(primera.id, primera.revision);
    expect(aplicada.status).toBe(200);
    const recibo = ReciboSchema.parse(await aplicada.json());
    expect(recibo).toMatchObject({ filasAplicadas: 2, filasInvalidas: 1, versionCatalogo: 1 });
    expect(await (await aplicar(primera.id, primera.revision)).json()).toEqual(recibo);
    expect((await preparar(bytes, primera.id)).status).toBe(200);

    const corregido = await libro(false, [['ORD-B', '21:45']]);
    const segunda = InformeSchema.parse(await (await preparar(corregido)).json());
    expect(segunda.resumen).toMatchObject({ validas: 1, invalidas: 0 });
    expect((await aplicar(segunda.id, segunda.revision)).status).toBe(200);
    const repetida = InformeSchema.parse(await (await preparar(corregido)).json());
    expect(repetida.resumen).toMatchObject({ sinCambio: 1, invalidas: 0 });
    expect(db.prepare('SELECT COUNT(*) AS total FROM proyecciones_v2').get()).toEqual({ total: 2 });
  });

  it('aplica un código compartido por dos empresas y omite la fila que solo tiene una actividad ajena', async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('zonas').addRows([
      ['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z-PRUEBA', 'Estación de prueba', 'estacion', 1],
    ]);
    workbook.addWorksheet('actividades').addRows([
      ['codigo', 'empresa', 'sistema', 'descripcion'],
      ['ACT-DUP', 'Taller Uno', 'Prueba', 'Actividad Uno'],
      ['act-dup', 'Taller Dos', 'Prueba', 'Actividad Dos'],
      ['ACT-UNO', 'Taller Uno', 'Prueba', 'Actividad exclusiva'],
    ]);
    workbook.addWorksheet('checklist').addRows([
      ['codigo_actividad', 'orden', 'item', 'empresa'],
      ['ACT-DUP', 1, 'Punto Uno', 'Taller Uno'], ['ACT-DUP', 1, 'Punto Dos', 'Taller Dos'],
    ]);
    workbook.addWorksheet('intervenciones').addRows([
      ['numero_orden', 'empresa', 'tipo', 'fecha_inicio', 'zona', 'descripcion', 'codigo_actividad'],
      ['ORD-DUP', 'Taller Uno', 'prueba', '2026-12-09', 'Z-PRUEBA', 'Ensayo Uno', 'act-dup'],
      ['ORD-DUP', 'Taller Dos', 'prueba', '2026-12-09', 'Z-PRUEBA', 'Ensayo Dos', 'ACT-DUP'],
      ['ORD-AJENA', 'Taller Dos', 'prueba', '2026-12-09', 'Z-PRUEBA', 'Ensayo rechazado', 'ACT-UNO'],
    ]);

    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
    const preparada = await preparar(bytes);
    expect(preparada.status).toBe(201);
    const informe = InformeSchema.parse(await preparada.json());
    expect(informe.resumen).toMatchObject({ validas: 8, invalidas: 1 });
    expect(informe.filas.at(-1)).toMatchObject({ decision: 'invalida', avisos: expect.arrayContaining([
      expect.objectContaining({ codigo: 'ACTIVIDAD_DE_OTRA_EMPRESA' }),
    ]) });
    expect((await aplicar(informe.id, informe.revision)).status).toBe(200);
    const puntos = db.prepare(`
      SELECT i.empresa_clave AS empresa, p.estado_json ->> '$.checklist[0].item' AS punto,
        json_array_length(p.estado_json, '$.checklist') AS total
      FROM proyecciones_v2 p JOIN identidades_v2 i ON i.id = p.intervencion_id ORDER BY empresa
    `).all();
    expect(puntos).toEqual([
      { empresa: 'taller dos', punto: 'Punto Dos', total: 1 },
      { empresa: 'taller uno', punto: 'Punto Uno', total: 1 },
    ]);
    expect(db.prepare("SELECT 1 FROM alias_v2 WHERE valor = 'ord-ajena'").get()).toBeUndefined();
    const repetida = InformeSchema.parse(await (await preparar(bytes)).json());
    expect(repetida.resumen).toMatchObject({ sinCambio: 8, invalidas: 1, validas: 0 });
  });

  it('conserva el comentario al reimportar una intervención modificada', async () => {
    const primera = InformeSchema.parse(await (await preparar(await libro(true, [['ORD-A', '21:30']]))).json());
    expect((await aplicar(primera.id, primera.revision)).status).toBe(200);
    const { id } = db.prepare('SELECT id FROM identidades_v2').get() as { id: string };
    const comentario = await app.request('/v2/eventos', {
      method: 'POST', headers: { ...actor, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(), dispositivoId: randomUUID(), capturadoEnDispositivo: new Date().toISOString(),
        versionBase: 1, tipo: 'comentario-agregado', payload: { intervencionId: id, texto: 'Comentario sintético.' },
      }),
    });
    expect(comentario.status).toBe(201);
    const segunda = InformeSchema.parse(await (await preparar(await libro(false, [['ORD-A', '21:45']]))).json());
    const aplicada = await aplicar(segunda.id, segunda.revision);
    expect(aplicada.status).toBe(200);
    expect(ReciboSchema.parse(await aplicada.json()).filasAplicadas).toBe(1);
    const { estado_json } = db.prepare('SELECT estado_json FROM proyecciones_v2 WHERE intervencion_id = ?').get(id) as
      { estado_json: string };
    expect(JSON.parse(estado_json)).toMatchObject({ version: 2, versionRegistro: 3, comentarios: 1, planResuelto: { entrada: { fin: { hora: '21:45' } } } });
  });

  // P2-1 (TMP-52): la importación sella la lista con los requisitos de seguridad; una lista histórica se conserva.
  it('importa la checklist con los requisitos de seguridad de la actividad y conserva una lista histórica', async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('zonas').addRows([['codigo', 'nombre', 'tipo', 'orden_lineal'], ['Z-PRUEBA', 'Estación de prueba', 'estacion', 1]]);
    workbook.addWorksheet('actividades').addRows([
      ['codigo', 'empresa', 'sistema', 'descripcion', 'requisitos_seguridad'],
      ['ACT-SEG', 'CAF', 'Prueba', 'Prueba con requisitos', 'Delimitar zona de prueba; Registrar comprobación inicial'],
    ]);
    workbook.addWorksheet('checklist').addRows([['codigo_actividad', 'orden', 'item', 'tipo_respuesta'], ['ACT-SEG', 1, 'Medir la presión', 'medida']]);
    workbook.addWorksheet('intervenciones').addRows([
      ['numero_orden', 'empresa', 'tipo', 'fecha_inicio', 'hora_inicio', 'hora_fin', 'zona', 'descripcion', 'codigo_actividad'],
      ['ORD-SEG', 'CAF', 'prueba', '2026-12-09', '21:00', '21:30', 'Z-PRUEBA', 'Ensayo sintético', 'ACT-SEG'],
    ]);
    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
    const informe = InformeSchema.parse(await (await preparar(bytes)).json());
    expect((await aplicar(informe.id, informe.revision)).status).toBe(200);
    const leer = () => db.prepare('SELECT estado_json FROM proyecciones_v2').get() as { estado_json: string };
    const { checklist } = JSON.parse(leer().estado_json) as { checklist: Array<{ orden: number; item: string; critico: boolean }> };
    expect(checklist.map(({ orden, item, critico }) => [orden, item, critico])).toEqual([
      [1, 'Medir la presión', false],
      [2, 'Requisito de seguridad: Delimitar zona de prueba', true],
      [3, 'Requisito de seguridad: Registrar comprobación inicial', true],
    ]);
    // Una lista sellada antes de este cambio (sin requisitos) no se rehace al reimportar el mismo Excel.
    db.prepare("UPDATE proyecciones_v2 SET estado_json = json_set(estado_json, '$.checklist', json(?))").run(JSON.stringify(checklist.slice(0, 1)));
    const repetida = InformeSchema.parse(await (await preparar(bytes)).json());
    // Zona, actividad, ítem y plan: nada que aplicar.
    expect(repetida.resumen).toMatchObject({ validas: 0, sinCambio: 4, invalidas: 0 });
  });

  it('impide aplicar una revisión que cambió por la aparición de un alias', async () => {
    const bytes = await libro(true, [['ORD-CONCURRENTE', '21:30']]);
    const a = InformeSchema.parse(await (await preparar(bytes)).json());
    const b = InformeSchema.parse(await (await preparar(bytes)).json());
    expect((await aplicar(a.id, a.revision)).status).toBe(200);
    const conflicto = await aplicar(b.id, b.revision);
    expect(conflicto.status).toBe(409);
    expect(await conflicto.json()).toMatchObject({ error: { codigo: 'INFORME_DESACTUALIZADO' } });
  });

  it('conserva el cursor y las decisiones al cruzar un bloque de escritura', async () => {
    const filas: Array<[string, string]> = Array.from({ length: 105 }, (_, i) => [`ORD-${i}`, '21:30']);
    filas[99] = ['ORD-99', '20:30'];
    const creada = await preparar(await libro(true, filas));
    expect(creada.status).toBe(201);
    const primera = InformeSchema.parse(await creada.json());
    expect(primera).toMatchObject({ siguiente: 100, hayMas: true });
    const pagina = await app.request(`${ruta}/${primera.id}?despues=${primera.siguiente}`, { headers: actor });
    expect(pagina.status).toBe(200);
    const ultima = InformeSchema.parse(await pagina.json());
    expect(ultima).toMatchObject({ siguiente: 106, hayMas: false });
    expect(ultima.filas.map(({ posicion }) => posicion)).toEqual([101, 102, 103, 104, 105, 106]);
    expect(ultima.filas[0]).toMatchObject({ decision: 'invalida', avisos: expect.arrayContaining([
      expect.objectContaining({ codigo: 'FIN_ANTES_DE_INICIO' }),
    ]) });
    const aplicada = await aplicar(primera.id, primera.revision);
    expect(aplicada.status).toBe(200);
    expect(ReciboSchema.parse(await aplicada.json())).toMatchObject({ filasAplicadas: 105, filasInvalidas: 1 });
    expect(db.prepare('SELECT COUNT(*) AS total FROM proyecciones_v2').get()).toEqual({ total: 104 });
  });

  it('revierte catálogo, alias y proyección cuando falla el registro de un plan', async () => {
    const bytes = await libro(true, [['ORD-ROLLBACK-A', '21:30'], ['ORD-ROLLBACK-B', '21:45']]);
    const revision = InformeSchema.parse(await (await preparar(bytes)).json());
    db.exec(`CREATE TRIGGER prueba_fallo BEFORE INSERT ON eventos_v2 WHEN
      json_extract(NEW.datos_json, '$.plan.numeroOrden') = 'ORD-ROLLBACK-B'
      BEGIN SELECT RAISE(ABORT, 'fallo simulado'); END;`);
    const fallo = await aplicar(revision.id, revision.revision);
    expect(fallo.status).toBe(500);
    expect(await fallo.json()).toMatchObject({ error: { codigo: 'ERROR_INTERNO' } });
    expect(db.prepare('SELECT 1 FROM alias_v2').get()).toBeUndefined();
    expect(db.prepare('SELECT 1 FROM catalogos_v2').get()).toBeUndefined();
    expect(db.prepare('SELECT 1 FROM proyecciones_v2').get()).toBeUndefined();
    db.exec('DROP TRIGGER prueba_fallo');
    expect((await aplicar(revision.id, revision.revision)).status).toBe(200);
    expect(db.prepare('SELECT COUNT(*) AS total FROM proyecciones_v2').get()).toEqual({ total: 2 });
  });

  it('autoriza antes de interpretar el archivo y rechaza un XLSX ilegible', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    expect((await preparar(bytes, randomUUID(), {})).status).toBe(401);
    expect((await preparar(bytes, randomUUID(), { 'X-Actor-Id': 'operador' })).status).toBe(403);
    expect((await preparar(bytes)).status).toBe(422);
  });
});
